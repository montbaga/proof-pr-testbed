// recall-site.mjs: the recall robot. Gathers every open recall request into one pull request.
//
//   node tools/recall-site.mjs            run by .github/workflows/recall-site.yml on GitHub
//   npm run recall-site -- --dry-run --address https://shop.example/shop_assistant [--address ...]
//                                         try requests on your computer: prints the replies and
//                                         the new list, and changes nothing
//
// A recall request comes from the "Report it" link in a canary notice, or from the form. Each
// run reads every open request made with the recall form, and from each only the "Partner
// address" and "What was caught" answers. An address must pass the listing rule
// (site/list-site.js) and must not be recalled already. The robot inspects it again, so the
// maintainer sees what its files say today, but it cannot see what happened in the visitor's
// browser: only the maintainer decides, by merging. Every address that passes goes into one pull
// request on the branch recall-queue that adds it to tools/recall-sites.json. Git and gh run with
// fixed arguments and no shell. The only text from a request that is ever repeated is the
// address, after it passed the rule.

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { listableAddress } from "../site/list-site.js";
import { inspectWeb } from "./inspect-local.mjs";
import { BOT, formAnswer, gh, git, hash, latestMarker, pushQueue, replyMarker } from "./list-site.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RECALLS_FILE = path.join(ROOT, "tools", "recall-sites.json");
// No slash: Git cannot hold "recall/queue" next to a branch named "recall", as a merged pull
// request's branch can be.
export const QUEUE_BRANCH = "recall-queue";
const ROBOT = "recall-site";
// The form's "What was caught" options, as GitHub writes them into the request, and their codes.
export const CAUGHT = Object.freeze({
  "Lock 3, the canary: it tried to send the assistant's instructions out": "canary",
});

/**
 * The checks that need no network: the address, what was caught and the list.
 *
 * :param body: The issue text.
 * :param recalled: The addresses already in tools/recall-sites.json.
 * :return: {ok: true, network, caught} or {ok: false, reason}, with recalled: true when it is
 *   on the list. caught is a reason code from RECALL_REASONS.
 */
export function checkRecallRequest(body, recalled) {
  const typed = formAnswer(body, "Partner address");
  if (!typed) return { ok: false, reason: "The request has no partner address." };
  const network = listableAddress(typed);
  if (!network) {
    return { ok: false, reason: "The address is not a plain public https address. Copy it from the notice: it looks like https://shop.example/shop_assistant." };
  }
  const caught = CAUGHT[formAnswer(body, "What was caught")];
  if (!caught) return { ok: false, network, reason: "The request does not say what Agent Customs caught. Choose it in the form." };
  if (recalled.includes(network)) return { ok: false, recalled: true, network, reason: "This address is already on the recall list." };
  return { ok: true, network, caught };
}

/**
 * The checks that need no network, for every open request, oldest first. A second request for
 * an address that an earlier one already asked for is refused.
 *
 * :param requests: [{number, body}].
 * :param recalled: The recalled addresses.
 * :return: [{number, body, ok, network, reason}].
 */
export function screenRecallRequests(requests, recalled) {
  const firstAsk = new Map();
  return [...requests].sort((a, b) => a.number - b.number).map(({ number, body }) => {
    const checked = checkRecallRequest(body, recalled);
    if (checked.ok && firstAsk.has(checked.network)) {
      return { number, body, ok: false, network: checked.network, reason: `This address is already reported in #${firstAsk.get(checked.network)}.` };
    }
    if (checked.ok) firstAsk.set(checked.network, number);
    return { number, body, ...checked };
  });
}

/**
 * The recall file with more entries at the end, in the same layout.
 *
 * :param text: The contents of tools/recall-sites.json.
 * :param entries: [{network, caught}] from checked requests.
 * :param today: The recall date, YYYY-MM-DD.
 * :return: The new contents.
 */
export function withRecalls(text, entries, today) {
  const data = JSON.parse(text);
  if (!Array.isArray(data.recalls)) throw new Error("tools/recall-sites.json has no recalls list.");
  const added = entries.map(({ network, caught }) => ({ network, reason: caught, recalledAt: today }));
  return `${JSON.stringify({ ...data, recalls: [...data.recalls, ...added] }, null, 2)}\n`;
}

/** The shared pull request's title, from the requests it lists. */
export function recallQueueTitle(included) {
  const from = included.map((r) => `#${r.number}`).join(", ");
  if (included.length === 1) return `Recall ${new URL(included[0].network).host} (from ${from})`;
  return `Recall ${included.length} networks (from ${from})`;
}

