// list-site.mjs: the listing robot. Gathers every open listing request into one pull request.
//
//   node tools/list-site.mjs              run by .github/workflows/list-site.yml on GitHub
//   npm run list-site -- --dry-run --address https://your-site.com/your_assistant [--address ...]
//   npm run list-site -- --dry-run --body-file request.md
//                                         try requests on your computer: prints the replies and
//                                         the new list, and changes nothing
//
// Each run reads every open request made with the listing form, and from each only the "Network
// address" answer. An address must pass the same rule as the link on the site (site/list-site.js),
// must not be on the list or in an earlier request, and must inspect as Cleared or Cleared with
// conditions. Every address that passes goes into one pull request, built from the current list
// on the branch listing/queue, so requests never conflict with each other. Closing a request takes
// its address out, and a change to the list on main rebuilds the pull request. The robot replies on
// each request once for each version of it, marked by a hidden line in the reply. Git and gh run
// with fixed arguments and no shell. The only text from a request that is ever repeated is the
// address, after it passed the rule.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { DEMO_SAMPLES, LISTABLE_VERDICTS, listableAddress } from "../site/list-site.js";
import { inspectWeb } from "./inspect-local.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITES_FILE = path.join(ROOT, "tools", "receipt-sites.json");
const RECALLS_FILE = path.join(ROOT, "tools", "recall-sites.json");
const DESK = "https://montbaga.github.io/agent-customs/";
const QUEUE_BRANCH = "listing/queue";
const BOT_LOGIN = "github-actions[bot]";
export const BOT = ["-c", "user.name=github-actions[bot]", "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com"];
const run = promisify(execFile);
export const hash = (text, length) => createHash("sha256").update(String(text ?? "")).digest("hex").slice(0, length);

/**
 * One answer of a request made with an issue form: the first line under its heading.
 *
 * :param body: The issue text.
 * :param label: The field's label, as the form shows it.
 * :return: The answer as typed (at most 500 characters), or "".
 */
export function formAnswer(body, label) {
  const lines = String(body ?? "").slice(0, 20000).split(/\r?\n/);
  const heading = new RegExp(`^#{1,6}\\s*${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i");
  const start = lines.findIndex((line) => heading.test(line.trim()));
  if (start < 0) return "";
  for (const line of lines.slice(start + 1)) {
    const text = line.trim();
    if (/^#{1,6}\s/.test(text)) break;
    if (text) return text === "_No response_" ? "" : text.slice(0, 500);
  }
  return "";
}

/** The "Network address" answer of a listing request. */
export function requestedAddress(body) {
  return formAnswer(body, "Network address");
}

/** True when the form's permission box is ticked. */
export function permissionGiven(body) {
  return /^\s*-\s*\[[xX]\]\s*I run this site/m.test(String(body ?? ""));
}

/**
 * The checks that need no network: the address, the permission box and the lists.
 *
 * :param body: The issue text.
 * :param listed: The addresses already in tools/receipt-sites.json.
 * :param recalled: The addresses in tools/recall-sites.json.
 * :return: {ok: true, network} or {ok: false, reason}, with listed: true when it is on the list.
 */
export function checkRequest(body, listed, recalled = []) {
  const typed = requestedAddress(body);
  if (!typed) return { ok: false, reason: "The request has no network address." };
  if (typed.toLowerCase().startsWith(DEMO_SAMPLES)) return { ok: false, reason: "Agent Customs' own samples are demonstrations, so they are not listed." };
  const network = listableAddress(typed);
  if (!network) {
    return { ok: false, reason: "The address is not a plain public https address. It should look like https://your-site.com/your_assistant, with no IP address, port, user name or unusual characters." };
  }
  if (!permissionGiven(body)) return { ok: false, network, reason: "The permission box is not ticked. Tick it if you run this site or have its owner's permission." };
  if (recalled.includes(network)) return { ok: false, network, reason: "This address is on the Agent Customs recall list, so it is not listed." };
  if (listed.includes(network)) return { ok: false, listed: true, network, reason: "This address is already on the list, so it gets a signed stamp already." };
  return { ok: true, network };
}

/**
 * The checks that need no network, for every open request, oldest first. A second request for
 * an address that an earlier one already asked for is refused.
 *
 * :param requests: [{number, body}].
 * :param listed: The addresses already on the list.
 * :param recalled: The recalled addresses.
 * :return: [{number, body, ok, network, reason}].
 */
export function screenRequests(requests, listed, recalled = []) {
  const firstAsk = new Map();
  return [...requests].sort((a, b) => a.number - b.number).map(({ number, body }) => {
    const checked = checkRequest(body, listed, recalled);
    if (checked.ok && firstAsk.has(checked.network)) {
      return { number, body, ok: false, network: checked.network, reason: `This address is already asked for in #${firstAsk.get(checked.network)}.` };
    }
    if (checked.ok) firstAsk.set(checked.network, number);
    return { number, body, ...checked };
  });
}

