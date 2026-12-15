// receipts.mjs: Agent Customs' signed stamps (receipts) from the command line.
//
//   npm run receipts -- key       make the signing key (once)
//   npm run receipts -- sign      inspect every network in tools/receipt-sites.json and sign a stamp
//   npm run receipts -- sign --if-changed
//                                 sign only networks whose fingerprint or verdict changed, or
//                                 whose stamp has less than 10 days left; write nothing otherwise
//   npm run receipts -- verify <receipt file or address> [--live]
//   npm run receipts -- agentfacts
//                                 write the NANDA AgentFacts file of every stamp that has none,
//                                 for networks that still match their stamp; signs nothing
//   npm run receipts -- recalls   sign the recall list from tools/recall-sites.json, if it changed
//
// The private key is read from the AGENT_CUSTOMS_SIGNING_KEY environment variable (as on
// GitHub), or else from a file outside the repository, ../agent-customs-signing-key.json.
// It is never printed. The public key goes to site/.well-known/agent-customs-key.json and
// the stamps to site/receipts/, with an index at site/receipts/index.json.
//
// sign also signs the recall list (site/receipts/recalls.json) when tools/recall-sites.json
// changed. A recalled network gets no new stamp: its last one stays in the index, its AgentFacts
// file is rewritten to say Recalled, and the desk shows the recall above it.

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { agentFactsFor, agentFactsPath, recalledAgentFacts } from "../site/agentfacts.js";
import { makeSigningKey, receiptFromReport, receiptPath, signReceipt, verifyReceipt } from "../site/customs/receipts.js";
import { recallKey, recallListFrom, signRecallList, verifyRecallList } from "../site/customs/recalls.js";
import { inspectWeb } from "./inspect-local.mjs";
import { stampStillApplies } from "./stamp-renewal.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE_URL = "https://montbaga.github.io/agent-customs/";
const PUBLIC_KEY_FILE = path.join(ROOT, "site", ".well-known", "agent-customs-key.json");
const RECEIPTS_DIR = path.join(ROOT, "site", "receipts");
const SITES_FILE = path.join(ROOT, "tools", "receipt-sites.json");
const RECALLS_SOURCE = path.join(ROOT, "tools", "recall-sites.json");
const RECALLS_FILE = path.join(RECEIPTS_DIR, "recalls.json");
const DEFAULT_PRIVATE_KEY = path.resolve(ROOT, "..", "agent-customs-signing-key.json");

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

async function readJson(file) {
  return JSON.parse(await readFile(file, "utf8"));
}

async function makeKey() {
  const privateFile = path.resolve(option("--private", DEFAULT_PRIVATE_KEY));
  if (existsSync(privateFile) && !flag("--force")) {
    console.error(`A signing key already exists at ${privateFile}. Use --force to replace it (old stamps will then fail to verify).`);
    process.exit(1);
  }
  const { privateJwk, publicJwk, keyId } = await makeSigningKey();
  await writeFile(privateFile, JSON.stringify(privateJwk), { mode: 0o600 });
  await mkdir(path.dirname(PUBLIC_KEY_FILE), { recursive: true });
  await writeFile(PUBLIC_KEY_FILE, JSON.stringify({
    about: "Agent Customs' public key. Use it to check signed stamps (receipts).",
    issuer: "Agent Customs", site: SITE_URL, alg: "ES256", keyId, publicKey: publicJwk,
  }, null, 2) + "\n");
  console.log(`Made signing key ${keyId}.`);
  console.log(`  private key (keep secret, never commit): ${privateFile}`);
  console.log(`  public key: ${path.relative(ROOT, PUBLIC_KEY_FILE)}`);
}

async function privateKey() {
  if (process.env.AGENT_CUSTOMS_SIGNING_KEY) return JSON.parse(process.env.AGENT_CUSTOMS_SIGNING_KEY);
  const file = path.resolve(option("--key", DEFAULT_PRIVATE_KEY));
  if (!existsSync(file)) return null;
  return readJson(file);
}

