// agentfacts.js: a signed stamp, also written as a NANDA AgentFacts document
// (https://github.com/projnanda/agentfacts-format), so registries that read AgentFacts can show
// Agent Customs' verdict. The stamp goes in "certification" (level, issuer, dates) and
// "evaluations" (when it was inspected, and the signed receipt as the audit trail). The fact
// sheet itself is not signed: anyone checking it follows auditTrail to the ES256 receipt.

import { stripHiddenChars } from "./customs/unicode.js";

const MODALITIES = ["text"];

const plain = (text, max) => {
  const flat = stripHiddenChars(String(text ?? "")).replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};
const slug = (text) => String(text).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "agent";

/**
 * The AgentFacts document for one signed stamp.
 *
 * :param signed: A signed receipt, {receipt, signature}.
 * :param report: The inspection the stamp was made from; its fingerprint must match the stamp's.
 * :param options.receiptUrl: The public address of the signed receipt.
 * :return: An AgentFacts object.
 */
export function agentFactsFor(signed, report, { receiptUrl }) {
  const r = signed.receipt;
  if (!report?.identity?.hash || report.identity.hash !== r.fingerprint) {
    throw new Error(`The inspection of ${r.network} does not match its stamp's fingerprint.`);
  }
  const url = new URL(r.network);
  const identity = report.identity;
  const name = identity.frontMan || report.target?.network || url.pathname.split("/").filter(Boolean).pop() || url.host;
  const label = plain(identity.brand || report.target?.network || url.host, 120);
  const auditor = `Agent Customs, ES256 key ${signed.signature.keyId}`;
  return {
    id: r.network,
    agent_name: `urn:agent:${url.host}:${slug(name)}`,
    label,
    description: plain(identity.description, 500) || `${label}, an agent network at ${r.network}.`,
    version: r.fingerprint,
    provider: { name: url.host, url: `${url.origin}/` },
    endpoints: { static: [r.network] },
    capabilities: {
      modalities: MODALITIES,
      // An Open Agentic Web network runs in the visitor's browser on the visitor's own key.
      authentication: { methods: report.protocol === "open-agentic-web" ? ["none"] : [] },
    },
    skills: [{
      id: slug(name),
      description: plain(identity.description, 300) || `Answers requests to ${label}.`,
      inputModes: MODALITIES,
      outputModes: MODALITIES,
    }],
    certification: {
      level: r.stamp,
      issuer: `Agent Customs (${r.inspector.site})`,
      issuanceDate: r.inspectedAt,
      expirationDate: r.expiresAt,
    },
    evaluations: {
      lastAudited: r.inspectedAt,
      auditTrail: receiptUrl,
      auditorID: auditor,
    },
  };
}

/**
 * A stamp's AgentFacts document once its network is recalled: the certification reads
 * "Recalled" and ends on the recall date, and the audit trail is the signed recall list, so a
 * registry that reads the file no longer sees the old stamp as valid.
 *
 * :param facts: The stamp's AgentFacts document, from agentFactsFor.
 * :param recall: The network's recall, {network, reason, recalledAt}.
 * :param options.listUrl: The public address of the signed recall list.
 * :return: The document.
 */
export function recalledAgentFacts(facts, recall, { listUrl }) {
  const at = `${recall.recalledAt}T00:00:00.000Z`;
  return {
    ...facts,
    certification: { ...facts.certification, level: "Recalled", issuanceDate: at, expirationDate: at },
    evaluations: { ...facts.evaluations, lastAudited: at, auditTrail: listUrl },
  };
}

/** Where a stamp's AgentFacts document is kept, next to the stamp: "x/y.json" gives "x/y.agentfacts.json". */
export function agentFactsPath(receiptPath) {
  return receiptPath.replace(/\.json$/, "") + ".agentfacts.json";
}
