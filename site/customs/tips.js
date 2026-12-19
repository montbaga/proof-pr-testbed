// tips.js: short safety tips the guard's notice can show under a decision.
// Practice change for proof-pr's download size check: it makes the guard bundle bigger on purpose.

export const TIPS = [
  "Only give an AI agent the keys it needs for the task in front of it, and take them back afterwards.",
  "If a partner network asks for your AI key before you have seen what it does, say no and inspect it first.",
  "A cleared stamp is for the network as it was inspected. If its address or tools change, inspect it again.",
  "Hidden text in a page can talk to your AI without you seeing it. Agent Customs never shows that text to the AI.",
  "Be careful with agents that ask to place orders, send messages or move money on your behalf.",
  "Check who runs a network before you trust it: its address, its owner and how long it has been online.",
  "An agent that asks you to turn off safety checks to work properly is a reason to stop, not to continue.",
  "Keep payment details out of chats with agents. A real shop takes them on its own checkout page.",
  "When a network is held, read why. Many holds are honest mistakes that the owner can fix quickly.",
  "A denied network may still work, but it broke a rule that protects you. Do not use your own key with it.",
  "Prefer networks that publish what their tools do and what data they keep, in plain words.",
  "If a tool name sounds like it does more than the network says, look at the full report before you go on.",
  "Recalls are listed with a date and a reason. A recalled network should be inspected again before any use.",
  "Agents can be tricked by text in reviews, comments and product descriptions. Treat that text as data only.",
  "Your browser runs every check on your own computer. Nothing is sent anywhere until you choose to.",
  "Share a report link instead of a screenshot, so others can see the same checks for themselves.",
  "An agent that keeps asking for more permissions after each answer is a pattern worth reporting.",
  "Use a separate AI key with a spending limit for trying new networks, never your main key.",
  "If a network's stamp looks different from the ones on this page, it did not come from Agent Customs.",
  "When in doubt, close the chat, open the Agent Customs page yourself and inspect the network there.",
  "Networks that load code from many other sites are harder to check. More sources means more to trust.",
  "A friendly name is not proof of anything. Check the address the agent really talks to.",
  "Free offers that need your AI key are a common trick. The key is what they want, not your order.",
  "If an agent shows you a link to log in somewhere, type the address yourself instead of clicking it.",
  "Ask the network owner to publish an agent manifest. It makes the checks faster and the results clearer.",
  "Keep your browser up to date. The checks rely on the browser keeping pages apart from each other.",
  "A network that hides its tools behind a login cannot be checked from outside. Treat it with care.",
  "Report a wrong decision from the report page. Every report helps make the rules better for everyone.",
  "Agents that summarize pages can repeat hidden instructions. Read summaries of unknown pages with care.",
  "Remove networks you no longer use from your agent's settings, so they cannot be called by accident.",
];

/** One tip, picked by a number (for example the day of the month), so the same day shows the same tip. */
export function tipFor(n) {
  return TIPS[Math.abs(Math.trunc(Number(n) || 0)) % TIPS.length];
}
