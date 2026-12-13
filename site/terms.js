// terms.js: a plain explanation for the first use of each technical term in the page's text.
// The term gets a faint lime line. Hovering, tapping or focusing it sweeps the line bright and
// shows one sentence in a bubble, kept inside the screen.

const TERMS = [
  ["agent network", "A website's AI assistant together with the partner assistants it is allowed to call."],
  ["AI key", "The secret code for your AI account (an API key). Whoever holds it can run AI on your bill."],
  ["Open Agentic Web", "Cognizant's open standard that lets one website's AI assistant call assistants on other websites."],
  ["runtime", "The code from Cognizant's kit that runs the assistant on the page. Agent Customs works alongside it without changing it."],
  ["agentify-website", "Cognizant's kit for adding an AI assistant to a website."],
  ["fingerprint", "A code computed from the file's exact contents. If the file changes, the code no longer matches and the browser refuses to run it."],
  ["MCP", "Model Context Protocol: a common way to give an AI assistant tools it can use."],
  ["A2A", "Agent2Agent: a protocol that lets AI agents from different companies talk to each other."],
];
// Running text only: never headings, buttons, links or code.
const TEXT = ".hero .lead, .hero-facts li, .section-sub, .install-steps p, .principles li, .close-fact, .bench-more";

function explain() {
  const left = new Map(TERMS);
  let n = 0;
  for (const block of document.querySelectorAll(TEXT)) {
    for (const [term, meaning] of [...left]) {
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
        acceptNode: (t) => (t.parentElement.closest("code, pre, button, a, .gloss") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
      });
      for (let text = walker.nextNode(); text; text = walker.nextNode()) {
        const at = text.data.indexOf(term);
        if (at < 0) continue;
        // In a flex or grid row every piece of text would become its own item with a gap: keep the sentence together.
        if (/flex|grid/.test(getComputedStyle(text.parentElement).display)) {
          const line = document.createElement("span");
          text.before(line);
          line.append(text);
        }
        const word = text.splitText(at);
        word.splitText(term.length);
        const gloss = document.createElement("span");
        gloss.className = "gloss";
        gloss.tabIndex = 0;
        const tip = document.createElement("span");
        tip.className = "gloss-tip";
        tip.id = `term-${++n}`;
        tip.setAttribute("role", "tooltip");
        tip.textContent = meaning;
        gloss.setAttribute("aria-describedby", tip.id);
        word.replaceWith(gloss);
        gloss.append(word, tip);
        gloss.addEventListener("mouseenter", () => keepOnScreen(tip));
        gloss.addEventListener("focus", () => keepOnScreen(tip));
        left.delete(term);
        break;
      }
    }
  }
}

// Shift the bubble sideways if it would cross the edge of the screen.
function keepOnScreen(tip) {
  tip.style.setProperty("--shift", "0px");
  const r = tip.getBoundingClientRect();
  const shift = r.left < 10 ? 10 - r.left : r.right > innerWidth - 10 ? innerWidth - 10 - r.right : 0;
  tip.style.setProperty("--shift", `${Math.round(shift)}px`);
}

explain();
