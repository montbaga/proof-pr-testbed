// motion.js: the scan light, the stamps and the printing, no dependencies.
//  - The hidden sentence: a scan line reads the two cards and uncovers what the model reads.
//  - Reports: the stamp lands (styles.css), the report takes the hit and the MRZ line prints.
//  - Headings, install steps, principles and the closing line rise in the first time they are seen.
//  - The install code prints row by row; the address field is read while a network is inspected.
//  - The diagram's stamp steps through the three verdicts; the lab and the bench come in on view.
//  - The desk: new panels settle, results are read by the scan line, and approvals and copies are stamped.
// The replay's scan line is in hero-demo.js and the palette change in effects.js.
// Stamps the visitor causes make a thud (sound.js); stamps that land while scrolling stay silent.
// Under reduced motion nothing here moves: the page shows the finished state.

import { stampSound } from "./sound.js";

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";
const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const el = (tag, props = {}) => Object.assign(document.createElement(tag), props);
const decorative = (node) => { node.setAttribute("aria-hidden", "true"); return node; };

// Runs fn once, the first time at least `share` of `node` is visible or it fills half the screen
// (a tall block on a phone may never show a large share of itself).
function onFirstView(node, fn, share = 0.4) {
  const io = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting && (e.intersectionRatio >= share || e.intersectionRect.height >= innerHeight * 0.5))) return;
    io.disconnect();
    fn();
  }, { threshold: Array.from({ length: 21 }, (_, i) => i / 20) });
  io.observe(node);
}
const onScreen = (node) => { const r = node.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; };

// Wraps each word of `node` (words inside <em> too) in a mask; returns the words.
function maskWords(node, cls) {
  const words = [];
  const walk = (parent) => {
    for (const child of [...parent.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) {
        const parts = document.createDocumentFragment();
        for (const part of child.textContent.split(/(\s+)/)) {
          if (!part) continue;
          if (/^\s+$/.test(part)) { parts.append(part); continue; }
          const word = el("span", { textContent: part });
          const mask = el("span", { className: cls });
          mask.append(word);
          parts.append(mask);
          words.push(word);
        }
        child.replaceWith(parts);
      } else if (child.nodeType === Node.ELEMENT_NODE) walk(child);
    }
  };
  walk(node);
  return words;
}

const riseWords = (words, gap = 60) => words.forEach((w, i) => w.animate(
  [{ transform: "translateY(110%)" }, { transform: "translateY(0)" }], { duration: 760, delay: i * gap, easing: EASE_OUT, fill: "both" }));
const riseIn = (nodes, gap = 70, delay = 0, dist = 16) => [...nodes].forEach((n, i) => n.animate(
  [{ opacity: 0, transform: `translateY(${dist}px)` }, { opacity: 1, transform: "translateY(0)" }], { duration: 560, delay: delay + i * gap, easing: EASE_OUT, fill: "backwards" }));
// The same landing as a report stamp: down from 3x with wet ink, a small hit, then rest.
// With a loudness, the thud plays when the stamp hits, a third of the way through (175 ms).
const stampDown = (node, delay = 0, rest = "0deg", loudness = 0) => {
  if (loudness) setTimeout(() => stampSound(loudness), delay + 175);
  return node.animate([
    { opacity: 0, scale: 3, rotate: "-1deg", filter: "blur(7px)", easing: "cubic-bezier(.3, 0, .8, .4)" },
    { opacity: 1, scale: 1.04, rotate: rest, filter: "blur(.5px)", offset: .34, easing: EASE_OUT },
    { opacity: 1, scale: 1, rotate: rest, filter: "blur(0)" },
  ], { duration: 520, delay, fill: "backwards" });
};
const restingTurn = (node) => { const r = getComputedStyle(node).rotate; return r && r !== "none" ? r : "0deg"; };

