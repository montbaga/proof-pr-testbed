// install-check.js: the install section's tabs, "Where exactly?" and "Check your page".
//
// The heading and steps follow the code tab, and "Where exactly?" shows where that tab's code
// goes: the line in a page's <head>, the two lines or the npm import in the file that calls
// boot(), or the workflow file for the GitHub Action.
//
// A site owner types the address of the page that holds their assistant. The check reads that
// page, and the page's own script files, and says whether the guard is there, whichever way it
// was added: the one line, the two lines, the npm package or the copied customs folder. When it
// is, the owner can take the "Protected by Agent Customs" badge, which links to a live inspection
// of the site.
//
// Pages are read the way any browser reads a public file, without cookies or a referrer.
// Nothing typed here is sent to Agent Customs.

const DESK = "https://montbaga.github.io/agent-customs/";
const ONE_LINE = /<script\b[^>]*\bsrc\s*=\s*["']https:\/\/cdn\.jsdelivr\.net\/(?:gh\/montbaga\/agent-customs@v|npm\/agent-customs@)(\d+\.\d+\.\d+)\/dist\/agent-customs\.js["'][^>]*>/i;
const TWO_LINES = /agent-customs@v?(\d+\.\d+\.\d+)\/site\/customs\/guard\.js/i;
const FOLDER = /["'][^"'\s]*customs\/guard\.js["']/;
const NPM = /from\s*["']agent-customs["']|Agent Customs: this runtime has no _compile step/;
const SCRIPT_TAG = /<script\b[^>]*>/gi;
const INLINE_SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
const NOT_CODE = /\btype\s*=\s*["']?(?:application\/(?:ld\+)?json|importmap|text\/template)/i;
const MAX_FILE = 2_000_000;
const MAX_SCRIPTS = 8;
const TITLES = {
  site: ["Protect your assistant", "in one line"],
  twolines: ["Protect your assistant", "in two lines"],
  npm: ["Protect your assistant", "with npm"],
  cli: ["Check any site", "from a terminal"],
  action: ["Check every pull request", "on GitHub"],
  extension: ["Inspect any live site", "from your browser"],
  mcp: ["Use the desk", "inside your AI tools"],
};

/**
 * The page address as typed, with https:// added when it is missing.
 *
 * :param input: What the owner typed.
 * :return: The URL, or null when it is not an http(s) address with a host name.
 */
export function siteAddress(input) {
  const typed = String(input ?? "").trim();
  if (!typed) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`);
    if (!/^https?:$/.test(url.protocol) || !url.hostname.includes(".")) return null;
    url.hash = "";
    return url;
  } catch {
    return null;
  }
}

/**
 * What a page's HTML says about the one-line install.
 *
 * :param html: The page's source.
 * :param current: {version, integrity} of the line on this page.
 * :return: {found, state, how, version, message}, or null when the line is not there.
 */
export function oneLineOnPage(html, current) {
  const text = String(html ?? "");
  const tag = text.match(ONE_LINE);
  if (!tag) return null;
  const version = tag[1];
  const integrity = tag[0].match(/\bintegrity\s*=\s*["']([^"']+)["']/i)?.[1] || "";
  const earlier = [...text.slice(0, tag.index).matchAll(SCRIPT_TAG)].filter((t) => !NOT_CODE.test(t[0])).length;
  const base = { found: true, how: "one line", version };
  if (version !== current.version) {
    return { ...base, state: "warn", message: `Guard found: one line, version ${version}. Version ${current.version} is out, so copy the new line to update.` };
  }
  if (!integrity) {
    return { ...base, state: "warn", message: `Guard found: one line, version ${version}, but without its fingerprint (integrity). Copy the whole line again.` };
  }
  if (integrity !== current.integrity) {
    return { ...base, found: false, state: "bad", message: `The line is there, but its fingerprint does not match version ${version}, so browsers will not run it. Copy the line again.` };
  }
  if (earlier) {
    return { ...base, state: "warn", message: `Guard found: one line, version ${version}. Move it above your other scripts, so it is on before your assistant starts.` };
  }
  return { ...base, state: "ok", message: `Guard found: one line, version ${version}, fingerprint matches.` };
}

/**
 * The other ways to add the guard, in a page or one of its script files.
 *
 * :param text: The page's source or a script's.
 * :param where: The file's name, for the message, or "" for the page itself.
 * :return: {found, state, how, version, message}, or null.
 */
export function guardInCode(text, where = "") {
  const code = String(text ?? "");
  const place = where ? `, in ${where}` : "";
  const two = code.match(TWO_LINES);
  if (two) return { found: true, state: "ok", how: "two lines", version: two[1], message: `Guard found: two lines, version ${two[1]}${place}.` };
  if (FOLDER.test(code) && code.includes("installCustomsGuard")) {
    return { found: true, state: "ok", how: "copied folder", version: "", message: `Guard found: the copied customs folder${place}.` };
  }
  if (NPM.test(code)) return { found: true, state: "ok", how: "npm", version: "", message: `Guard found: the npm package${place}.` };
  return null;
}

/**
 * The code in a page's inline script blocks. Code the page only shows as text, such as an
 * install example, does not run, so it is left out.
 *
 * :param html: The page's source.
 * :return: The blocks' code, joined.
 */
export function inlineCode(html) {
  return [...String(html ?? "").matchAll(INLINE_SCRIPT)]
    .filter(([, attributes]) => !/\bsrc\s*=/i.test(attributes) && !NOT_CODE.test(attributes))
    .map(([, , code]) => code)
    .join("\n");
}

/**
 * The page's own script files: same site as the page, in page order, at most MAX_SCRIPTS.
 *
 * :param html: The page's source.
 * :param page: The page's URL.
 * :return: [URL]
 */
export function pageScripts(html, page) {
  const urls = [];
  for (const [tag] of String(html ?? "").matchAll(SCRIPT_TAG)) {
    const src = tag.match(/\bsrc\s*=\s*["']([^"']+)["']/i)?.[1];
    if (!src) continue;
    let url;
    try { url = new URL(src, page); } catch { continue; }
    if (url.origin !== page.origin || urls.some((u) => u.href === url.href)) continue;
    urls.push(url);
    if (urls.length === MAX_SCRIPTS) break;
  }
  return urls;
}

/** Read a public file's text, or null when its host does not allow it or it cannot be reached. */
export async function readText(url, fetchImpl = globalThis.fetch) {
  try {
    const response = await fetchImpl(url.href, { credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer" });
    if (!response.ok) return null;
    const text = await response.text();
    return text.length > MAX_FILE ? text.slice(0, MAX_FILE) : text;
  } catch {
    return null;
  }
}

/**
 * Look for the guard on a page and in its script files.
 *
 * :param page: The page's URL.
 * :param current: {version, integrity} of the line on this page.
 * :param fetchImpl: fetch, or a stand-in for tests.
 * :return: {found, state, how, version, message}
 */
export async function checkPage(page, current, fetchImpl = globalThis.fetch) {
  const html = await readText(page, fetchImpl);
  if (html === null) {
    return { found: false, state: "warn", how: "", version: "", message: "Could not read this page from here. Its host may not let other sites read it, or it may be offline." };
  }
  const found = oneLineOnPage(html, current) || guardInCode(inlineCode(html));
  if (found) return found;
  for (const script of pageScripts(html, page)) {
    const inScript = guardInCode(await readText(script, fetchImpl), script.pathname.split("/").pop() || script.pathname);
    if (inScript) return inScript;
  }
  return { found: false, state: "warn", how: "", version: "", next: "where",
    message: "No guard on this page yet. Copy the code above and add it as steps 1 and 2 say." };
}

/**
 * The badge's HTML for one site.
 *
 * :param url: The site's address.
 * :return: The link and image, to paste into the site.
 */
export function badgeHtml(url) {
  const inspect = `${DESK}?inspect=${encodeURIComponent(url.href)}`;
  return `<a href="${inspect}"><img src="${DESK}badge.svg" alt="Protected by Agent Customs" width="232" height="46"></a>`;
}

/**
 * Wire "Where exactly?" and the check. The line's version and fingerprint come from the one-line
 * install on this page.
 *
 * :param section: The install section.
 */
export function initInstallCheck(section) {
  const line = section.querySelector("#guard-code")?.textContent.trim() || "";
  const current = {
    version: line.match(/agent-customs@v(\d+\.\d+\.\d+)/)?.[1] || "",
    integrity: line.match(/integrity="([^"]+)"/)?.[1] || "",
  };
  const $ = (selector) => section.querySelector(selector);
  const form = $(".ic-form");
  const input = $("#ic-address");
  const button = $(".ic-check");
  const result = $(".ic-result");
  const badge = $(".ic-badge");
  let way = "site";

  // Each "Where exactly?" opens its own example.
  const toggles = [...section.querySelectorAll(".ic-where")];
  const exampleOf = (toggle) => section.querySelector(`#${toggle.getAttribute("aria-controls")}`);
  const showWhere = (toggle, open) => {
    exampleOf(toggle).hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
  };
  for (const toggle of toggles) toggle.addEventListener("click", () => showWhere(toggle, exampleOf(toggle).hidden));
  const currentToggle = () => toggles.find((t) => !t.closest("[data-way]").hidden);

  // The heading, the line under it, the steps and the check follow the code tab. The heading is
  // only rewritten once a tab changes it, so its entrance animation is left alone until then.
  const title = section.querySelector("#guard-title");
  for (const tab of section.querySelectorAll(".code-tab[data-code-tab]")) {
    tab.addEventListener("click", () => {
      const next = tab.dataset.codeTab;
      if (next === way || !TITLES[next]) return;
      way = next;
      for (const part of section.querySelectorAll("[data-way]")) part.hidden = !part.dataset.way.split(" ").includes(way);
      for (const toggle of toggles) showWhere(toggle, false);
      const [words, marked] = TITLES[way];
      const em = document.createElement("em");
      em.textContent = marked;
      title.replaceChildren(`${words} `, em);
    });
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const page = siteAddress(input.value);
    badge.hidden = true;
    result.replaceChildren();
    if (!page) {
      result.hidden = false;
      result.dataset.state = "bad";
      result.append(icon("#i-alert"), text("Type your page's full address, for example https://your-site.github.io/."));
      return;
    }
    input.value = page.href;
    button.disabled = true;
    button.textContent = "Checking…";
    const found = await checkPage(page, current);
    button.disabled = false;
    button.textContent = "Check";
    result.hidden = false;
    result.dataset.state = found.state;
    const words = text(`${found.message} `);
    if (found.found && found.state !== "bad") {
      words.append(link("Get the badge", () => {
        badge.hidden = !badge.hidden;
        $(".ic-badge-code").textContent = badgeHtml(page);
      }));
    } else if (found.next === "where") {
      words.append(link("Where exactly?", () => {
        const toggle = currentToggle();
        showWhere(toggle, true);
        toggle.focus();
      }));
    }
    result.append(icon(found.state === "ok" ? "#i-seal" : "#i-alert"), words);
  });

  $(".ic-copy-badge").addEventListener("click", async (event) => {
    const copyButton = event.currentTarget;
    try {
      await navigator.clipboard.writeText($(".ic-badge-code").textContent);
      copyButton.textContent = "Copied";
    } catch {
      copyButton.textContent = "Copy blocked";
    }
    setTimeout(() => { copyButton.textContent = "Copy badge"; }, 2500);
  });
}

function text(value) {
  const span = document.createElement("span");
  span.textContent = value;
  return span;
}

function link(label, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "ic-link";
  button.textContent = label;
  button.addEventListener("click", onClick);
  return button;
}

function icon(href) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "receipt-icon");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", href);
  svg.append(use);
  return svg;
}