/**
 * The list file with more addresses at the end, in the same layout.
 *
 * :param text: The contents of tools/receipt-sites.json.
 * :param networks: The checked addresses.
 * :return: The new contents.
 */
export function withNetworks(text, networks) {
  const data = JSON.parse(text);
  if (!Array.isArray(data.networks)) throw new Error("tools/receipt-sites.json has no networks list.");
  return `${JSON.stringify({ ...data, networks: [...data.networks, ...networks] }, null, 2)}\n`;
}

/** The list file with one more address. */
export function withNetwork(text, network) {
  return withNetworks(text, [network]);
}

/** The shared pull request's title, from the requests it lists. */
export function queueTitle(included) {
  const from = included.map((r) => `#${r.number}`).join(", ");
  if (included.length === 1) return `List ${new URL(included[0].network).host} (from ${from})`;
  return `List ${included.length} sites (from ${from})`;
}

/** The shared pull request's text: one row per site, and the requests it closes when merged. */
export function queueBody(included) {
  const count = included.length === 1 ? "one address" : `${included.length} addresses`;
  return [
    `Adds ${count} to \`tools/receipt-sites.json\` from listing requests. The listing robot checked each one: a plain public https address, not on the list before, and inspected as cleared.`,
    "",
    "| Request | Address | Inspected as | Fingerprint |",
    "|---|---|---|---|",
    ...included.map((r) => `| #${r.number} | \`${r.network}\` | ${r.stamp} | \`${r.fingerprint || "unknown"}\` |`),
    "",
    "To leave a site out, close its request, and this pull request is rebuilt without it. After merging, the site publishes and \"Sign fresh stamps\" signs each new network.",
    "",
    ...included.map((r) => `Closes #${r.number}`),
  ].join("\n");
}

/**
 * The hidden line that says which version of a request a reply answers, and with what outcome.
 *
 * :param body: The issue text.
 * :param outcome: Lowercase letters, digits and hyphens.
 * :param robot: The robot's name: list-site or recall-site.
 */
export function replyMarker(body, outcome, robot = "list-site") {
  return `<!-- ${robot} ${hash(body, 12)} ${outcome} -->`;
}

/** The marker in the robot's latest reply among a request's comments, or "". */
export function latestMarker(comments, robot = "list-site") {
  const marker = new RegExp(`<!-- ${robot} [0-9a-f]{12} [a-z0-9-]+ -->`);
  for (const comment of [...comments].reverse()) {
    if (comment?.user?.login !== BOT_LOGIN) continue;
    const found = String(comment.body ?? "").match(marker);
    if (found) return found[0];
  }
  return "";
}

/** What the robot says on a request after a run. */
export function replyFor(request, queue, includedCount) {
  if (request.ok) {
    const sites = includedCount === 1 ? "this site" : `${includedCount} sites`;
    return {
      outcome: `queued-${queue.number}`,
      text: `Checked ${request.network}: a plain public https address, not on the list yet, inspects as **${request.stamp}**. It is in ${queue.url}, which lists ${sites}. Nothing is signed until the maintainer merges it.`,
    };
  }
  if (request.listed) return { outcome: "listed", text: `${request.network} is on the list, so it gets a signed stamp.` };
  return { outcome: `refused-${hash(request.reason, 8)}`, text: `Not listed yet. ${request.reason}` };
}

const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
export const git = async (...a) => (await run("git", a, { cwd: ROOT })).stdout.trim();
export const gh = async (...a) => (await run("gh", a, { cwd: ROOT, maxBuffer: 16 * 1024 * 1024 })).stdout.trim();
const clip = (text, max = 200) => {
  const flat = String(text || "").replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};
const formBody = (address) => `### Network address\n\n${address}\n\n### Permission\n\n- [X] I run this site, or have its owner's permission to list it.\n`;

async function dryRunRequests() {
  const bodies = args.flatMap((a, i) => (a === "--address" && args[i + 1] ? [formBody(args[i + 1])] : []));
  if (option("--body-file")) bodies.push(await readFile(option("--body-file"), "utf8"));
  return bodies.map((body, i) => ({ number: i + 1, body }));
}

async function openRequests(repo) {
  const issues = JSON.parse(await gh("api", `repos/${repo}/issues?state=open&per_page=100`));
  return issues
    .filter((issue) => !issue.pull_request && String(issue.body ?? "").includes("### Network address"))
    .map((issue) => ({ number: issue.number, body: issue.body }));
}

