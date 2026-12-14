// sound.js: the thud of a stamp landing, made in the browser (no sound files).
// Browsers allow sound only after the visitor clicks or presses a key, so a stamp that lands
// on its own while the page loads stays silent, and only stamps the visitor causes make a sound.
// The speaker button at the bottom left turns it off and on; the choice is remembered.
// Under reduced motion the stamps do not move, so they make no sound and the button is left out.

const KEY = "agent-customs-sound";
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
let on = true;
try { on = localStorage.getItem(KEY) !== "off"; } catch { /* storage blocked */ }
let ctx = null, out = null, noise = null;

function wake() {
  if (!on) return;
  if (!ctx) {
    ctx = new AudioContext();
    out = ctx.createGain();
    out.gain.value = 0.7;
    out.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
    noise = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.09), ctx.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") ctx.resume();
}
addEventListener("pointerdown", wake, { capture: true });
addEventListener("keydown", wake, { capture: true });

/**
 * Play the thud of a stamp landing.
 *
 * :param loudness: 1 for a verdict stamp, about .4 for a small one (a label or a copy note).
 */
export function stampSound(loudness = 1) {
  if (!on || !ctx || ctx.state !== "running") return;
  const big = loudness >= .8;
  const t = ctx.currentTime;
  // The body: a low thump whose pitch falls as the rubber flattens.
  const body = ctx.createOscillator();
  body.frequency.setValueAtTime(big ? 150 : 220, t);
  body.frequency.exponentialRampToValueAtTime(big ? 48 : 90, t + 0.12);
  const bodyLevel = ctx.createGain();
  bodyLevel.gain.setValueAtTime(0.0001, t);
  bodyLevel.gain.exponentialRampToValueAtTime(0.6 * loudness, t + 0.004);
  bodyLevel.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
  body.connect(bodyLevel).connect(out);
  body.start(t);
  body.stop(t + 0.22);
  // The slap: a short burst of filtered noise, rubber meeting paper.
  const slap = ctx.createBufferSource();
  slap.buffer = noise;
  const band = ctx.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = big ? 1300 : 2400;
  band.Q.value = 0.9;
  const slapLevel = ctx.createGain();
  slapLevel.gain.setValueAtTime(0.4 * loudness, t);
  slapLevel.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);
  slap.connect(band).connect(slapLevel).connect(out);
  slap.start(t);
}

// ---- The speaker button: the same disc as the page's pause button ----------------------------
function speakerButton() {
  const NS = "http://www.w3.org/2000/svg";
  const path = (d) => { const p = document.createElementNS(NS, "path"); p.setAttribute("d", d); return p; };
  const icon = document.createElementNS(NS, "svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  const waves = [path("M15.5 9.5a3.5 3.5 0 0 1 0 5"), path("M18 7a7 7 0 0 1 0 10")];
  const cross = [path("M16 10l4 4"), path("M20 10l-4 4")];
  icon.append(path("M4 9.5h3.5L12 6v12l-4.5-3.5H4z"), ...waves, ...cross);
  const button = document.createElement("button");
  button.type = "button";
  button.className = "sound-toggle";
  button.append(icon);
  const show = () => {
    for (const w of waves) w.style.display = on ? "" : "none";
    for (const c of cross) c.style.display = on ? "none" : "";
    button.setAttribute("aria-pressed", String(on));
    button.setAttribute("aria-label", "Stamp sounds");
    button.title = on ? "Stamp sounds: on" : "Stamp sounds: off";
  };
  button.addEventListener("click", () => {
    on = !on;
    try { localStorage.setItem(KEY, on ? "on" : "off"); } catch { /* storage blocked */ }
    show();
    if (on) { wake(); setTimeout(() => stampSound(1), 60); }       // one thud, so turning it on is heard
  });
  show();
  document.body.append(button);
}
if (!reduced()) speakerButton();