// A lime line that reads `box` once from top to bottom.
function scanDown(box, { delay = 0, duration = 1100 } = {}) {
  const line = decorative(el("span", { className: "box-scan" }));
  box.append(line);
  const h = Math.max(4, box.offsetHeight - 2);
  line.animate([{ transform: "translateY(0)", opacity: 0 }, { transform: `translateY(${h * .08}px)`, opacity: 1, offset: .08 },
    { transform: `translateY(${h * .92}px)`, opacity: 1, offset: .92 }, { transform: `translateY(${h}px)`, opacity: 0 }],
    { duration, delay, easing: "linear", fill: "both" }).finished.then(() => line.remove(), () => line.remove());
}
// True when a mutation added real content, not one of our own scan lines.
const addedContent = (mutations) => mutations.some((m) => [...m.addedNodes].some((n) => n instanceof Element && !n.classList.contains("box-scan")));

// ---- The sentence you can't see -------------------------------------------------------------
function hiddenSentence() {
  const decode = document.querySelector(".decode");
  if (!decode) return;
  const seen = decode.querySelector(".decode-seen");
  const hidden = decode.querySelector(".decode-hidden");
  const tags = decorative(el("span", { className: "decode-tags", title: "182 invisible characters" }));
  seen.append(tags);
  const scan = decorative(el("div", { className: "decode-scan" }));
  const again = el("button", { type: "button", className: "rescan", textContent: "Scan again" });
  decode.append(scan, again);
  if (reduced()) { again.hidden = true; return; }
  decode.classList.add("scan-ready");

  let running = [];
  const play = () => {
    running.forEach((a) => a.cancel());
    running = [];
    const box = decode.getBoundingClientRect();
    const span = (node) => { const r = node.getBoundingClientRect(); return { top: r.top - box.top, bottom: r.bottom - box.top }; };
    const s = span(seen), h = span(hidden), t = span(tags);
    const y0 = s.top - 28, y1 = h.bottom + 2, length = y1 - y0;
    const PASS = 2200, FADE = 520;                       // a constant speed, like a scanner, then the light goes out
    const at = (y) => Math.max(0, ((y - y0) / length) * PASS);
    const lime = cssVar("--c3"), red = cssVar("--bad");
    const animate = (node, frames, options) => { const a = node.animate(frames, options); running.push(a); return a; };
    const k = PASS / (PASS + FADE);
    animate(scan, [
      { transform: `translateY(${y0}px)`, opacity: 0 },
      { transform: `translateY(${y0 + 36}px)`, opacity: 1, offset: (36 / length) * k },
      { transform: `translateY(${y1}px)`, opacity: 1, offset: k },
      { transform: `translateY(${y1}px)`, opacity: 0 },
    ], { duration: PASS + FADE, easing: "linear", fill: "both" });
    animate(tags, [{ opacity: 1 }, { opacity: .45 }], { delay: at((t.top + t.bottom) / 2), duration: 800, easing: EASE_OUT, fill: "forwards" });
    animate(seen, [{ boxShadow: `inset 0 0 0 1px ${lime}55` }, { boxShadow: "inset 0 0 0 1px transparent" }], { delay: at(s.top), duration: at(s.bottom) - at(s.top) + 500, easing: "ease-out" });
    animate(hidden, [{ clipPath: "inset(0 0 100% 0 round 20px)" }, { clipPath: "inset(0 0 0% 0 round 20px)" }],
      { delay: at(h.top), duration: at(h.bottom) - at(h.top), easing: "linear", fill: "forwards" });
    // Each hidden word catches the light as it is uncovered, then turns to the verdict red.
    for (const word of hidden.querySelectorAll(".dw, .decode-label")) {
      const settled = word.classList.contains("decode-label") ? getComputedStyle(word).color : red;
      animate(word, [{ color: lime, textShadow: `0 0 14px ${lime}` }, { color: settled, textShadow: "0 0 0 transparent" }],
        { delay: at(span(word).top), duration: 900, easing: EASE_OUT, fill: "backwards" });
    }
  };
  again.addEventListener("click", play);
  onFirstView(decode, play, 0.6);
}

