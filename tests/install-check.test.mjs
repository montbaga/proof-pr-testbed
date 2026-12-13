// Tests for "Where exactly?" and "Check your page" in the one-line install section.
// Run from the project folder: node --test tests/install-check.test.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { badgeHtml, checkPage, guardInCode, oneLineOnPage, pageScripts, readText, siteAddress } from "../site/install-check.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const index = await readFile(path.join(ROOT, "site", "index.html"), "utf8");
const practiceSite = await readFile(path.join(ROOT, "practice", "site.js"), "utf8");
const codeLine = index.match(/<code id="guard-code">([\s\S]*?)<\/code>/)[1].replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const current = { version: codeLine.match(/agent-customs@v(\d+\.\d+\.\d+)/)[1], integrity: codeLine.match(/integrity="([^"]+)"/)[1] };
const page = (head) => `<!doctype html><html><head>${head}</head><body><div id="agent-app"></div></body></html>`;
const SHOP = new URL("https://yourname.github.io/my-shop/");
const serve = (files) => async (url) => (url in files ? { ok: true, text: async () => files[url] } : { ok: false, status: 404 });

test("the address is read as typed, with https added, and anything else is refused", () => {
  assert.equal(siteAddress("yourname.github.io/my-shop/")?.href, "https://yourname.github.io/my-shop/");
  assert.equal(siteAddress(" https://shop.example.org/#top ")?.href, "https://shop.example.org/");
  assert.equal(siteAddress("http://127.0.0.1:8080/")?.href, "http://127.0.0.1:8080/");
  for (const bad of ["", "   ", "localhost", "javascript:alert(1)", "ftp://shop.example.org/", "https://", null]) assert.equal(siteAddress(bad), null, String(bad));
});

test("the page's own one line passes, as published", () => {
  const result = oneLineOnPage(page(codeLine + '<script type="module" src="site.js"></script>'), current);
  assert.deepEqual([result.found, result.state, result.how, result.version], [true, "ok", "one line", current.version]);
  assert.equal(result.message, `Guard found: one line, version ${current.version}, fingerprint matches.`);
  assert.equal(oneLineOnPage(page('<script src="site.js"></script>'), current), null);
});