async function sign() {
  const secret = await privateKey();
  if (!secret) {
    console.log("No signing key (AGENT_CUSTOMS_SIGNING_KEY or ../agent-customs-signing-key.json), so no stamps were signed.");
    return;
  }
  const published = await readJson(PUBLIC_KEY_FILE);
  const { networks } = await readJson(SITES_FILE);
  const now = new Date();
  await writeRecalls(secret, published, now);
  const recalled = new Map((await readJson(RECALLS_SOURCE)).recalls.map((r) => [recallKey(r.network), r]));
  const index = [];
  const previous = existsSync(path.join(RECEIPTS_DIR, "index.json")) ? (await readJson(path.join(RECEIPTS_DIR, "index.json"))).receipts : [];
  const onlyChanged = flag("--if-changed");
  let newStamps = 0;
  for (const network of networks) {
    const kept = previous.find((e) => e.network === network);
    const recall = recalled.get(recallKey(network));
    const keptFacts = await agentFactsOf(kept);
    if (recall) {
      if (kept) index.push(kept);
      if (keptFacts && keptFacts.certification?.level !== "Recalled") {
        const listUrl = new URL("receipts/recalls.json", SITE_URL).href;
        await writeFile(path.join(RECEIPTS_DIR, kept.agentFacts), JSON.stringify(recalledAgentFacts(keptFacts, recall, { listUrl }), null, 2) + "\n");
      }
      console.log(`  recalled, not signed     ${network}`);
      continue;
    }
    let report;
    try {
      report = await inspectWeb(network);
    } catch (error) {
      // Keep the last stamp: a network that is down for a moment loses nothing.
      if (kept) index.push(kept);
      console.log(`  skipped ${network}${kept ? " (kept its last stamp)" : ""}: ${error.message}`);
      continue;
    }
    // A network whose recall was lifted gets a fresh stamp, so its AgentFacts file stops saying Recalled.
    if (onlyChanged && keptFacts?.certification?.level !== "Recalled" && stampStillApplies(kept, report, { now })) {
      index.push(kept);
      console.log(`  unchanged                ${network}`);
      continue;
    }
    newStamps += 1;
    const signed = await signReceipt(receiptFromReport(report, { keyId: published.keyId, site: SITE_URL, now }), secret);
    const check = await verifyReceipt(signed, published.publicKey);
    if (!check.valid) throw new Error(`The signing key does not match the published public key (${check.reason}).`);
    const rel = receiptPath(network);
    await mkdir(path.dirname(path.join(RECEIPTS_DIR, rel)), { recursive: true });
    await writeFile(path.join(RECEIPTS_DIR, rel), JSON.stringify(signed, null, 2) + "\n");
    // A stamp without a fingerprint (the network could not be read) has no AgentFacts file.
    const facts = signed.receipt.fingerprint ? await writeAgentFacts(signed, report, rel) : undefined;
    index.push({ network, path: rel, stamp: signed.receipt.stamp, verdict: signed.receipt.verdict,
      fingerprint: signed.receipt.fingerprint, inspectedAt: signed.receipt.inspectedAt, expiresAt: signed.receipt.expiresAt, agentFacts: facts });
    console.log(`  ${signed.receipt.stamp.padEnd(24)} ${network}`);
  }
  // With nothing re-signed, the files stay as they are, so the run after a stamps-only publish
  // finds nothing to save and the chain stops there.
  if (onlyChanged && !newStamps) {
    console.log("Every stamp still applies; nothing was signed.");
    return;
  }
  await writeFile(path.join(RECEIPTS_DIR, "index.json"), JSON.stringify({
    about: "Signed Agent Customs stamps. Check them with the public key at .well-known/agent-customs-key.json.",
    issuer: "Agent Customs", site: SITE_URL, keyId: published.keyId, signedAt: now.toISOString(), receipts: index,
  }, null, 2) + "\n");
  console.log(`Signed ${newStamps} new stamp(s); ${index.length} in ${path.relative(ROOT, RECEIPTS_DIR)}/`);
}

// Signs tools/recall-sites.json into site/receipts/recalls.json when the entries differ from
// the signed ones, or when there is no signed list yet. A list does not expire.
async function writeRecalls(secret, published, now = new Date()) {
  const { recalls } = await readJson(RECALLS_SOURCE);
  const list = recallListFrom(recalls, { keyId: published.keyId, site: SITE_URL, now });
  if (existsSync(RECALLS_FILE)) {
    const current = await readJson(RECALLS_FILE);
    const same = current.list?.issuer?.keyId === published.keyId && JSON.stringify(current.list?.recalls) === JSON.stringify(list.recalls);
    if (same) {
      console.log(`Recall list unchanged (${list.recalls.length} recalled).`);
      return false;
    }
  }
  const signed = await signRecallList(list, secret);
  const check = await verifyRecallList(signed, published.publicKey);
  if (!check.valid) throw new Error(`The signing key does not match the published public key (${check.reason}).`);
  await writeFile(RECALLS_FILE, JSON.stringify(signed, null, 2) + "\n");
  console.log(`Signed the recall list (${list.recalls.length} recalled).`);
  return true;
}