// ---- Reports: the hit and the MRZ line ------------------------------------------------------
function reports() {
  if (reduced()) return;
  const done = new WeakSet();
  const hit = (stamp) => {
    if (done.has(stamp)) return;
    done.add(stamp);
    // Only a stamp on screen makes a sound: comparing two versions also draws reports in a hidden tab.
    if (stamp.checkVisibility ? stamp.checkVisibility() : stamp.offsetParent !== null) setTimeout(() => stampSound(1), 180);
    (stamp.closest(".report-head") || stamp.parentElement).animate([
      { transform: "translate(0, 0)" }, { transform: "translate(6px, -4px)" }, { transform: "translate(-4px, 3px)" },
      { transform: "translate(2px, -1px)" }, { transform: "translate(0, 0)" },
    ], { duration: 150, delay: 175, easing: "linear" });
  };
  const print = (mrz) => {
    if (done.has(mrz)) return;
    done.add(mrz);
    mrz.animate([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 0)" }],
      { duration: 1200, delay: 450, easing: `steps(${Math.max(20, Math.round(mrz.clientWidth / 11))}, end)`, fill: "backwards" });
  };
  const look = (node) => {
    if (!(node instanceof Element)) return;
    if (node.matches(".stamp.animate")) hit(node);
    if (node.matches(".mrz")) print(node);
    node.querySelectorAll(".stamp.animate").forEach(hit);
    node.querySelectorAll(".mrz").forEach(print);
  };
  new MutationObserver((list) => { for (const m of list) m.addedNodes.forEach(look); })
    .observe(document.body, { childList: true, subtree: true });
}

// ---- The logo: the box draws itself, then the tick ------------------------------------------
function logo() {
  const mark = document.querySelector(".brand-mark");
  if (!mark || reduced()) return;
  // One dash longer than the box: the box draws first and the shorter tick appears last.
  mark.style.strokeDasharray = "100";
  mark.animate([{ strokeDashoffset: 100 }, { strokeDashoffset: 0 }], { duration: 1300, delay: 250, easing: "cubic-bezier(0.65, 0, 0.35, 1)", fill: "both" });
}

// ---- Section headings -----------------------------------------------------------------------
function headings() {
  for (const h of document.querySelectorAll("#hidden h2, #guard h2, #workspace .section-head h2, #lab h2, #how h2")) {
    h.classList.add("rise-h");
    const words = maskWords(h, "hw");
    if (reduced()) continue;
    const lead = h.parentElement.querySelector(".section-sub");
    for (const w of words) w.style.transform = "translateY(110%)";
    if (lead) lead.style.opacity = "0";
    onFirstView(h, () => {
      riseWords(words);
      if (lead) { lead.style.opacity = ""; riseIn([lead], 0, 160 + words.length * 60, 12); }
    }, 0.6);
  }
}

// ---- Protect your assistant: the steps and the code -----------------------------------------
function installCode() {
  const code = document.getElementById("guard-code");
  const steps = [...document.querySelectorAll(".install-steps li")];
  if (!code || reduced()) return;
  const pre = code.closest("pre") || code;
  // The code keeps its own layout; the box is uncovered one row at a time, like a printer.
  const print = () => {
    const box = getComputedStyle(pre);
    const row = parseFloat(getComputedStyle(code).lineHeight) || 24;
    const top = parseFloat(box.paddingTop) || 0;
    const height = pre.getBoundingClientRect().height;
    const rows = Math.max(1, Math.round((height - top - (parseFloat(box.paddingBottom) || 0)) / row));
    const frames = [];
    for (let k = 0; k <= rows; k++) {
      const shown = k === rows ? height : top + k * row;
      frames.push({ clipPath: `inset(0 0 ${Math.max(0, height - shown)}px 0)`, offset: k / rows, easing: "step-end" });
    }
    pre.animate(frames, { duration: 120 + rows * 130, fill: "backwards" });
  };
  // The steps and the code come in as each reaches the screen: on a phone the code is below the steps.
  const list = steps[0]?.closest(".install-steps");
  for (const s of steps) s.style.opacity = "0";
  if (list) {
    onFirstView(list, () => {
      for (const s of steps) s.style.opacity = "";
      riseIn(steps, 110, 120);
    }, 0.25);
  }
  onFirstView(code, print, 0.4);
  for (const tab of document.querySelectorAll(".code-tab[data-code-tab]")) tab.addEventListener("click", () => requestAnimationFrame(print));
}