test("the one-line check says what to fix: an old version, no fingerprint, a wrong one, or the line below other scripts", () => {
  const old = oneLineOnPage(page(codeLine.replace(`@v${current.version}`, "@v1.2.12")), current);
  assert.deepEqual([old.found, old.state], [true, "warn"]);
  assert.match(old.message, /version 1\.2\.12\. Version .+ is out, so copy the new line to update\./);
  assert.match(oneLineOnPage(page(codeLine.replace(/\s*integrity="[^"]+"/, "")), current).message, /without its fingerprint/);
  const wrong = oneLineOnPage(page(codeLine.replace(current.integrity, "sha384-AAAA")), current);
  assert.deepEqual([wrong.found, wrong.state], [false, "bad"]);
  assert.match(wrong.message, /browsers will not run it/);
  const late = oneLineOnPage(page(`<script src="analytics.js"></script>${codeLine}`), current);
  assert.deepEqual([late.found, late.state], [true, "warn"]);
  assert.match(late.message, /Move it above your other scripts/);
  assert.equal(oneLineOnPage(page(`<script type="application/ld+json">{}</script>${codeLine}`), current).state, "ok", "a data block does not run first");
  const npmCdn = oneLineOnPage(page(codeLine.replace(`gh/montbaga/agent-customs@v${current.version}`, `npm/agent-customs@${current.version}`)), current);
  assert.equal(npmCdn.state, "ok");
  const shown = page(`<p>&lt;script src="https://cdn.jsdelivr.net/gh/montbaga/agent-customs@v${current.version}/dist/agent-customs.js"&gt;</p>`);
  assert.equal(oneLineOnPage(shown, current), null, "a line shown as text is not the guard");
});

test("the other ways are found in code: two lines, the copied folder (as the practice site does it) and npm", () => {
  const two = guardInCode(`import { installCustomsGuard } from "https://cdn.jsdelivr.net/gh/montbaga/agent-customs@v${current.version}/site/customs/guard.js";`, "site.js");
  assert.deepEqual([two.how, two.state, two.message], ["two lines", "ok", `Guard found: two lines, version ${current.version}, in site.js.`]);
  assert.equal(guardInCode(`import { installCustomsGuard } from "https://cdn.jsdelivr.net/gh/montbaga/agent-customs@v${current.version}/site/customs/guard.js";`, "app.js").message,
    `Guard found: two lines, version ${current.version}, in app.js.`, "any file name works");
  const folder = guardInCode(practiceSite, "site.js");
  assert.deepEqual([folder.how, folder.message], ["copied folder", "Guard found: the copied customs folder, in site.js."]);
  assert.equal(guardInCode('import { installCustomsGuard } from "agent-customs";\ninstallCustomsGuard(engine);', "app.js").how, "npm");
  assert.equal(guardInCode('throw new Error("Agent Customs: this runtime has no _compile step to guard.")', "bundle.js").how, "npm", "a bundle keeps the guard's own message");
  assert.equal(guardInCode('import "./customs/guard.js"; // not called'), null, "an import alone does not install it");
  assert.equal(guardInCode("console.log('hello')"), null);
});

test("only the page's own script files are read, in order, at most eight", () => {
  const html = page(['<script src="site.js"></script>', '<script type="module" src="/js/app.js"></script>', '<script src="https://cdn.example.com/x.js"></script>',
    '<script src="site.js"></script>', ...Array.from({ length: 10 }, (_, i) => `<script src="more${i}.js"></script>`)].join(""));
  const urls = pageScripts(html, SHOP).map((u) => u.href);
  assert.equal(urls.length, 8);
  assert.deepEqual(urls.slice(0, 3), ["https://yourname.github.io/my-shop/site.js", "https://yourname.github.io/js/app.js", "https://yourname.github.io/my-shop/more0.js"]);
});

test("checking a page: on the page, in its scripts, not there, or not readable", async () => {
  assert.equal((await checkPage(SHOP, current, serve({ [SHOP.href]: page(codeLine) }))).how, "one line");
  const inScript = await checkPage(SHOP, current, serve({
    [SHOP.href]: page('<script type="module" src="site.js"></script>'),
    [`${SHOP.href}site.js`]: practiceSite,
  }));
  assert.deepEqual([inScript.found, inScript.message], [true, "Guard found: the copied customs folder, in site.js."]);
  const none = await checkPage(SHOP, current, serve({ [SHOP.href]: page('<script src="site.js"></script>'), [`${SHOP.href}site.js`]: "boot();" }));
  assert.deepEqual([none.found, none.state, none.next], [false, "warn", "where"]);
  assert.equal(none.message, "No guard on this page yet. Copy the code above and add it as steps 1 and 2 say.");
  const inline = await checkPage(SHOP, current, serve({ [SHOP.href]: page('<script type="module">import { installCustomsGuard } from "./customs/guard.js";\ninstallCustomsGuard(engine);</script>') }));
  assert.deepEqual([inline.found, inline.message], [true, "Guard found: the copied customs folder."]);
  const unreadable = await checkPage(SHOP, current, async () => { throw new TypeError("blocked by CORS"); });
  assert.deepEqual([unreadable.found, unreadable.state], [false, "warn"]);
  assert.match(unreadable.message, /Could not read this page from here/);
});

test("code a page only shows as text is not the guard: the practice page without its two lines has none", async () => {
  const practicePage = await readFile(path.join(ROOT, "practice", "index.html"), "utf8");
  assert.match(practicePage, /installCustomsGuard\(booted\.engine\)/, "the practice page shows the two lines");
  const withoutGuard = practiceSite.replace(/^import \{ installCustomsGuard \}.*\n/m, "").replace(/^\s*installCustomsGuard\(booted\.engine\);.*\n/m, "");
  assert.doesNotMatch(withoutGuard, /installCustomsGuard/);
  const files = { [SHOP.href]: practicePage };
  for (const script of pageScripts(practicePage, SHOP)) files[script.href] = script.pathname.endsWith("/site.js") ? withoutGuard : "";
  const result = await checkPage(SHOP, current, serve(files));
  assert.deepEqual([result.found, result.next], [false, "where"]);
  files[`${SHOP.href}site.js`] = practiceSite;
  assert.equal((await checkPage(SHOP, current, serve(files))).message, "Guard found: the copied customs folder, in site.js.");
});

test("files are read without cookies or a referrer, and a large one is cut", async () => {
  let asked = null;
  await readText(SHOP, async (url, init) => { asked = init; return { ok: true, text: async () => "" }; });
  assert.deepEqual([asked.credentials, asked.referrerPolicy], ["omit", "no-referrer"]);
  assert.equal((await readText(SHOP, async () => ({ ok: true, text: async () => "x".repeat(3_000_000) }))).length, 2_000_000);
  assert.equal(await readText(SHOP, async () => ({ ok: false, status: 404 })), null);
});

test("the badge links to a live inspection of the site and shows the published badge", () => {
  assert.equal(badgeHtml(SHOP),
    '<a href="https://montbaga.github.io/agent-customs/?inspect=https%3A%2F%2Fyourname.github.io%2Fmy-shop%2F"><img src="https://montbaga.github.io/agent-customs/badge.svg" alt="Protected by Agent Customs" width="232" height="46"></a>');
  assert.doesNotMatch(badgeHtml(new URL('https://shop.example.org/"><script>alert(1)</script>')), /<script/, "the address is encoded, so it cannot add markup");
});

test("the section has its parts, and the badge file is in the site", async () => {
  for (const part of ['class="ic-link ic-where"', 'aria-controls="ic-example"', 'id="ic-example" class="ic-example" hidden', 'id="install-check"',
    '<p data-way="twolines" hidden><strong>Copy the two lines.</strong>', '<p data-way="twolines" hidden><strong>Open your site.js,</strong> the file that calls boot(). Paste the first line at the very top. Then search for <code>await boot(</code>',
    'aria-controls="ic-example-two"', 'id="ic-example-two" class="ic-example" hidden',
    'class="ic-form"', 'for="ic-address"', 'id="ic-address"', "ic-check", 'class="receipt-line ic-result"', 'class="ic-badge" hidden', "ic-badge-code", "ic-copy-badge", 'src="badge.svg"', '<a href="badge.svg" download>badge.svg</a>']) {
    assert.ok(index.includes(part), part);
  }
  assert.match(await readFile(path.join(ROOT, "site", "badge.svg"), "utf8"), /Protected by Agent Customs/);
});

const view = await readFile(path.join(ROOT, "site", "view.js"), "utf8");
const exampleText = (id) => index.match(new RegExp(`<pre id="${id}"[^>]*>([\\s\\S]*?)</pre>`))[1].replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const tabCode = (tab) => view.match(new RegExp(`\\n    ${tab}: \\[([\\s\\S]*?)\\]\\.join`))[1].split("\n")
  .map((line) => line.trim().replace(/,$/, "")).filter((line) => /^["']/.test(line)).map((line) => (line.startsWith("'") ? line.slice(1, -1) : JSON.parse(line)))
  .filter((line) => line.trim() && !/^\s*(#|\/\/)/.test(line));

test("every tab with a place to put its code has a heading, its own steps and a Where exactly? example", () => {
  const tabs = [...index.matchAll(/data-code-tab="([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(tabs, ["site", "twolines", "npm", "cli", "action", "extension", "mcp"]);
  const ways = [...index.matchAll(/data-way="([a-z ]+)"/g)].flatMap((m) => m[1].split(" "));
  for (const tab of tabs) assert.ok(ways.filter((w) => w === tab).length >= 4, `${tab} has its own line under the heading and three steps`);
  for (const [tab, id] of [["site", "ic-example"], ["twolines", "ic-example-two"], ["npm", "ic-example-npm"], ["action", "ic-example-action"]]) {
    const step = index.match(new RegExp(`<p data-way="${tab}"[^>]*>(?:(?!</p>).)*aria-controls="${id}"`));
    assert.ok(step, `${tab}'s step opens ${id}`);
  }
});

test("each example holds its tab's code exactly as the code box shows it", () => {
  const box = codeLine.split("\n").map((line) => line.trim());
  for (const line of box) assert.ok(exampleText("ic-example").includes(line), line);
  for (const [tab, id] of [["twolines", "ic-example-two"], ["npm", "ic-example-npm"], ["action", "ic-example-action"]]) {
    const lines = tabCode(tab).filter((line) => !line.startsWith("npm install"));
    assert.ok(lines.length >= 2, tab);
    for (const line of lines) assert.ok(exampleText(id).includes(line), `${tab}: ${line}`);
  }
});

test("the two-line example holds the Two lines tab's exact lines, placed as the practice site places them", async () => {
  const example = exampleText("ic-example-two");
  const lines = tabCode("twolines");
  assert.equal(lines.length, 2);
  for (const line of lines) assert.ok(example.includes(line), line);
  assert.ok(example.indexOf(lines[0]) < example.indexOf('const booted = await boot("#agent-app"'), "the import comes first");
  assert.ok(example.indexOf('const booted = await boot("#agent-app"') < example.indexOf(lines[1]), "the install comes right after boot");
  assert.ok(practiceSite.indexOf("import { installCustomsGuard }") < practiceSite.indexOf('const booted = await boot("#agent-app"'));
  assert.ok(practiceSite.indexOf('const booted = await boot("#agent-app"') < practiceSite.indexOf("installCustomsGuard(booted.engine)"));
});

test("the two-line and npm examples show the kit's own site.js around the lines, as a site owner sees it", () => {
  // practice/site.js is the kit's template site.js, filled in, with the guard's lines added.
  const kit = practiceSite.split("\n").filter((line) => !line.includes("installCustomsGuard")).map((line) => line.trim()).join("\n");
  for (const id of ["ic-example-two", "ic-example-npm"]) {
    const labels = exampleText(id).split("\n").filter((line) => line.startsWith("↓"));
    assert.equal(labels.length, 2, `${id}: one "paste here" label per line`);
    const example = exampleText(id).split("\n").filter((line) => !line.startsWith("↓")).map((line) => line.trim());
    assert.match(example[0], /^import \{ installCustomsGuard \} from /, `${id}: line 1 is the very first line`);
    assert.ok(kit.startsWith(`${example[1]}\n`), `${id}: the next line is the kit's first line`);
    const boot = example.slice(example.findIndex((line) => line.includes("await boot(")));
    const install = boot.findIndex((line) => line.includes("installCustomsGuard"));
    assert.equal(boot[install - 1], "});", `${id}: line 2 sits under the }); of boot`);
    const around = [...boot.slice(0, install), boot[install + 1]].join("\n");
    assert.ok(kit.includes(around), `${id}: the lines around it are the kit's own`);
  }
});
