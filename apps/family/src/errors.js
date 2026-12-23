// Turn anything a Stellar call can throw into one sentence a visitor
// understands. Pure (no DOM), so it is unit-tested in errors.test.js.
import { ContractError, TooLate, TxFailed } from "./chain.js";
import { WalletError } from "./wallet.js";

const REFUSED = {
  InsufficientFunds: "Ada's vault doesn't have enough for that right now.",
  TooManyHolds: "Ada already has 20 payments paused. Undo one or wait for it to finish first.",
  NoHold: "That payment was already settled.",
  NotYet: "That pause hasn't ended yet.",
  BadAmount: "That amount can't be sent.",
  NoAccount: "Ada's vault isn't set up yet. Start over to make a new one.",
  NotGuardian: "Only Ada's guardian can do that.",
  AmountTooSmall: "That payment is too small to count as a report.",
  StakeLocked: "Tolu's block warned the network, so $100 stays in Ada's vault for 30 days to back that warning. Try a smaller amount.",
  GuardianTooNew: "Tolu became Ada's guardian moments ago. A new guardian can block straight away but can't let payments through early yet, so a scammer who talks someone into making them guardian gains nothing.",
  TooSoon: "The test faucet gives each account money once an hour, and this one already had its turn. Start over with new accounts, or try again later.",
  CapReached: "This demo has given out all of today's test dollars. They come back within 24 hours. Until then the “another wallet” page still works: it checks any account and needs no money.",
};
export const OFFLINE = "Can't reach Stellar testnet right now. Check your connection and try again.";

export function describe(e) {
  // A payment that can still be carried out (see Chain.submit): it either got
  // lost on the way, or was refused while Ada's approval stays good.
  if (e?.mayLand) return `${/hasn't confirmed/.test(e.message) ? "Testnet hasn't confirmed this yet. It may still go through" : "Testnet didn't accept this, so nothing was sent. What Ada approved stays good for a few minutes"}, so wait 5 minutes and check the balance before you make this payment again.`;
  if (e instanceof ContractError) return REFUSED[e.kind] || `The contract refused this (${e.kind || e.message}).`;
  if (e instanceof WalletError) return e.message; // already written for the visitor
  if (e instanceof TooLate) return "Testnet got this too late, so nothing was sent: it took more than 5 minutes to approve, or this device's clock is wrong. Please try again.";
  // The ledger rejected it: nothing moved. Usually testnet was busy (another
  // payment landed in the same ledger first).
  if (e instanceof TxFailed) return "Testnet was busy and didn't accept this, so nothing was sent. Please try again.";
  let m = typeof e === "string" ? e : e?.message;
  if (typeof m !== "string" || !m.trim()) {
    // A plain object or an empty error: never show "[object Object]".
    try { m = e && typeof e === "object" ? JSON.stringify(e) : String(e ?? ""); } catch { m = ""; }
    if (!m || m === "{}" || m === "null") return "Something went wrong on testnet. Please try again.";
  }
  if (/not enough test XLM/.test(m)) return "The account that signs doesn't have enough test XLM for the network fee. Get some free from Stellar's Friendbot, then try again. Nothing was sent.";
  // A passkey prompt that was closed or ran out of time (WebAuthn says
  // "NotAllowedError ... timed out or was not allowed"): not a network fault.
  if (/NotAllowedError|not allowed|passkey request was cancelled/i.test(m)) return "The passkey request was cancelled or timed out. Nothing was sent.";
  // One of the app's own files (passkeys and the wallet extension load theirs
  // when first used) didn't arrive: nothing to do with testnet.
  if (/dynamically imported module|importing a module script failed/i.test(m)) return "Part of this page didn't load. Reload the page and try again: what's already set up is kept.";
  // Testnet is reset a few times a year; until Pause is deployed again its
  // contracts aren't there.
  if (/account not found|contract data not found|could not obtain contract (instance|wasm)/i.test(m)) return "This demo's accounts or contracts aren't on Stellar testnet right now. Stellar wipes testnet a few times a year, so please try again later.";
  if (/too many requests|queue full|retry later|\b429\b/i.test(m)) return "Testnet is very busy right now. Wait a minute and try again.";
  // A server error, or an answer that isn't testnet's at all (a hotel Wi-Fi
  // login page, say). The technical text goes to the console, not the visitor.
  if (e instanceof TypeError && !/fetch|network|load failed/i.test(m) || e instanceof SyntaxError || /status code 5\d\d|Bad Gateway|Service Unavailable/i.test(m)) return "Stellar testnet isn't answering properly right now. Check your connection, or try again in a minute.";
  if (/Failed to fetch|Load failed|NetworkError|network|ERR_INTERNET|ECONNRESET|timed? ?out/i.test(m)) return OFFLINE;
  // The app's own sentences (a slow ledger isn't a failure: the payment may
  // still land). A server's words come as a plain object or behind a prefix,
  // so they can't pass for ours: they get the last line below.
  if (e instanceof Error && /^(Stellar's Friendbot|Testnet hasn't confirmed|Testnet asked for an unusually high fee)\b/.test(m)) return m;
  return "Something went wrong on testnet: " + m.slice(0, 160);
}