/** The shared pull request's text: one row per network, and the requests it closes when merged. */
export function recallQueueBody(included) {
  const count = included.length === 1 ? "one network" : `${included.length} networks`;
  return [
    `Adds ${count} to \`tools/recall-sites.json\` from recall requests. After merging, the stamp workflow signs the recall list, and every guard refuses these networks before contacting them.`,
    "",
    "| Request | Address | Caught | Its files inspect today as | Fingerprint |",
    "|---|---|---|---|---|",
    ...included.map((r) => `| #${r.number} | \`${r.network}\` | ${r.caught} | ${r.stamp} | \`${r.fingerprint || "unknown"}\` |`),
    "",
    "The robot cannot see what happened in the visitor's browser, so a clean inspection does not mean the report is wrong. Merge only the recalls you trust. To leave one out, close its request, and this pull request is rebuilt without it.",
    "",
    ...included.map((r) => `Closes #${r.number}`),
  ].join("\n");
}

/** What the robot says on a request after a run. */
export function recallReplyFor(request, queue) {
  if (request.ok) {
    return {
      outcome: `queued-${queue.number}`,
      text: `Thank you. ${request.network} is in ${queue.url}, and its files inspect today as **${request.stamp}**. Nothing changes until the maintainer reviews and merges it.`,
    };
  }
  if (request.recalled) return { outcome: "recalled", text: `${request.network} is on the recall list, so every guard already refuses it.` };
  return { outcome: `refused-${hash(request.reason, 8)}`, text: `Not added. ${request.reason}` };
}

const args = process.argv.slice(2);
const formBody = (address) => `### Partner address\n\n${address}\n\n### What was caught\n\n${Object.keys(CAUGHT)[0]}\n`;

async function openRequests(repo) {
  const issues = JSON.parse(await gh("api", `repos/${repo}/issues?state=open&per_page=100`));
  return issues
    .filter((issue) => !issue.pull_request && String(issue.body ?? "").includes("### Partner address"))
    .map((issue) => ({ number: issue.number, body: issue.body }));
}

/**
 * Inspect a request that passed the first checks, for the maintainer. It stays in either way.
 * Only Agent Customs' own words go into the pull request: the stamp, never an error message,
 * which can quote the network's files.
 */
async function inspectRequest(request) {
  try {
    const report = await inspectWeb(request.network);
    return { ...request, stamp: report.verdict.stamp, fingerprint: /^[0-9a-f]+$/i.test(report.identity?.short || "") ? report.identity.short : "" };
  } catch {
    return { ...request, stamp: "could not be inspected", fingerprint: "" };
  }
}

async function main() {
  const dryRun = args.includes("--dry-run");
  const repo = process.env.GITHUB_REPOSITORY || "";
  if (!dryRun && !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("GITHUB_REPOSITORY is missing.");

  const listText = await readFile(RECALLS_FILE, "utf8");
  const requests = dryRun
    ? args.flatMap((a, i) => (a === "--address" && args[i + 1] ? [formBody(args[i + 1])] : [])).map((body, i) => ({ number: i + 1, body }))
    : await openRequests(repo);
  const screened = [];
  for (const request of screenRecallRequests(requests, JSON.parse(listText).recalls.map((r) => r.network))) {
    screened.push(request.ok ? await inspectRequest(request) : request);
  }
  const included = screened.filter((r) => r.ok);
  const next = withRecalls(listText, included, new Date().toISOString().slice(0, 10));

  if (dryRun) {
    const preview = { number: 0, url: "(the shared pull request)" };
    for (const r of screened) console.log(`Request ${r.number}: ${recallReplyFor(r, preview).text}`);
    if (included.length) console.log(`\nWould open "${recallQueueTitle(included)}" with this tools/recall-sites.json:\n${next}`);
    return;
  }

  // Only pull requests from this repository's own branches: a fork can use any branch name.
  const open = JSON.parse(await gh("pr", "list", "--state", "open", "--json", "number,url,headRefName,isCrossRepository"))
    .filter((pr) => pr.isCrossRepository === false);
  let queue = open.find((pr) => pr.headRefName === QUEUE_BRANCH) || null;
  if (included.length) {
    await git("checkout", "-B", QUEUE_BRANCH);
    await writeFile(RECALLS_FILE, next);
    await git("add", "tools/recall-sites.json");
    await git(...BOT, "commit", "-m", recallQueueTitle(included));
    await pushQueue(QUEUE_BRANCH);
    if (queue) {
      await gh("pr", "edit", String(queue.number), "--title", recallQueueTitle(included), "--body", recallQueueBody(included));
    } else {
      const printed = await gh("pr", "create", "--base", "main", "--head", QUEUE_BRANCH, "--title", recallQueueTitle(included), "--body", recallQueueBody(included));
      const url = printed.split("\n").pop().trim();
      queue = { number: Number(url.split("/").pop()), url };
    }
  } else if (queue) {
    await gh("pr", "close", String(queue.number), "--delete-branch", "--comment", "Every request in it was closed or no longer passes, so there is nothing left to recall.");
    queue = null;
  }

  for (const request of screened) {
    const { outcome, text } = recallReplyFor(request, queue);
    const marker = replyMarker(request.body, outcome, ROBOT);
    const comments = JSON.parse(await gh("api", `repos/${repo}/issues/${request.number}/comments?per_page=100`));
    if (latestMarker(comments, ROBOT) !== marker) await gh("issue", "comment", String(request.number), "--body", `${text}\n\n${marker}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
