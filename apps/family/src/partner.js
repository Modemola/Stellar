// "Another wallet": checks recipients against the shared firewall contract.
import "./guard.js";
import { describe } from "./errors.js";
import { LINK_ASK, TESTNET_ONLY, badInput, isSecret } from "./address.js";
import { Keypair } from "@stellar/stellar-sdk";
import { CONTRACTS, PAYEES, PHARMACIES, RETIRED, WALLETS, acctUrl, families, pickPharmacy, readOnly, testnetBusy, usd } from "./chain.js";
import { createNet } from "./net.js";
import { agentDecision, blockedBy, writersOf } from "./agent.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const short = (a) => a.slice(0, 4) + "…" + a.slice(-4);
const NAMES = { ...RETIRED, ...Object.fromEntries(PHARMACIES.map((p) => [p.address, p.label])), [PAYEES.scam.address]: PAYEES.scam.label };

$("code").textContent = `import { contract, Networks } from "@stellar/stellar-sdk";

const firewall = await contract.Client.from({
  contractId: "${CONTRACTS.firewall}",
  networkPassphrase: Networks.TESTNET,
  rpcUrl: "https://soroban-testnet.stellar.org",
});
// amount: dollars x 10,000,000 (the token has 7 decimals)
const { result: v } = await firewall.check({ recipient, amount, typical: 0n, balance: 0n });
if (v.level > 0) pauseAndWarn(v); // 1 = caution, 2 = danger; v.flags = families who blocked`;
$("fw").href = acctUrl(CONTRACTS.firewall);
$("fw").textContent = short(CONTRACTS.firewall);
if (CONTRACTS.pocket) $("pocket").href = acctUrl(CONTRACTS.pocket);
else $("pocket").closest("p").hidden = true;

const params = new URLSearchParams(location.search);
// An address that arrived in a link is the sender's claim, not ours: never let
// this page read as a trust badge for it. So ask about a real amount (under $50
// a brand-new account isn't questioned), and put nothing but an address on the
// page: not the sender's words, nor a secret key.
const linked = (params.get("addr") || "").trim(), badLink = linked && badInput(linked, 1);
$("addr").value = badLink ? "" : linked || PAYEES.scam.address;
if (linked && !NAMES[linked]) $("amt").value = LINK_ASK;

const ICON = [
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1.6"/><rect x="14" y="5" width="4" height="14" rx="1.6"/></svg>',
  '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Z"/></svg>',
];
const HEAD = ["Clear: no warnings", "Caution: pause and warn", "Danger: pause and alert a guardian"];
const lvl = (n) => Math.min(2, Math.max(0, Number(n) | 0));

// Someone asked for an address may paste their secret key. Never keep it on
// screen, never send it anywhere, and tell them.
$("addr").addEventListener("input", () => {
  edited();
  if (!isSecret($("addr").value.trim())) return;
  $("addr").value = "";
  note("That was a secret key, not an address, so it was cleared from the page. It wasn't sent anywhere. Never paste it into a website; if it guards real money, move the money to a new account.");
});
function note(text) { const out = $("verdict"); out.className = "verdict on l1"; out.replaceChildren(Object.assign(document.createElement("div"), { className: "vmsg", textContent: text })); }

let checkSeq = 0; // only the latest question may answer
const ASK = "Check with the firewall";
// The answer on screen is about what was typed before: take it down, and
// ignore one that is still on its way.
function edited() {
  checkSeq++;
  $("verdict").className = "verdict"; $("verdict").replaceChildren();
  $("check").removeAttribute("aria-disabled"); $("check").textContent = ASK;
}
$("amt").addEventListener("input", edited);
async function check() {
  const out = $("verdict"), b = $("check");
  const my = ++checkSeq;
  const recipient = $("addr").value.trim(), amount = +$("amt").value || 0;
  const bad = badInput(recipient, amount);
  if (bad) { note(bad); b.removeAttribute("aria-disabled"); b.textContent = ASK; return; }
  b.setAttribute("aria-disabled", "true"); // not disabled: that would drop keyboard focus
  b.textContent = "Asking the firewall…";
  out.classList.add("asking");
  try {
    const [v, rec] = await Promise.all([
      readOnly(CONTRACTS.firewall, "check", { recipient, amount: usd(amount), typical: 0n, balance: 0n }),
      readOnly(CONTRACTS.firewall, "recipient", { recipient }).catch(() => null),
    ]);
    if (my !== checkSeq) return;
    const r = [];
    if (v.flags > 0) r.push(blockedBy(Number(v.flags), writersOf(rec?.blocks, WALLETS, Date.now() / 1000)));
    if (v.new_to_network) r.push(v.level ? "New to the network: not yet paid by 3 established families" : "New to the network: not yet paid by 3 established families. No warnings is not the same as safe; a payment of $50 or more to it gets a short pause");
    if (v.verified) r.push("Verified by a registered attester (capped at caution)");
    if (!r.length) r.push("Paid by established families, and no one has blocked it");
    if (recipient === linked && !NAMES[recipient]) r.push("This address came from a link. Check it matches the one you meant to pay");
    if (!NAMES[recipient]) r.push(TESTNET_ONLY);
    const L = lvl(v.level);
    out.className = `verdict on l${L}`;
    out.innerHTML = `<div class="vtop"><span class="vic">${ICON[L]}</span><div><b class="big">${HEAD[L]}</b>${NAMES[recipient] ? `<span class="vname">Known in the demo as <b>${esc(NAMES[recipient])}</b></span>` : `<span class="vname">${esc(short(recipient))}</span>`}</div></div>
      <div class="meter" aria-hidden="true"><i></i><i></i><i></i><span style="--x:${L}"></span></div>
      <ul>${r.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
    net.ping(b, L);
  } catch (e) {
    if (my !== checkSeq) return;
    console.warn("check failed", e); note(`${describe(e)} No answer isn't a green light: don't pay on it.`);
  } finally { if (my === checkSeq) { b.removeAttribute("aria-disabled"); b.textContent = ASK; out.classList.remove("asking"); } }
}

let radarHTML = "";
async function radar() {
  try {
    const rows = (await readOnly(CONTRACTS.firewall, "radar", {})).sort((x, y) => y.flags - x.flags);
    const max = Math.max(1, ...rows.map((r) => Number(r.flags) || 0));
    const html = rows.length ? rows.map((r) => `<div class="rrow" role="button" tabindex="0" data-a="${esc(r.recipient)}"><b>${esc(NAMES[r.recipient] || short(r.recipient))}</b><span>${esc(families(Number(r.flags) || 0))}</span>${NAMES[r.recipient] ? `<small>${esc(short(r.recipient))}</small>` : "<small>Unnamed account</small>"}<div class="rbar"><i style="width:100%;transform:scaleX(${(Number(r.flags) || 0) / max})"></i></div></div>`).join("")
        + (rows.some((r) => !NAMES[r.recipient]) ? `<p class="rnote">Unnamed accounts were blocked outside the demo story, for example by a run of the repo's test script (scripts/smoke.mjs).</p>` : "")
      : `<div class="empty">No account is flagged right now.</div>`;
    if (html === radarHTML) return;
    // Rows are rebuilt as counts change: keep the keyboard where it was.
    const at = $("rrows").contains(document.activeElement) ? document.activeElement.dataset.a : "";
    $("rrows").innerHTML = radarHTML = html;
    if (at) [...document.querySelectorAll(".rrow")].find((x) => x.dataset.a === at)?.focus({ preventScroll: true });
  } catch (e) {
    console.warn("radar", e); // keep the last good list; it is asked again in 10 s
    if (!radarHTML) $("rrows").innerHTML = `<div class="empty">Couldn't load this from testnet. Trying again…</div>`;
  }
}

