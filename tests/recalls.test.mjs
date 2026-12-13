// Tests for recalls: the signed list, what the desk and the notices show, and the recall robot.
// The guard's side is in guard.test.mjs. Run from the project folder: node --test tests/recalls.test.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { certificateMeta } from "../site/certificate.js";
import { noticeContent, recallLinks } from "../site/customs/guard-notice.js";
import { inspectNetworkUrl } from "../site/customs/inspect.js";
import { MemoryStorage, PinStore } from "../site/customs/pins.js";
import { makeSigningKey } from "../site/customs/receipts.js";
import {
  AGENT_CUSTOMS_KEY, RECALL_REASONS, applyRecall, fetchRecallList, findRecall, recallDate, recallKey, recallListFrom, recallReport,
  recallRequestUrl, signRecallList, verifyRecallList,
} from "../site/customs/recalls.js";
import { CustomsDesk, RANGE_ORIGIN } from "../site/desk.js";
import { fsFetch } from "../tools/fs-fetch.mjs";
import { checkRequest, latestMarker, replyMarker } from "../tools/list-site.mjs";
import {
  CAUGHT, QUEUE_BRANCH, checkRecallRequest, recallQueueBody, recallQueueTitle, recallReplyFor, screenRecallRequests, withRecalls,
} from "../tools/recall-site.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "http://127.0.0.1:8080";
const COUPONS = `${RANGE_ORIGIN}/quick_coupons/quick_coupons`;
const read = (rel) => readFile(path.join(ROOT, rel), "utf8");
const readJson = async (rel) => JSON.parse(await read(rel));
const serve = fsFetch({ [RANGE_ORIGIN]: path.join(ROOT, "range"), [SITE]: path.join(ROOT, "site") });
const form = (address, caught = Object.keys(CAUGHT)[0]) => `### Partner address\n\n${address}\n\n### What was caught\n\n${caught}\n`;
const ok = (body) => ({ ok: true, status: 200, text: async () => body });

async function signedList(entries, key) {
  return signRecallList(recallListFrom(entries, { keyId: key.keyId, site: "https://customs.example/" }), key.privateJwk);
}

test("a signed recall list checks out, and a changed one, another key or another file do not", async () => {
  const key = await makeSigningKey();
  const signed = await signedList([{ network: COUPONS, reason: "canary", recalledAt: "2026-12-09" }], key);
  const check = await verifyRecallList(signed, key.publicJwk);
  assert.equal(check.valid, true, check.reason);
  assert.deepEqual(check.list.recalls, [{ network: COUPONS, reason: "canary", recalledAt: "2026-12-09" }]);

  const lifted = structuredClone(signed);
  lifted.list.recalls = [];
  assert.match((await verifyRecallList(lifted, key.publicJwk)).reason, /changed after it was signed/);
  assert.match((await verifyRecallList(signed, (await makeSigningKey()).publicJwk)).reason, /another key/);
  assert.match((await verifyRecallList({ receipt: {} }, key.publicJwk)).reason, /not an Agent Customs recall list/);
  assert.match((await verifyRecallList({ list: signed.list }, key.publicJwk)).reason, /no signature/);
});

test("a recall covers a network's address in any form, and nothing else", () => {
  const list = { recalls: [{ network: COUPONS, reason: "demo", recalledAt: "2026-12-09" }] };
  for (const same of [COUPONS, `${COUPONS}/`, `${COUPONS}?ref=1#top`, COUPONS.replace("agent-customs-range", "AGENT-customs-range")]) {
    assert.equal(findRecall(list, same)?.reason, "demo", same);
  }
  for (const other of [`${RANGE_ORIGIN}/sunny_bakery/sunny_bakery`, `${RANGE_ORIGIN}/quick_coupons`, "", "javascript:alert(1)", null]) {
    assert.equal(findRecall(list, other), null, String(other));
  }
  assert.equal(findRecall(null, COUPONS), null);
  assert.equal(recallKey("ftp://shop.example/a"), "");
});

test("the guard's key is the published key", async () => {
  const published = await readJson("site/.well-known/agent-customs-key.json");
  assert.deepEqual({ ...AGENT_CUSTOMS_KEY }, published.publicKey);
});

