// A shared warning. The link carries only an address (and, optionally, the
// hash of the block that started it). Everything this page says comes from
// the firewall contract, asked live, so a forwarded warning can't be faked,
// and a stale one corrects itself.
import "./guard.js";
import { describe } from "./errors.js";
import { CONTRACTS, PAYEES, PHARMACIES, RETIRED, WALLETS, acctUrl, readOnly, txUrl, usd } from "./chain.js";
import { blockedBy, writersOf } from "./agent.js";
import { createNet } from "./net.js";
import { timeOfDay } from "./format.js";
import { StrKey } from "@stellar/stellar-sdk";

const $ = (id) => document.getElementById(id);
const NAMES = { ...RETIRED, ...Object.fromEntries(PHARMACIES.map((p) => [p.address, p.label])), [PAYEES.scam.address]: PAYEES.scam.label };
const LEVELS = ["Clear", "Caution", "Danger"];
// The amount the question is asked for: a typical scam ask. Flags decide
// "danger" whatever the amount.
const ASK = 100;

const params = new URLSearchParams(location.search);
const addr = (params.get("a") || params.get("addr") || "").trim();
const tx = params.get("tx") || "";
// A real address, checksum included: a mistyped one gets "broken link", not a network error.
const valid = StrKey.isValidEd25519PublicKey(addr) || StrKey.isValidContract(addr);

$("fw").href = acctUrl(CONTRACTS.firewall);
$("fw").textContent = CONTRACTS.firewall.slice(0, 4) + "…" + CONTRACTS.firewall.slice(-4);
if (valid) $("wcheck").href = `./partner.html?addr=${encodeURIComponent(addr)}`;
if (/^[0-9a-f]{64}$/.test(tx)) {
  const p = $("wtx");
  p.hidden = false;
  const a = document.createElement("a");
  a.href = txUrl(tx); a.target = "_blank"; a.rel = "noopener"; a.textContent = "the block transaction the sender attached ↗";
  p.append("On the explorer: ", a, ". Anyone can attach any hash; the live answer above is what counts.");
}

// The full address in groups of four, so it can be compared by eye.
const grouped = (a) => a.match(/.{1,4}/g).join(" ");

function show(level, head, facts) {
  const card = $("wcard"), v = $("wverdict");
  card.className = `wcard l${level}`;
  v.className = level < 0 ? "pv none" : `pv lv${level}`;
  v.removeAttribute("aria-hidden"); $("wfacts").classList.remove("wait");
  v.textContent = level < 0 ? "No answer" : LEVELS[level];
  $("whead").textContent = head;
  $("wfacts").replaceChildren(...facts.map((t) => Object.assign(document.createElement("li"), { textContent: t })));
  $("wdo").hidden = level < 2; // the scam advice is for a real warning, not a merely new account
}

let asking = false, shown = "", lastAt = "";
async function ask() {
  if (asking) return;
  asking = true;
  $("wretry").setAttribute("aria-disabled", "true");
  if (!shown) $("wlive").textContent = "Asking the network…";
  try {
    // The verdict, and whose blocks are behind it (the record lists the
    // wallet each block came from). The names are extra: no answer, no names.
    const [v, rec] = await Promise.all([
      readOnly(CONTRACTS.firewall, "check", { recipient: addr, amount: usd(ASK), typical: 0n, balance: 0n }),
      readOnly(CONTRACTS.firewall, "recipient", { recipient: addr }).catch(() => null),
    ]);
    const L = Math.min(2, Math.max(0, Number(v.level) | 0)), flags = Number(v.flags) || 0;
    const facts = [];
    if (flags > 0) facts.push(`${blockedBy(flags, writersOf(rec?.blocks, WALLETS, Date.now() / 1000))}.`);
    if (v.new_to_network) facts.push("New to the network: not yet paid by 3 established families.");
    if (v.verified) facts.push("Verified by a registered attester (so the most it can get is caution).");
    if (L === 0) facts.push("The link you opened may have called it dangerous; the network doesn't, right now. No warning is not the same as safe: check the address is the one you meant to pay.");
    if (document.activeElement === $("wretry")) $("whead").focus({ preventScroll: true });
    $("wretry").hidden = true;
    // Asked again every 30 s: redraw (and read out) only a changed answer.
    const key = JSON.stringify([L, facts]);
    if (key !== shown) show(L, L === 2 ? "Don't pay this account" : L === 1 ? "Be careful paying this account" : "No warnings on the network right now", facts);
    lastAt = timeOfDay(new Date(), { suffix: true });
    $("wlive").textContent = `Live · ${lastAt}`;
    const changed = key !== shown; shown = key;
    if (changed && L > 0) net.warn($("wcard"), { stay: L === 2 });
  } catch (e) {
    console.warn("warning check failed", e);
    // A dropped connection must not wipe a warning off the screen.
    if (shown) { $("wlive").textContent = `Last answer ${lastAt}`; return; }
    show(-1, "The network didn't answer just now", [describe(e), "This page never guesses: it shows a warning only when the firewall gives one."]);
    $("wlive").textContent = "No answer";
    $("wretry").hidden = false;
  } finally { asking = false; $("wretry").removeAttribute("aria-disabled"); }
}

const net = createNet($("net"), () => [...document.querySelectorAll(".wtop .brand,.wcard,.note")], { fill: true });
$("wretry").addEventListener("click", ask);
if (!addr) {
  // Typed from the picture, which shows the page's address but not the account's.
  show(-1, "Which account do you want to check?", ["Open the full warning link to see the account it is about, or check any Stellar address below."]);
  $("wverdict").textContent = "No account";
  $("wlive").textContent = "Ready to check";
} else if (!valid) {
  show(-1, "This warning link is broken", ["It doesn't hold a valid Stellar address (G… or C…, 56 characters, typed exactly). Ask whoever sent it to share it again."]);
  $("wverdict").textContent = "Broken";
  $("wlive").textContent = "Nothing to check";
} else {
  $("wname").textContent = NAMES[addr] ? `Known in this demo as “${NAMES[addr]}”` : "An account with no name in this demo";
  $("waddr").textContent = grouped(addr);
  ask();
  setInterval(() => { if (!document.hidden) ask(); }, 30000);
  // Reopened hours later (a phone unlocked, the back button): ask at once, so "Live" is true.
  document.addEventListener("visibilitychange", () => { if (!document.hidden) ask(); });
  addEventListener("pageshow", (e) => { if (e.persisted) ask(); });
}
