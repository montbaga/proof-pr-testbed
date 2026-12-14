// Tests for listing a site: the link under a report, the address rule, and the listing robot.
// Run from the project folder: node --test tests/list-site.test.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { isPublicHostname, listableAddress, listSiteUrl } from "../site/list-site.js";
import {
  checkRequest, latestMarker, permissionGiven, queueBody, queueTitle, replyFor, replyMarker, requestedAddress, screenRequests, withNetwork, withNetworks,
} from "../tools/list-site.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFile(path.join(ROOT, rel), "utf8");
const form = (address, ticked = true) =>
  `### Network address\n\n${address}\n\n### Permission\n\n- [${ticked ? "X" : " "}] I run this site, or have its owner's permission to list it.\n`;

test("the address rule keeps plain public https addresses, in the form the list stores", async () => {
  assert.equal(listableAddress("https://Voicescape.Vercel.app/voicescape_assistant/"), "https://voicescape.vercel.app/voicescape_assistant");
  assert.equal(listableAddress(" https://shop.example.org/assistant?ref=1#top "), "https://shop.example.org/assistant");
  const { networks } = JSON.parse(await read("tools/receipt-sites.json"));
  for (const network of networks) assert.equal(listableAddress(network), network, network);
});

test("the address rule turns away anything that is not a plain public https address", () => {
  for (const bad of [
    "http://shop.example.org/assistant", "https://shop.example.org:8443/assistant", "https://user:pass@shop.example.org/assistant",
    "https://203.0.113.7/assistant", "https://169.254.169.254/latest", "https://[::1]/assistant", "https://localhost/assistant",
    "https://shop.test/assistant", "https://router.local/assistant", "https://shop.example.org/", "https://shop.example.org",
    "https://shop.example.org/my%20assistant", "https://shop.example.org/a/" + "b".repeat(420), "javascript:alert(1)", "", null,
  ]) assert.equal(listableAddress(bad), "", String(bad));
});

test("only names on the public internet count as public hosts", () => {
  for (const host of ["montbaga.github.io", "voicescape.vercel.app", "xn--bcher-kva.de"]) assert.equal(isPublicHostname(host), true, host);
  for (const host of ["localhost", "foo.localhost", "intranet", "router.lan", "printer.local", "203.0.113.7", "100.64.0.1", "[::ffff:7f00:1]", ""]) {
    assert.equal(isPublicHostname(host), false, host);
  }
});

test("the desk's own samples get no listing link, and the robot says why", () => {
  const vip = "https://montbaga.github.io/agent-customs/samples/ai-check-demo/mcp.json";
  assert.equal(listableAddress(vip), "");
  assert.equal(listSiteUrl({ verdict: { code: "CLEARED" }, target: { url: vip } }), "");
  assert.match(checkRequest(form(vip), []).reason, /own samples are demonstrations/);
});

test("the link opens the listing form only for a cleared network with a listable address", () => {
  const report = (code, url) => ({ verdict: { code }, target: { url } });
  const href = listSiteUrl(report("CONDITIONS", "https://shop.example.org/assistant"));
  const url = new URL(href);
  assert.equal(`${url.origin}${url.pathname}`, "https://github.com/montbaga/agent-customs/issues/new");
  assert.equal(url.searchParams.get("template"), "list-site.yml");
  assert.equal(url.searchParams.get("network"), "https://shop.example.org/assistant");
  assert.equal(url.searchParams.get("title"), "List: shop.example.org");
  assert.ok(listSiteUrl(report("CLEARED", "https://shop.example.org/assistant")));
  for (const code of ["HOLD", "DENIED", "INVALID", "UNREADABLE"]) assert.equal(listSiteUrl(report(code, "https://shop.example.org/assistant")), "", code);
  assert.equal(listSiteUrl(report("CLEARED", "http://127.0.0.1:8080/samples/a2a-clean/.well-known/agent.json")), "");
});

test("the robot reads the address and the permission box from the form", () => {
  assert.equal(requestedAddress(form("https://their-site.com/their_assistant")), "https://their-site.com/their_assistant");
  assert.equal(requestedAddress(form("_No response_")), "");
  assert.equal(requestedAddress("Please list https://their-site.com/their_assistant"), "");
  assert.equal(permissionGiven(form("https://their-site.com/their_assistant")), true);
  assert.equal(permissionGiven(form("https://their-site.com/their_assistant", false)), false);
});

test("the robot explains a refusal without repeating what was typed", () => {
  const listed = ["https://voicescape.vercel.app/voicescape_assistant"];
  const odd = checkRequest(form("@everyone see http://evil.example.org/x"), listed);
  assert.equal(odd.ok, false);
  assert.doesNotMatch(odd.reason, /@everyone|evil/);
  assert.match(checkRequest(form("https://their-site.com/their_assistant", false), listed).reason, /permission box/);
  assert.match(checkRequest(form("https://voicescape.vercel.app/voicescape_assistant/"), listed).reason, /already on the list/);
  assert.match(checkRequest("", listed).reason, /no network address/);
  assert.deepEqual(checkRequest(form("https://their-site.com/their_assistant"), listed), { ok: true, network: "https://their-site.com/their_assistant" });
});

test("adding an address keeps the list's layout, so the pull request shows one new line", async () => {
  const text = await read("tools/receipt-sites.json");
  assert.equal(`${JSON.stringify(JSON.parse(text), null, 2)}\n`, text, "the list is in the layout the robot writes");
  const next = withNetwork(text, "https://their-site.com/their_assistant");
  const before = text.split("\n");
  const after = next.split("\n");
  assert.equal(after.length, before.length + 1);
  assert.equal(after.filter((line) => !before.includes(line)).length, 2, "the old last line gains a comma, and one line is new");
  assert.deepEqual(JSON.parse(next).networks.slice(-1), ["https://their-site.com/their_assistant"]);
});

