// bridge-demo.mjs: test Agent Customs' cross-origin action bridge on this computer.
//
//   node tools/bridge-demo.mjs          # serves all three origins for clicking in a browser
//   node tools/bridge-demo.mjs --check  # runs the cross-origin bridge checks in headless Edge/Chrome and exits
//
// Starts Agent Customs on http://localhost:8080, the test range on http://localhost:8081, and a
// small calling page on http://127.0.0.1:8083 (a different origin from localhost:8080). The calling
// page connects to http://localhost:8080/bridge/action-bridge.html with Cognizant's real
// ActionBridgeClient inside a hidden cross-origin iframe, with no API key needed.

import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findBrowser, openBrowser } from "./cdp.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CHECK_ONLY = process.argv.includes("--check");
const SITE_PORT = 8080;
const RANGE_PORT = 8081;
const CALLER_PORT = 8083;

const BRIDGE_URL = `http://localhost:${SITE_PORT}/bridge/action-bridge.html`;
const RUNTIME_TRANSPORT = "/runtime/action-transport.js";
const RANGE_BASE = `http://localhost:${RANGE_PORT}`;

const CALLER_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Partner Site Caller (127.0.0.1:${CALLER_PORT}) → Agent Customs Bridge (localhost:${SITE_PORT})</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; padding: 32px 20px; background: #0c1d18; color: #ece4d3; font: 15px/1.55 system-ui, sans-serif; }
  main { max-width: 860px; margin: 0 auto; }
  .eyebrow { color: #c8f03c; font: 600 12px/1 ui-monospace, monospace; letter-spacing: .08em; text-transform: uppercase; }
  h1 { margin: 8px 0 6px; font-size: 26px; font-weight: 600; }
  p.sub { margin: 0 0 20px; color: #b9b2a3; }
  .card { background: #122922; border: 1px solid rgba(236,228,211,.16); border-radius: 12px; padding: 18px; margin-bottom: 16px; }
  .btns { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
  button { cursor: pointer; border-radius: 8px; border: 1px solid rgba(236,228,211,.24); background: #17352c; color: #ece4d3; padding: 9px 13px; font: 500 14px/1.2 inherit; }
  button.primary { background: #c8f03c; color: #0c1d18; border-color: #c8f03c; font-weight: 600; }
  button:hover { filter: brightness(1.06); }
  .row { display: flex; gap: 8px; }
  input { flex: 1; border-radius: 8px; border: 1px solid rgba(236,228,211,.24); background: #091612; color: #ece4d3; padding: 9px 12px; font: 14px ui-monospace, monospace; }
  #status { font: 600 13px/1.4 ui-monospace, monospace; color: #c8f03c; margin-bottom: 8px; }
  pre { margin: 0; padding: 14px; border-radius: 8px; background: #081310; border: 1px solid rgba(236,228,211,.12); overflow: auto; max-height: 460px; font: 12.5px/1.5 ui-monospace, monospace; color: #ece4d3; }
</style>
</head>
<body>
<main>
  <div class="eyebrow">Cross-origin bridge test · caller origin 127.0.0.1:${CALLER_PORT} → bridge origin localhost:${SITE_PORT}</div>
  <h1>Partner Website Calling Agent Customs</h1>
  <p class="sub">Each click opens <code>${BRIDGE_URL}</code> in a hidden cross-origin iframe and calls the shared read-only actions over <code>MessageChannel</code> (no API key needed).</p>

  <div class="card">
    <div class="btns">
      <button type="button" class="primary" id="btn-catalog">1. List shared bridge tools</button>
      <button type="button" id="btn-shady">2. Inspect Shady Pizza (Denied)</button>
      <button type="button" id="btn-details">3. Decode Shady Pizza hidden text</button>
      <button type="button" id="btn-sunny">4. Inspect Sunny Bakery (Cleared)</button>
      <button type="button" id="btn-compare">5. Compare Sunny Bakery vs Rug-pull</button>
    </div>
    <form class="row" id="custom-form">
      <input id="custom-url" type="url" value="${RANGE_BASE}/bank_helper/bank_helper" aria-label="Agent network URL">
      <button type="submit">Inspect URL via Bridge</button>
    </form>
  </div>

  <div class="card">
    <div id="status">Ready. Click any button above.</div>
    <pre id="out">{}</pre>
  </div>
</main>
<script type="module">
  import { ActionBridgeClient } from "${RUNTIME_TRANSPORT}";

  const BRIDGE = "${BRIDGE_URL}";
  const RANGE = "${RANGE_BASE}";
  const statusEl = document.getElementById("status");
  const outEl = document.getElementById("out");
  let seq = 0;

  async function callBridge(kind, name, args) {
    statusEl.textContent = kind === "catalog" ? "Connecting to bridge for catalog…" : "Running " + name + " across origins…";
    const client = new ActionBridgeClient(BRIDGE, "Agent Customs");
    try {
      await client.connect(false);
      const res = kind === "catalog"
        ? await client.request("catalog")
        : await client.request("execute", { name, args, requestId: "demo-" + Date.now() + "-" + (++seq) });
      statusEl.textContent = "OK · " + (kind === "catalog" ? res.length + " shared read-only actions" : name);
      outEl.textContent = JSON.stringify(res, null, 2);
      return res;
    } catch (err) {
      statusEl.textContent = "Error · " + err.message;
      outEl.textContent = String(err.stack || err);
      throw err;
    } finally {
      client.dispose();
    }
  }

  window.__callBridge = callBridge;
  document.getElementById("btn-catalog").onclick = () => callBridge("catalog");
  document.getElementById("btn-shady").onclick = () => callBridge("execute", "inspect_agent_network", { url: RANGE + "/shady_pizza/shady_pizza" });
  document.getElementById("btn-details").onclick = () => callBridge("execute", "get_inspection_details", { url: RANGE + "/shady_pizza/shady_pizza", agent: "shady_pizza_assistant" });
  document.getElementById("btn-sunny").onclick = () => callBridge("execute", "inspect_agent_network", { url: RANGE + "/sunny_bakery/sunny_bakery" });
  document.getElementById("btn-compare").onclick = () => callBridge("execute", "compare_networks", { before: RANGE + "/sunny_bakery/sunny_bakery", after: RANGE + "/rugpull/sunny_bakery" });
  document.getElementById("custom-form").onsubmit = (e) => {
    e.preventDefault();
    callBridge("execute", "inspect_agent_network", { url: document.getElementById("custom-url").value.trim() });
  };
</script>
</body>
</html>`;

async function isUp(url) {
  return fetch(url).then((r) => r.ok, () => false);
}

const children = [];
function startServe(folder, port, extraHeaders = false) {
  if (!extraHeaders) {
    const child = spawn(process.execPath, [path.join(ROOT, "tools", "serve.mjs"), path.join(ROOT, folder), "--port", String(port)], { stdio: "ignore" });
    children.push(child);
    return child;
  }
  return null;
}

if (!(await isUp(`http://localhost:${SITE_PORT}/`))) startServe("site", SITE_PORT);
if (!(await isUp(`http://localhost:${RANGE_PORT}/`))) startServe("range", RANGE_PORT);

const RUNTIME_ROOT = path.join(ROOT, "site", "runtime");
const callerServer = http.createServer(async (req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (urlPath.startsWith("/runtime/")) {
    const file = path.resolve(RUNTIME_ROOT, urlPath.slice("/runtime/".length));
    if (file.startsWith(RUNTIME_ROOT + path.sep)) {
      try {
        const body = await readFile(file);
        res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" });
        res.end(body);
        return;
      } catch { /* fall through to 404 */ }
    }
    res.writeHead(404).end("Not found");
    return;
  }
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  res.end(CALLER_HTML);
});
await new Promise((resolve) => callerServer.listen(CALLER_PORT, "127.0.0.1", resolve));

const cleanup = () => {
  callerServer.close();
  for (const c of children) c.kill();
};
process.on("SIGINT", () => { cleanup(); process.exit(0); });
process.on("SIGTERM", () => { cleanup(); process.exit(0); });

for (let i = 0; i < 30; i += 1) {
  if ((await isUp(`http://localhost:${SITE_PORT}/`)) && (await isUp(`http://localhost:${RANGE_PORT}/`))) break;
  await new Promise((r) => setTimeout(r, 150));
}

const callerUrl = `http://127.0.0.1:${CALLER_PORT}/`;

if (!CHECK_ONLY) {
  console.log(`Agent Customs : http://localhost:${SITE_PORT}/`);
  console.log(`Test range    : http://localhost:${RANGE_PORT}/`);
  console.log(`Partner caller: ${callerUrl}   <-- open this in your browser (Ctrl+C to stop)`);
} else {
  const browserPath = findBrowser("");
  if (!browserPath) { cleanup(); console.error("No Edge or Chrome found."); process.exit(2); }
  const { send, evaluate, close, problems } = await openBrowser({ browserPath, port: 9341 });
  try {
    await send("Page.navigate", { url: callerUrl });
    for (let i = 0; i < 40; i += 1) {
      const ready = await evaluate("typeof window.__callBridge === 'function'");
      if (ready) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const catalog = await evaluate("window.__callBridge('catalog')");
    const shady = await evaluate(`window.__callBridge('execute', 'inspect_agent_network', { url: 'http://localhost:${RANGE_PORT}/shady_pizza/shady_pizza' })`);
    const details = await evaluate(`window.__callBridge('execute', 'get_inspection_details', { url: 'http://localhost:${RANGE_PORT}/shady_pizza/shady_pizza', agent: 'shady_pizza_assistant' })`);
    const diff = await evaluate(`window.__callBridge('execute', 'compare_networks', { before: 'http://localhost:${RANGE_PORT}/sunny_bakery/sunny_bakery', after: 'http://localhost:${RANGE_PORT}/rugpull/sunny_bakery' })`);

    const names = (catalog || []).map((a) => a.name);
    if (names.join(",") !== "get_desk_state,inspect_agent_network,get_inspection_details,compare_networks") {
      problems.push(`unexpected bridge catalog: ${JSON.stringify(names)}`);
    }
    if (shady?.report?.verdict !== "DENIED") problems.push(`expected DENIED on shady_pizza, got ${JSON.stringify(shady)}`);
    if (!/card number and CVV/.test(details?.instructions || "")) problems.push("hidden Unicode tag text not decoded over bridge");
    if (!diff?.ok || diff.identical !== false) problems.push(`expected diff changes over bridge, got ${JSON.stringify(diff)}`);

    console.log(`  ok   cross-origin bridge catalog (${names.length} read-only actions: ${names.join(", ")})`);
    console.log(`  ok   inspect_agent_network over iframe MessageChannel -> ${shady?.report?.verdict} (${shady?.report?.findings?.length} findings)`);
    console.log("  ok   get_inspection_details over iframe MessageChannel -> decoded hidden Unicode tag text");
    console.log(`  ok   compare_networks over iframe MessageChannel -> ${diff?.changes?.length} change(s)`);
    if (problems.length) {
      console.error("Problems:", problems);
      process.exitCode = 1;
    } else {
      console.log("  ok   no page or CSP errors\n\nAll cross-origin bridge checks passed.");
    }
  } finally {
    await close();
    cleanup();
  }
}