async function recallsOnly() {
  const secret = await privateKey();
  if (!secret) {
    console.log("No signing key (AGENT_CUSTOMS_SIGNING_KEY or ../agent-customs-signing-key.json), so the recall list was not signed.");
    return;
  }
  await writeRecalls(secret, await readJson(PUBLIC_KEY_FILE));
}

async function agentFactsOf(entry) {
  const file = entry?.agentFacts ? path.join(RECEIPTS_DIR, entry.agentFacts) : "";
  return file && existsSync(file) ? readJson(file) : null;
}

async function writeAgentFacts(signed, report, rel) {
  const factsRel = agentFactsPath(rel);
  const facts = agentFactsFor(signed, report, { receiptUrl: new URL(`receipts/${rel}`, SITE_URL).href });
  await writeFile(path.join(RECEIPTS_DIR, factsRel), JSON.stringify(facts, null, 2) + "\n");
  return factsRel;
}

async function agentFacts() {
  const indexFile = path.join(RECEIPTS_DIR, "index.json");
  const data = await readJson(indexFile);
  const recalled = new Set((await readJson(RECALLS_SOURCE)).recalls.map((r) => recallKey(r.network)));
  let written = 0;
  for (const entry of data.receipts) {
    if (entry.agentFacts && existsSync(path.join(RECEIPTS_DIR, entry.agentFacts))) continue;
    // A recalled network's file is written by sign, saying Recalled.
    if (recalled.has(recallKey(entry.network))) continue;
    const signed = await readJson(path.join(RECEIPTS_DIR, entry.path));
    if (!signed.receipt.fingerprint) continue;
    let report;
    try {
      report = await inspectWeb(entry.network);
    } catch (error) {
      console.log(`  skipped ${entry.network}: ${error.message}`);
      continue;
    }
    if (report.identity?.hash !== signed.receipt.fingerprint) {
      console.log(`  skipped ${entry.network}: it changed since its stamp, so the next signing writes it`);
      continue;
    }
    entry.agentFacts = await writeAgentFacts(signed, report, entry.path);
    written += 1;
    console.log(`  ${entry.agentFacts}`);
  }
  await writeFile(indexFile, JSON.stringify(data, null, 2) + "\n");
  console.log(`Wrote ${written} AgentFacts file(s).`);
}

async function load(where) {
  if (/^https?:\/\//i.test(where)) {
    const response = await fetch(where);
    if (!response.ok) throw new Error(`${where} answered ${response.status}.`);
    return response.json();
  }
  return readJson(path.resolve(where));
}

async function verify() {
  const where = args[1];
  if (!where) {
    console.error("Give a receipt file or address: npm run receipts -- verify <receipt> [--live]");
    process.exit(1);
  }
  const signed = await load(where);
  // Always Agent Customs' own key, never one the receipt points to: a forger can name any site.
  const published = existsSync(PUBLIC_KEY_FILE) ? await readJson(PUBLIC_KEY_FILE) : await load(new URL(".well-known/agent-customs-key.json", SITE_URL).href);
  let fingerprint = null;
  if (flag("--live")) fingerprint = (await inspectWeb(signed.receipt.network)).identity.hash;
  const check = await verifyReceipt(signed, published.publicKey, { fingerprint });
  if (!check.valid) {
    console.log(`NOT VALID: ${check.reason}`);
    process.exit(2);
  }
  const r = check.receipt;
  console.log(`Valid signature from Agent Customs (key ${published.keyId}).`);
  console.log(`  ${r.network}`);
  console.log(`  ${r.stamp} on ${r.inspectedAt.slice(0, 10)}, ${check.expired ? "EXPIRED on" : "valid until"} ${r.expiresAt.slice(0, 10)}`);
  if (check.matches === true) console.log("  The network today is the same version that was stamped.");
  if (check.matches === false) console.log("  The network has CHANGED since it was stamped, so the stamp no longer applies.");
}

const commands = { key: makeKey, sign, verify, agentfacts: agentFacts, recalls: recallsOnly };
const run = commands[args[0]];
if (!run) {
  console.error("Use: npm run receipts -- key | sign | verify <receipt> [--live] | agentfacts | recalls");
  process.exit(1);
}
await run();