/** Inspect a request that passed the first checks; only a cleared network stays in. */
async function inspectRequest(request) {
  let report;
  try {
    report = await inspectWeb(request.network);
  } catch (error) {
    return { ...request, ok: false, reason: `${request.network} could not be inspected (${clip(error.message)}). Check that it is online and that other sites can read it, then edit this request to try again.` };
  }
  const { verdict } = report;
  if (!LISTABLE_VERDICTS.has(verdict.code)) {
    return { ...request, ok: false, reason: `${request.network} inspects as **${verdict.stamp}**: ${clip(verdict.summary, 300)} Only cleared networks are listed. The full report is at ${DESK}?inspect=${encodeURIComponent(request.network)}. Fix what it lists, then edit this request to try again.` };
  }
  return { ...request, stamp: verdict.stamp, fingerprint: report.identity?.short || "" };
}

/** Push a queue branch only when its files differ from what is already there. */
export async function pushQueue(branch = QUEUE_BRANCH) {
  let current = "";
  try {
    await git("fetch", "--quiet", "origin", branch);
    current = await git("rev-parse", "FETCH_HEAD^{tree}");
  } catch { /* no queue branch yet */ }
  if (current && current === await git("rev-parse", "HEAD^{tree}")) return;
  await git("push", "--force", "origin", branch);
}

async function main() {
  const dryRun = args.includes("--dry-run");
  const repo = process.env.GITHUB_REPOSITORY || "";
  if (!dryRun && !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("GITHUB_REPOSITORY is missing.");

  const listText = await readFile(SITES_FILE, "utf8");
  const recalled = JSON.parse(await readFile(RECALLS_FILE, "utf8")).recalls.map((r) => r.network);
  const requests = dryRun ? await dryRunRequests() : await openRequests(repo);
  const screened = [];
  for (const request of screenRequests(requests, JSON.parse(listText).networks || [], recalled)) {
    screened.push(request.ok ? await inspectRequest(request) : request);
  }
  const included = screened.filter((r) => r.ok);
  const next = withNetworks(listText, included.map((r) => r.network));

  if (dryRun) {
    const preview = { number: 0, url: "(the shared pull request)" };
    for (const r of screened) console.log(`Request ${r.number}: ${replyFor(r, preview, included.length).text}`);
    if (included.length) console.log(`\nWould open "${queueTitle(included)}" with this tools/receipt-sites.json:\n${next}`);
    return;
  }

  // Only pull requests from this repository's own branches: a fork can use any branch name.
  const open = JSON.parse(await gh("pr", "list", "--state", "open", "--json", "number,url,headRefName,isCrossRepository"))
    .filter((pr) => pr.isCrossRepository === false);
  let queue = open.find((pr) => pr.headRefName === QUEUE_BRANCH) || null;
  if (included.length) {
    await git("checkout", "-B", QUEUE_BRANCH);
    await writeFile(SITES_FILE, next);
    await git("add", "tools/receipt-sites.json");
    await git(...BOT, "commit", "-m", queueTitle(included));
    await pushQueue(QUEUE_BRANCH);
    if (queue) {
      await gh("pr", "edit", String(queue.number), "--title", queueTitle(included), "--body", queueBody(included));
    } else {
      const printed = await gh("pr", "create", "--base", "main", "--head", QUEUE_BRANCH, "--title", queueTitle(included), "--body", queueBody(included));
      const url = printed.split("\n").pop().trim();
      queue = { number: Number(url.split("/").pop()), url };
    }
  } else if (queue) {
    await gh("pr", "close", String(queue.number), "--delete-branch", "--comment", "Every request in it was closed or no longer passes, so there is nothing left to list.");
    queue = null;
  }

  // Pull requests from the robot's earlier one-request-each version, now part of the shared one.
  for (const pr of open.filter((p) => /^listing\/issue-\d+$/.test(p.headRefName))) {
    const number = Number(pr.headRefName.split("-").pop());
    if (queue && included.some((r) => r.number === number)) {
      await gh("pr", "close", String(pr.number), "--delete-branch", "--comment", `Replaced by ${queue.url}, which lists every open request together.`);
    }
  }

  for (const request of screened) {
    const { outcome, text } = replyFor(request, queue, included.length);
    const marker = replyMarker(request.body, outcome);
    const comments = JSON.parse(await gh("api", `repos/${repo}/issues/${request.number}/comments?per_page=100`));
    if (latestMarker(comments) !== marker) await gh("issue", "comment", String(request.number), "--body", `${text}\n\n${marker}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
