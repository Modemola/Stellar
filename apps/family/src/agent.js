// What an AI agent should do with a firewall verdict before it pays.
// Shared by the "another wallet" page and `scripts/check-recipient.mjs`, so
// the demo and the command an agent runs follow the same rule. No imports:
// it runs in the browser and in Node as it is.
//
//   clear   → pay
//   caution → ask its human first
//   danger  → refuse
//
// An agent can be talked into a payment by a web page, an email or another
// agent. A family has a guardian for that moment; an agent has this rule.

export const DECISION = Object.freeze({ PAY: "pay", ASK: "ask_human", REFUSE: "refuse" });
/** Process exit codes for the command-line check (0 means "go ahead"). */
export const EXIT = Object.freeze({ pay: 0, error: 1, ask_human: 2, refuse: 3 });
const LEVELS = ["clear", "caution", "danger"];

/** Turn a firewall `check` result into the agent's decision, with reasons a
 * person (or a log) can read. Unknown or malformed input fails closed: ask. */
export function agentDecision(v, wallets = []) {
  const raw = Number(v?.level);
  const known = Number.isInteger(raw) && raw >= 0 && raw <= 2;
  const level = known ? raw : 1;
  const flags = Number(v?.flags) || 0;
  const reasons = [];
  if (!known) reasons.push("The firewall's answer wasn't readable, so the agent asks rather than guesses");
  if (flags > 0) reasons.push(blockedBy(flags, wallets));
  if (v?.new_to_network) reasons.push("New to the network: not yet paid by 3 established families");
  if (v?.unusual) reasons.push("Unusual amount");
  if (v?.verified) reasons.push("Verified by a registered attester");
  if (known && !reasons.length) reasons.push("Paid by established families, and no one has blocked it");
  const decision = level === 2 ? DECISION.REFUSE : level === 1 ? DECISION.ASK : DECISION.PAY;
  return { decision, level: LEVELS[level], flags, new_to_network: !!v?.new_to_network, ...(wallets.length ? { wallets } : {}), reasons, exit: EXIT[decision] };
}

/** "Blocked by 3 families in the last 30 days, through Pause and Pocket." */
export function blockedBy(flags, wallets = [], cap = 32) {
  const who = flags >= cap ? `${cap}+ families` : flags === 1 ? "1 family" : `${flags} families`;
  const via = wallets.length ? `, through ${wallets.length === 1 ? wallets[0] : `${wallets.slice(0, -1).join(", ")} and ${wallets.at(-1)}`}` : "";
  return `Blocked by ${who} in the last 30 days${via}`;
}

/** The wallets whose blocks are on a recipient's record (firewall
 * `recipient().blocks`), by name, inside the signal window. A writer the
 * caller doesn't know is "another registered wallet". */
export function writersOf(blocks, names, nowSecs, windowSecs = 30 * 24 * 3600) {
  const out = new Set();
  for (const b of blocks ?? []) {
    if (nowSecs - Number(b.at) >= windowSecs) continue;
    out.add(names[String(b.vault)] ?? "another registered wallet");
  }
  return [...out].sort((a, b) => (a === "Pause" ? -1 : b === "Pause" ? 1 : a.localeCompare(b)));
}