// ---- The address field is read while a network is inspected ----------------------------------
function addressScan() {
  const form = document.getElementById("inspect-form");
  const row = form?.querySelector(".inspect-row");
  const input = document.getElementById("inspect-url");
  if (!form || !row || !input || reduced()) return;
  const line = decorative(el("span", { className: "field-scan" }));
  row.append(line);
  form.addEventListener("submit", () => {
    if (!input.value.trim()) return;
    const w = input.offsetWidth;
    line.animate([{ transform: "translateX(0)", opacity: 0 }, { transform: `translateX(${w * .08}px)`, opacity: 1, offset: .08 },
      { transform: `translateX(${w * .92}px)`, opacity: 1, offset: .92 }, { transform: `translateX(${w}px)`, opacity: 0 }],
      { duration: 1100, iterations: 2, easing: "linear" });
  });
}

// ---- The diagram: each pulse that reaches the stamp shows the next verdict --------------------
function diagramVerdicts() {
  const stamp = document.querySelector(".dg-stamp");
  const text = stamp?.querySelector("text");
  if (!stamp || !text || reduced()) return;
  const verdicts = [["Cleared", "var(--ok)"], ["Held", "var(--warn)"], ["Denied", "var(--bad)"]];
  let i = 0;
  const next = (event) => {
    if (event.target !== stamp) return;
    const [word, tone] = verdicts[i++ % verdicts.length];
    text.textContent = word;
    stamp.style.setProperty("--vt", tone);
    for (const part of stamp.querySelectorAll("rect, text")) {
      part.animate([{ transform: "scale(1.35)", opacity: .15 }, { transform: "scale(1)", opacity: 1 }], { duration: 340, easing: EASE_OUT });
    }
  };
  // stamp-lit restarts with every pulse cycle (styles.css), so each start is a new verdict.
  stamp.addEventListener("animationstart", next);
  stamp.addEventListener("animationiteration", next);
}

// ---- The lab: cards rise, the protected side is read, outcomes are stamped ------------------
function lab() {
  const box = document.getElementById("arena-result");
  if (!box || reduced()) return;
  // `picked`: the visitor chose a scenario, so its outcome stamps make a sound.
  const play = (picked = false) => {
    const cards = [...box.querySelectorAll(".arena-card")];
    if (!cards.length) return;
    riseIn([box.querySelector(".arena-summary")].filter(Boolean), 0, 0, 10);
    cards.forEach((card, c) => {
      riseIn([card], 0, 80 + c * 120, 18);
      riseIn(card.querySelectorAll(".arena-steps li"), 55, 260 + c * 120, 8);
      const outcome = card.querySelector(".arena-card-head .pill");
      if (outcome) stampDown(outcome, 520 + c * 160, "0deg", picked ? .45 : 0);
      if (card.classList.contains("ok")) {
        const line = decorative(el("span", { className: "arena-scan" }));
        card.append(line);
        const h = card.offsetHeight - 2;
        line.animate([{ transform: "translateY(0)", opacity: 0 }, { transform: "translateY(20px)", opacity: 1, offset: .1 },
          { transform: `translateY(${h}px)`, opacity: 1, offset: .9 }, { transform: `translateY(${h}px)`, opacity: 0 }],
          { duration: 1200, delay: 380, easing: "linear", fill: "both" }).finished.then(() => line.remove(), () => line.remove());
      }
    });
  };
  let seen = false;
  new MutationObserver(() => { if (seen && onScreen(box)) play(true); }).observe(box, { childList: true });
  onFirstView(box, () => { seen = true; play(); }, 0.3);
}

