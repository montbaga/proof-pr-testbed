// effects.js: the page's motion layers, no dependencies.
//  - Palette: three colours (60-30-10), forest by default; chosen in the footer or with ?palette=, remembered.
//  - Liquid glass: real refraction where SVG backdrop filters work (Chromium).
//  - The replay (hero-demo.js): load once, and again on a click.
//  - The diagram: one pulse loop that runs on screen, restarts on hover, and pauses.
// The scan light, stamps and printing elsewhere on the page are in motion.js.

import { mountHeroDemo } from "./hero-demo.js";

const root = document.documentElement;
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const phone = () => matchMedia("(max-width: 640px)").matches;
if (navigator.userAgentData?.brands?.some((b) => /Chromium/i.test(b.brand))) root.classList.add("liquid-ok");

// ---- Palette -----------------------------------------------------------------------
const PALETTES = { forest: "#0c1d18", terracotta: "#0f1012", navy: "#0a1430", espresso: "#1b1310" };
function setPalette(name, remember) {
  if (!Object.hasOwn(PALETTES, name)) name = "forest";
  if (name === "forest") delete root.dataset.palette;
  else root.dataset.palette = name;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", PALETTES[name]);
  for (const b of document.querySelectorAll(".palette-picker button")) b.setAttribute("aria-pressed", String(b.dataset.palette === name));
  if (remember) { try { localStorage.setItem("agent-customs-palette", name); } catch { /* storage blocked */ } }
  document.dispatchEvent(new CustomEvent("palettechange", { detail: { name } }));
}
let initial = new URLSearchParams(location.search).get("palette");
if (!initial) { try { initial = localStorage.getItem("agent-customs-palette"); } catch { initial = null; } }
setPalette(initial || "forest", false);
document.querySelector(".palette-picker")?.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-palette]");
  if (!button) return;
  const change = () => setPalette(button.dataset.palette, true);
  // A new palette is scanned in from the top (palette-scan in styles.css).
  if (button.getAttribute("aria-pressed") !== "true" && document.startViewTransition && !reduced()) document.startViewTransition(change);
  else change();
});

// ---- Replay: load once, while the hero enters ---------------------------------------------
const demoRoot = document.getElementById("hero-demo");
if (demoRoot) {
  const demo = mountHeroDemo(demoRoot);
  setTimeout(() => demo.play("shady"), reduced() ? 0 : 300);
}

// ---- Diagram loop ----------------------------------------------------------------------
const diagram = document.querySelector("[data-diagram]");
if (diagram) {
  const disc = diagram.querySelector(".dg-pause");
  let paused = false;
  const restart = () => {
    diagram.classList.remove("run");
    void diagram.offsetWidth;          // let the animations start again from their first beat
    diagram.classList.add("run");
  };
  const sync = () => {
    const live = !reduced() && !phone();
    diagram.classList.toggle("run", live);
    if (disc) {
      disc.hidden = !live;
      disc.setAttribute("aria-pressed", String(paused));
      disc.querySelector("use")?.setAttribute("href", paused ? "#i-play" : "#i-pause");
      const label = disc.querySelector(".visually-hidden");
      if (label) label.textContent = paused ? "Play the diagram" : "Pause the diagram";
    }
    diagram.classList.toggle("paused", paused);
  };
  sync();
  new IntersectionObserver(([entry]) => diagram.classList.toggle("offscreen", !entry.isIntersecting)).observe(diagram);
  diagram.addEventListener("pointerenter", (event) => { if (event.pointerType !== "touch" && !paused && diagram.classList.contains("run")) restart(); });
  diagram.addEventListener("focusin", () => { if (!paused && diagram.classList.contains("run")) restart(); });
  disc?.addEventListener("click", () => { paused = !paused; sync(); });
  matchMedia("(max-width: 640px)").addEventListener?.("change", sync);
  matchMedia("(prefers-reduced-motion: reduce)").addEventListener?.("change", sync);
}

// ---- Nav route -----------------------------------------------------------------------------
const nav = document.querySelector(".nav");
const navLinks = [...document.querySelectorAll(".nav-links a")];
const navSections = navLinks.map((link) => link.hash && document.getElementById(link.hash.slice(1)));
if (nav && navLinks.length && navSections.every(Boolean)) {
  const span = (className) => Object.assign(document.createElement("span"), { className });
  const route = span("nav-route");
  const fill = span("nav-route-fill");
  const dots = navSections.map(() => span("nav-route-dot"));
  route.setAttribute("aria-hidden", "true");
  route.append(fill, ...dots);
  nav.append(route);

  let queued = false;
  const update = () => {
    queued = false;
    const box = route.getBoundingClientRect();
    if (!box.width) return;
    const y = scrollY;
    const max = Math.max(1, root.scrollHeight - innerHeight);
    const line = innerHeight * 0.35;
    const underLinks = navLinks.every((link) => link.offsetWidth > 0);
    const stops = [{ at: 0, x: 0 }];
    let current = -1;
    navSections.forEach((section, i) => {
      const top = section.getBoundingClientRect().top + y;
      const at = Math.min(max, Math.max(0, top - line));
      const link = navLinks[i].getBoundingClientRect();
      const x = underLinks ? (link.left + link.width / 2 - box.left) / box.width : at / max;
      stops.push({ at, x });
      dots[i].style.left = `${x * 100}%`;
      if (y + line >= top && y + line < top + section.offsetHeight) current = i;
    });
    stops.push({ at: max, x: 1 });
    let progress = 1;
    for (let k = 1; k < stops.length; k += 1) {
      const from = stops[k - 1];
      const to = stops[k];
      if (y > to.at) continue;
      progress = to.at > from.at ? from.x + ((to.x - from.x) * (y - from.at)) / (to.at - from.at) : to.x;
      break;
    }
    fill.style.width = `${Math.min(1, Math.max(0, progress)) * 100}%`;
    dots.forEach((dot, i) => dot.classList.toggle("passed", y >= stops[i + 1].at - 1));
    navLinks.forEach((link, i) => {
      if (i === current) link.setAttribute("aria-current", "true");
      else link.removeAttribute("aria-current");
    });
  };
  const queue = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(update);
  };
  addEventListener("scroll", queue, { passive: true });
  addEventListener("resize", queue);
  new ResizeObserver(queue).observe(document.body);
  document.fonts?.ready.then(queue);
  update();
}