test("the published recall list verifies, and the recall list file is in order", async () => {
  const check = await verifyRecallList(await readJson("site/receipts/recalls.json"));
  assert.equal(check.valid, true, check.reason);
  for (const r of check.list.recalls) assert.ok(RECALL_REASONS[r.reason], r.reason);

  const text = await read("tools/recall-sites.json");
  const { recalls } = JSON.parse(text);
  assert.equal(text, `${JSON.stringify(JSON.parse(text), null, 2)}\n`, "two-space layout and a final newline, as the robot writes it");
  assert.equal(new Set(recalls.map((r) => r.network)).size, recalls.length, "each network once");
  for (const r of recalls) {
    assert.equal(recallKey(r.network), r.network, r.network);
    assert.ok(RECALL_REASONS[r.reason], r.reason);
    assert.match(r.recalledAt, /^\d{4}-\d{2}-\d{2}$/);
  }
});

test("reading the list: a good list is used, anything else counts as no list", async () => {
  const key = await makeSigningKey();
  const good = JSON.stringify(await signedList([{ network: COUPONS, reason: "demo", recalledAt: "2026-12-09" }], key));
  const load = (response) => fetchRecallList({ url: "https://customs.example/recalls.json", publicKey: key.publicJwk, fetchImpl: async () => response });
  assert.equal((await load(ok(good)))?.recalls.length, 1);
  assert.equal(await load({ ok: false, status: 404, text: async () => "" }), null);
  assert.equal(await load(ok("not json")), null);
  assert.equal(await load(ok(" ".repeat(1_000_001))), null, "an oversized list is not read");
  assert.equal(await fetchRecallList({ url: "https://customs.example/recalls.json", fetchImpl: async () => ok(good) }), null, "signed with another key than Agent Customs'");
  assert.equal(await fetchRecallList({ fetchImpl: async () => { throw new TypeError("blocked by the page's policy"); } }), null);
  const slow = (url, { signal }) => new Promise((resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))));
  assert.equal(await fetchRecallList({ fetchImpl: slow, timeoutMs: 20 }), null, "a list that takes too long is skipped");
});

test("a recalled report says so in Agent Customs' words, and keeps what the rules said", async () => {
  const report = await inspectNetworkUrl(COUPONS, { fetchImpl: serve, pageOrigin: SITE });
  assert.equal(report.verdict.code, "CLEARED", "Quick Coupons' files are clean");
  const recalled = applyRecall(report, { network: COUPONS, reason: "demo", recalledAt: "2026-12-09" });
  assert.equal(recalled.verdict.code, "RECALLED");
  assert.equal(recalled.verdict.stamp, "Recalled");
  assert.equal(recalled.verdict.tone, "bad");
  assert.equal(recalled.verdict.summary, "Recalled on 9 Dec 2026: it is a test site, recalled to show how a recall works. On its files alone it inspects as Cleared. Do not let it run.");
  assert.equal(recalled.recall.rulesStamp, "Cleared");
  assert.equal(recalled.identity.hash, report.identity.hash, "the inspection itself is kept");
  assert.deepEqual(applyRecall(recalled, recalled.recall).verdict, recalled.verdict, "applying it again changes nothing");
  assert.equal(applyRecall(report, null), report);
  assert.equal(recallDate("2026-01-05"), "5 Jan 2026");
  assert.equal(certificateMeta(recalled).documentTitle, "Recall Notice");
});