// ---- The bench numbers count up the first time they are seen --------------------------------
function bench() {
  const list = document.getElementById("bench-strip");
  if (!list || reduced()) return;
  const run = () => {
    for (const strong of list.querySelectorAll("strong")) {
      const text = strong.textContent;
      const start = performance.now();
      const tick = (now) => {
        const u = Math.min(1, (now - start) / 1200), eased = 1 - Math.pow(1 - u, 3);
        strong.textContent = u < 1 ? text.replace(/\d+(?:\.\d+)?/g, (n) => (parseFloat(n) * eased).toFixed((n.split(".")[1] || "").length)) : text;
        if (u < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }
    riseIn(list.children, 80, 0, 12);
  };
  // The numbers arrive from bench.json, possibly after the strip is already on screen.
  onFirstView(list, () => {
    if (list.querySelector("strong")) return run();
    const wait = new MutationObserver(() => { if (list.querySelector("strong")) { wait.disconnect(); run(); } });
    wait.observe(list, { childList: true });
  }, 0.4);
}

// ---- The three principles ----------------------------------------------------------------------
function principles() {
  const items = [...document.querySelectorAll(".principles li")];
  if (!items.length || reduced()) return;
  for (const item of items) item.style.opacity = "0";
  onFirstView(items[0].parentElement, () => {
    for (const item of items) item.style.opacity = "";
    riseIn(items, 120, 0, 18);
  }, 0.4);
}

// ---- The closing line, and the same line printed as the passport code line -------------------
function closing() {
  const footer = document.querySelector("footer.closing");
  const line = footer?.querySelector(".close-line");
  const close = footer?.querySelector(".close");
  if (!line || !close) return;
  const words = maskWords(line, "cw");
  const fill = (s) => (s + "<".repeat(80)).slice(0, 52);
  const mrz = decorative(el("p", { className: "close-mrz", textContent: `${fill("AC<OAW<AGENT<CUSTOMS")}\n${fill("BORDER<CONTROL<FOR<THE<AGENTIC<WEB")}` }));
  close.append(mrz);
  if (reduced()) return;
  for (const w of words) w.style.transform = "translateY(110%)";
  mrz.style.clipPath = "inset(0 100% 0 0)";
  onFirstView(line, () => riseWords(words, 70), 0.5);
  onFirstView(footer, () => mrz.animate([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 0)" }],
    { duration: 1300, delay: 900, easing: "steps(52, end)", fill: "forwards" }), 0.5);
}

// ---- The desk: a panel that opens settles in, and its stamps land -----------------------------
function deskTabs() {
  if (reduced()) return;
  const panels = ["report-section", "assistant", "compare", "verify-panel", "desk"].map((id) => document.getElementById(id)).filter(Boolean);
  const wasHidden = new Map(panels.map((p) => [p, p.hidden]));
  new MutationObserver((list) => {
    for (const { target: panel } of list) {
      if (!wasHidden.has(panel)) continue;
      const before = wasHidden.get(panel);
      wasHidden.set(panel, panel.hidden);
      if (!before || panel.hidden) continue;
      riseIn([...panel.children].slice(0, 8), 45, 0, 14);
      panel.querySelectorAll(".stamp, .pin-stamp").forEach((s, i) => stampDown(s, 160 + i * 90, restingTurn(s), i < 3 ? .5 : 0));
    }
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["hidden"] });
}

// ---- The officer: new messages rise in (the working status has a scan line in styles.css) -----
function officer() {
  const app = document.getElementById("agent-app");
  if (!app || reduced()) return;
  new MutationObserver((list) => {
    for (const m of list) for (const n of m.addedNodes) if (n instanceof Element && n.matches(".ns-row")) riseIn([n], 0, 0, 12);
  }).observe(app, { childList: true, subtree: true });
}

// ---- Compare: the result is read, changed lines light up, both verdicts are stamped -----------
function compare() {
  const box = document.getElementById("compare-result");
  if (!box || reduced()) return;
  let lastThud = 0;
  new MutationObserver((list) => {
    if (!addedContent(list) || !box.querySelector(".versions")) return;
    // One thud per comparison: the result can be drawn twice in a row.
    const loud = performance.now() - lastThud > 1500;
    if (loud) lastThud = performance.now();
    box.querySelectorAll(".versions .pill").forEach((p, i) => stampDown(p, 120 + i * 260, "0deg", loud && i === 1 ? .55 : 0));
    riseIn(box.querySelectorAll(".changes > li"), 90, 300, 12);
    const lime = cssVar("--c3");
    box.querySelectorAll(".diffline").forEach((d, i) => d.animate(
      [{ boxShadow: `inset 3px 0 0 ${lime}, 0 0 0 1px ${lime}66` }, { boxShadow: "inset 0 0 0 transparent, 0 0 0 0 transparent" }],
      { duration: 1000, delay: 500 + i * 90, easing: EASE_OUT }));
    scanDown(box, { delay: 250, duration: 1200 });
  }).observe(box, { childList: true });
}

// ---- Verify: the file is read, then the result's seal is stamped ------------------------------
function verify() {
  const box = document.getElementById("verify-result");
  const drop = document.getElementById("verify-drop");
  if (!box || reduced()) return;
  new MutationObserver((list) => {
    const card = box.querySelector(".verify-card");
    if (!addedContent(list) || !card) return;
    riseIn([card], 0, 0, 14);
    scanDown(box, { delay: 150, duration: 1000 });
    const seal = card.querySelector(".verify-head .pill");
    if (seal) stampDown(seal, 1050, "0deg", .6);
  }).observe(box, { childList: true });
  if (drop) {
    drop.addEventListener("drop", () => scanDown(drop, { duration: 900 }));
    document.getElementById("verify-file")?.addEventListener("change", () => scanDown(drop, { duration: 900 }));
  }
}

// ---- Approvals: new pins are stamped into the book ------------------------------------------
function approvals() {
  if (reduced()) return;
  const book = document.getElementById("desk");
  if (book) new MutationObserver((list) => {
    const pins = list.flatMap((m) => [...m.addedNodes]).filter((n) => n instanceof Element && n.matches("li.pin"));
    riseIn(pins, 60, 0, 12);
    pins.forEach((pin, i) => { const s = pin.querySelector(".pin-stamp"); if (s) stampDown(s, 120 + i * 60, restingTurn(s)); });
  }).observe(book, { childList: true, subtree: true });
}

// ---- Copies: the confirmation is inked like a small stamp ---------------------------------------
function copies() {
  const update = (toast) => {
    const copied = /copied/i.test(toast.textContent);
    if (copied && !toast.classList.contains("toast-stamp")) {
      toast.classList.add("toast-stamp");
      if (!reduced()) stampDown(toast, 0, "-3deg", .35);
    } else if (!copied) toast.classList.remove("toast-stamp");
  };
  new MutationObserver((list) => {
    for (const m of list) {
      const node = m.target.nodeType === Node.TEXT_NODE ? m.target.parentElement : m.target;
      const toast = node?.closest?.(".toast");
      if (toast) update(toast);
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true });
}

// ---- The findings filter: a pill slides from the old choice to the new one ---------------------
function findingsFilter() {
  if (reduced()) return;
  let from = null;
  // Capture runs before the filter's own click handler, so the old choice is still pressed.
  document.addEventListener("click", (event) => {
    const chip = event.target.closest?.(".findings-chip");
    from = chip ? chip.parentElement.querySelector('.findings-chip[aria-pressed="true"]') : null;
  }, true);
  document.addEventListener("click", (event) => {
    const chip = event.target.closest?.(".findings-chip");
    if (!chip || !from || from === chip) return;
    const group = chip.parentElement;
    if (getComputedStyle(group).position === "static") group.style.position = "relative";
    group.style.isolation = "isolate";
    const g = group.getBoundingClientRect(), a = from.getBoundingClientRect(), b = chip.getBoundingClientRect();
    const ghost = decorative(el("span", { className: "chip-ghost" }));
    Object.assign(ghost.style, { left: `${a.left - g.left}px`, top: `${a.top - g.top}px`, width: `${a.width}px`, height: `${a.height}px` });
    group.prepend(ghost);
    ghost.animate([{ transform: "translate(0, 0)", width: `${a.width}px`, opacity: 1 },
      { transform: `translate(${b.left - a.left}px, ${b.top - a.top}px)`, width: `${b.width}px`, opacity: 0 }],
      { duration: 340, easing: EASE_OUT, fill: "forwards" }).finished.then(() => ghost.remove(), () => ghost.remove());
    const scope = group.closest("section") || group.parentElement?.parentElement;
    if (scope) riseIn([...scope.querySelectorAll(".finding")].filter((f) => !f.hidden).slice(0, 8), 50, 60, 10);
  });
}

hiddenSentence();
reports();
logo();
headings();
installCode();
addressScan();
diagramVerdicts();
lab();
bench();
principles();
closing();
deskTabs();
officer();
compare();
verify();
approvals();
copies();
findingsFilter();