test("adding several addresses keeps the layout: one changed line and one new line each", async () => {
  const text = await read("tools/receipt-sites.json");
  const sites = ["https://a-site.com/a_assistant", "https://b-site.com/b_assistant", "https://c-site.com/c_assistant"];
  const next = withNetworks(text, sites);
  const before = text.split("\n");
  const after = next.split("\n");
  assert.equal(after.length, before.length + 3);
  assert.equal(after.filter((line) => !before.includes(line)).length, 4);
  assert.deepEqual(JSON.parse(next).networks.slice(-3), sites);
  assert.equal(`${JSON.stringify(JSON.parse(next), null, 2)}\n`, next);
});

test("every open request is checked, oldest first, and an address asked twice counts once", () => {
  const listed = ["https://listed-site.com/assistant"];
  const screened = screenRequests([
    { number: 12, body: form("https://b-site.com/b_assistant") },
    { number: 10, body: form("https://a-site.com/a_assistant") },
    { number: 11, body: form("https://a-site.com/a_assistant/") },
    { number: 13, body: form("https://listed-site.com/assistant") },
    { number: 14, body: form("https://c-site.com/c_assistant", false) },
  ], listed);
  assert.deepEqual(screened.map((r) => r.number), [10, 11, 12, 13, 14]);
  assert.deepEqual(screened.filter((r) => r.ok).map((r) => r.network), ["https://a-site.com/a_assistant", "https://b-site.com/b_assistant"]);
  assert.match(screened[1].reason, /already asked for in #10/);
  assert.equal(screened[3].listed, true);
  assert.match(screened[4].reason, /permission box/);
});

test("the shared pull request names every site and closes every request it lists", () => {
  const included = [
    { number: 10, network: "https://a-site.com/a_assistant", stamp: "Cleared", fingerprint: "aaaa1111" },
    { number: 12, network: "https://b-site.com/b_assistant", stamp: "Cleared with conditions", fingerprint: "bbbb2222" },
  ];
  assert.equal(queueTitle(included), "List 2 sites (from #10, #12)");
  assert.equal(queueTitle(included.slice(0, 1)), "List a-site.com (from #10)");
  const body = queueBody(included);
  assert.match(body, /\| #10 \| `https:\/\/a-site\.com\/a_assistant` \| Cleared \| `aaaa1111` \|/);
  assert.match(body, /\| #12 \| `https:\/\/b-site\.com\/b_assistant` \| Cleared with conditions \| `bbbb2222` \|/);
  assert.match(body, /^Closes #10$/m);
  assert.match(body, /^Closes #12$/m);
});

test("the robot replies once for each version of a request", () => {
  const body = form("https://a-site.com/a_assistant");
  const queue = { number: 90, url: "https://github.com/montbaga/agent-customs/pull/90" };
  const queued = replyFor({ ok: true, network: "https://a-site.com/a_assistant", stamp: "Cleared" }, queue, 2);
  assert.match(queued.text, /It is in https:\/\/github\.com\/montbaga\/agent-customs\/pull\/90, which lists 2 sites/);
  const marker = replyMarker(body, queued.outcome);
  assert.match(marker, /^<!-- list-site [0-9a-f]{12} queued-90 -->$/);
  const bot = (text) => ({ user: { login: "github-actions[bot]" }, body: text });
  assert.equal(latestMarker([bot(`Old reply\n\n${replyMarker(body, "refused-1234abcd")}`), bot(`${queued.text}\n\n${marker}`)]), marker);
  assert.equal(latestMarker([{ user: { login: "someone" }, body: marker }]), "", "only the robot's own replies count");
  assert.notEqual(replyMarker(`${body}\nedited`, queued.outcome), marker, "an edited request gets a new reply");
  assert.equal(replyFor({ ok: false, listed: true, network: "https://a-site.com/a_assistant", reason: "x" }, null, 0).outcome, "listed");
  assert.match(replyFor({ ok: false, reason: "The permission box is not ticked." }, null, 0).text, /^Not listed yet\. The permission box/);
});

test("the robot's workflow keeps request text out of commands, runs one at a time, and asks for little", async () => {
  const workflow = await read(".github/workflows/list-site.yml");
  for (const line of workflow.split("\n").filter((l) => /^\s+run:/.test(l))) assert.doesNotMatch(line, /\$\{\{/, line);
  assert.doesNotMatch(workflow, /pull_request_target|id-token|actions: write|secrets\.|ISSUE_BODY/);
  assert.match(workflow, /types: \[opened, edited, reopened, closed\]/);
  assert.match(workflow, /paths: \[tools\/receipt-sites\.json\]/);
  assert.match(workflow, /group: list-site\n\s+cancel-in-progress: false/);
  const robot = await read("tools/list-site.mjs");
  assert.match(robot, /execFile/);
  assert.doesNotMatch(robot, /\bexec\(|execSync|spawnSync|shell: true/);
  assert.match(robot, /pr\.isCrossRepository === false/, "a fork's pull request is never taken for the robot's own");
});

test("the form's field and file names match the link, and blank issues stay on for Wrong result", async () => {
  const formFile = await read(".github/ISSUE_TEMPLATE/list-site.yml");
  assert.match(formFile, /^\s+id: network$/m);
  assert.match(formFile, /^\s+required: true$/m);
  assert.match(await read(".github/ISSUE_TEMPLATE/config.yml"), /^blank_issues_enabled: true$/m);
});