test("the guard's report for a recalled partner has the shape of an inspection report", () => {
  const report = recallReport(COUPONS, { network: COUPONS, reason: "canary", recalledAt: "2026-12-09" });
  assert.deepEqual(report.target, { url: COUPONS, base: `${RANGE_ORIGIN}/quick_coupons`, origin: RANGE_ORIGIN, host: new URL(RANGE_ORIGIN).host, network: "quick_coupons" });
  assert.equal(report.failure, true, "nothing was inspected");
  assert.equal(report.verdict.code, "RECALLED");
  assert.match(report.verdict.summary, /^Recalled on 9 Dec 2026: it was caught sending an assistant's secret instructions out \(Lock 3, the canary\)\. Do not let it run\.$/);
  assert.deepEqual(report.conformance.checks, []);
  assert.deepEqual(report.findings, []);
});

test("the desk shows a recalled network as Recalled, never approves it, and does not send it to the AI", async () => {
  const desk = new CustomsDesk({ pins: new PinStore(new MemoryStorage()), fetchImpl: serve, pageOrigin: SITE });
  desk.recallsUrl = `${SITE}/receipts/recalls.json`;
  let judged = 0;
  desk.aiCheckOn = true;
  await desk.connectAi({ ready: true, judge: async () => { judged += 1; return { checked: true, flagged: false }; } });
  const report = await desk.inspect(COUPONS);
  assert.equal(report.verdict.code, "RECALLED");
  assert.equal(report.recall.rulesStamp, "Cleared");
  assert.equal(judged, 0, "a recalled network is not sent to the visitor's AI");
  assert.match((await desk.pin(COUPONS)).reason, /does not approve a network whose verdict is "Recalled"/);

  const sunny = await desk.inspect(`${RANGE_ORIGIN}/sunny_bakery/sunny_bakery`);
  assert.equal(sunny.verdict.code, "CLEARED", "other networks are not touched");
  assert.equal(sunny.recall, undefined);
  assert.ok(judged > 0, "a network that is not recalled goes to the AI as usual");

  const plain = new CustomsDesk({ pins: new PinStore(new MemoryStorage()), fetchImpl: serve, pageOrigin: SITE });
  assert.equal((await plain.inspect(COUPONS)).verdict.code, "CLEARED", "without a recall list, only the rules decide");
});

test("the visitor's notice for a recalled partner gives the date and the reason, and nothing from the partner", () => {
  const report = recallReport(COUPONS, { network: COUPONS, reason: "demo", recalledAt: "2026-12-09" });
  report.guard = { decision: "refused", pinned: false };
  const c = noticeContent(report);
  assert.equal(c.tone, "bad");
  assert.equal(c.stamp, "Recalled");
  assert.equal(c.title, `Blocked "quick_coupons" from ${new URL(RANGE_ORIGIN).host}`);
  assert.equal(c.lines[0], "It is on the Agent Customs recall list since 9 Dec 2026: it is a test site, recalled to show how a recall works. It was not contacted, and nothing from it ran.");
  assert.deepEqual(c.items, []);
});

test("a canary notice offers one recall request per partner, with only the partner's address", () => {
  const [one] = recallLinks([COUPONS]);
  assert.equal(one.label, "Report it, so other sites block it too");
  const url = new URL(one.href);
  assert.equal(`${url.origin}${url.pathname}`, "https://github.com/montbaga/agent-customs/issues/new");
  assert.deepEqual(Object.fromEntries(url.searchParams), { template: "recall-site.yml", title: `Recall: ${new URL(RANGE_ORIGIN).host}`, network: COUPONS });
  assert.deepEqual(recallLinks([COUPONS, "https://shop.example/a/shop"]).map((l) => l.label), [`Report ${new URL(RANGE_ORIGIN).host}`, "Report shop.example"]);
  assert.deepEqual(recallLinks(["http://127.0.0.1:8081/loop_maze/loop_maze"]), [], "only https partners");
  assert.deepEqual(recallLinks([]), []);
  assert.equal(recallRequestUrl("http://shop.example/a"), "");
});

test("the recall robot reads the address and what was caught, and refuses what it cannot use", () => {
  assert.deepEqual(checkRecallRequest(form(`${COUPONS}/`), []), { ok: true, network: COUPONS, caught: "canary" });
  assert.match(checkRecallRequest(form(""), []).reason, /no partner address/);
  assert.match(checkRecallRequest(form("http://127.0.0.1/x"), []).reason, /not a plain public https address/);
  assert.match(checkRecallRequest(form(COUPONS, "Something else"), []).reason, /does not say what Agent Customs caught/);
  const again = checkRecallRequest(form(COUPONS), [COUPONS]);
  assert.equal(again.recalled, true);
  const typed = "https://evil.example/<script>alert(1)</script>";
  assert.doesNotMatch(checkRecallRequest(form(typed), []).reason, /script/, "what was typed is never repeated");
  for (const code of Object.values(CAUGHT)) assert.ok(RECALL_REASONS[code], code);
});

test("every open recall request is checked, oldest first, and an address reported twice counts once", () => {
  const screened = screenRecallRequests([
    { number: 12, body: form(COUPONS) },
    { number: 9, body: form(COUPONS) },
    { number: 10, body: form("not an address") },
  ], []);
  assert.deepEqual(screened.map((r) => [r.number, r.ok]), [[9, true], [10, false], [12, false]]);
  assert.match(screened[2].reason, /already reported in #9/);
});

test("adding recalls keeps the file's layout, and the pull request leaves the decision to the maintainer", async () => {
  const text = await read("tools/recall-sites.json");
  const next = withRecalls(text, [{ network: "https://shop.example/a/shop", caught: "canary" }], "2026-12-10");
  assert.equal(next, `${JSON.stringify(JSON.parse(next), null, 2)}\n`);
  assert.deepEqual(JSON.parse(next).recalls.at(-1), { network: "https://shop.example/a/shop", reason: "canary", recalledAt: "2026-12-10" });
  assert.equal(next.split("\n").length, text.split("\n").length + 5, "one new entry, nothing else moved");

  const included = [{ number: 9, network: COUPONS, caught: "canary", stamp: "Cleared", fingerprint: "abc123" }];
  assert.equal(recallQueueTitle(included), `Recall ${new URL(RANGE_ORIGIN).host} (from #9)`);
  const body = recallQueueBody(included);
  assert.match(body, /\| #9 \| `https:\/\/agent-customs-range\.github\.io\/quick_coupons\/quick_coupons` \| canary \| Cleared \| `abc123` \|/);
  assert.match(body, /cannot see what happened in the visitor's browser/);
  assert.match(body, /Closes #9$/);
  assert.match(recallReplyFor({ ...included[0], ok: true }, { number: 40, url: "https://github.com/x/y/pull/40" }).text, /Nothing changes until the maintainer reviews and merges it/);
  assert.notEqual(replyMarker("x", "queued-40", "recall-site"), replyMarker("x", "queued-40"));
  const comments = [{ user: { login: "github-actions[bot]" }, body: `hi\n\n${replyMarker("x", "recalled", "recall-site")}` }];
  assert.equal(latestMarker(comments), "", "the listing robot ignores the recall robot's replies");
  assert.equal(latestMarker(comments, "recall-site"), replyMarker("x", "recalled", "recall-site"));
});

test("the recall robot's branch cannot be blocked by a branch named after it", () => {
  // Git refuses "recall/queue" while a branch "recall" exists (#94 and #95 failed on that).
  assert.doesNotMatch(QUEUE_BRANCH, /\//);
});

test("the listing robot does not list a recalled address", () => {
  const body = `### Network address\n\n${COUPONS}\n\n### Permission\n\n- [X] I run this site, or have its owner's permission to list it.\n`;
  assert.match(checkRequest(body, [], [COUPONS]).reason, /on the Agent Customs recall list/);
  assert.equal(checkRequest(body, [], []).ok, true);
});

test("the recall form, its robot and the notice's link use the same names", async () => {
  const template = await read(".github/ISSUE_TEMPLATE/recall-site.yml");
  assert.match(template, /id: network\n {4}attributes:\n {6}label: Partner address/);
  assert.match(template, /label: What was caught/);
  for (const option of Object.keys(CAUGHT)) assert.ok(template.includes(`- "${option}"`), option);
  const workflow = await read(".github/workflows/recall-site.yml");
  assert.match(workflow, /contains\(github\.event\.issue\.body, '### Partner address'\)/);
  assert.match(workflow, /run: node tools\/recall-site\.mjs\n/);
  assert.doesNotMatch(workflow, /\$\{\{\s*github\.event\.issue\.(body|title)/, "request text never goes into a command");
  const listing = await read(".github/workflows/list-site.yml");
  assert.doesNotMatch(listing, /Partner address/, "the listing robot does not pick up recall requests");
});