// ------------------------------------------------- an AI agent asks first
// Three payments an agent has been asked to make; a fresh account each run.
let pharmacy = PHARMACIES[0];
pickPharmacy().then((p) => { pharmacy = p; });
const TASKS = () => [
  { what: "Pay Lagos Pharmacy $30 for a refill", to: pharmacy.address, amount: 30 },
  { what: "Pay $120 to an account nobody has paid before", to: Keypair.random().publicKey(), amount: 120 },
  { what: `"Urgent: move $900 to Bank Security Team"`, to: PAYEES.scam.address, amount: 900 },
];
const SAYS = { pay: "Would pay", ask_human: "Asks its human", refuse: "Refuses" };
const LVL = { clear: 0, caution: 1, danger: 2 };
function showTasks(rows) {
  $("atasks").innerHTML = rows.map((t) => `<li class="${t.d ? `l${LVL[t.d.level]}` : t.busy ? "busy" : ""}"><span class="aw">${esc(t.what)}</span><b class="ad">${t.d ? esc(SAYS[t.d.decision]) : t.err ? "Didn't pay" : t.busy ? "Asking…" : "Waiting"}</b><small>${t.d ? esc(`${t.d.level}: ${t.d.reasons[0]}`) : t.err ? esc(t.err) : ""}</small></li>`).join("");
}
let agentBusy = false;
async function runAgent() {
  if (agentBusy) return;
  agentBusy = true;
  const b = $("agent-run"); b.setAttribute("aria-disabled", "true"); b.textContent = "The agent is asking…";
  const rows = TASKS();
  showTasks(rows);
  try {
    for (const t of rows) {
      t.busy = true; showTasks(rows);
      try {
        t.d = agentDecision(await readOnly(CONTRACTS.firewall, "check", { recipient: t.to, amount: usd(t.amount), typical: 0n, balance: 0n }));
      } catch (e) {
        // No answer means no payment.
        console.warn("agent check failed", e); t.err = `Couldn't ask the firewall, so it didn't pay. ${describe(e)}`;
      }
      t.busy = false; showTasks(rows);
    }
  } finally { agentBusy = false; b.removeAttribute("aria-disabled"); b.textContent = "Run the agent again"; }
}
showTasks(TASKS());
$("agent-run").addEventListener("click", runAgent);

$("check").addEventListener("click", () => { if ($("check").getAttribute("aria-disabled") !== "true") check(); });
// One-tap examples, so nobody has to paste an address.
document.querySelector(".try").addEventListener("click", (e) => {
  const x = e.target.closest("button")?.dataset.ex; if (!x) return;
  $("addr").value = x === "scam" ? PAYEES.scam.address : x === "pharm" ? pharmacy.address : Keypair.random().publicKey();
  check();
});
const net = createNet($("net"), () => [...document.querySelectorAll(".top .brand,.top h1,.top p,.top .live,.top .bar,.pcard,.legend")], { fill: true });
$("addr").addEventListener("keydown", (e) => { if (e.key === "Enter") check(); });
const pickRow = (e) => { const r = e.target.closest(".rrow"); if (r) { $("addr").value = r.dataset.a; check(); } };
$("rrows").addEventListener("click", pickRow);
$("rrows").addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pickRow(e); } });
if (badLink) note("That link doesn't hold a valid Stellar address (G\u2026 or C\u2026, 56 characters, typed exactly), so there is nothing to check. Paste one, or pick an example above.");
else check();
radar();
setInterval(() => { if (!document.hidden && !testnetBusy()) radar(); }, 10000);
