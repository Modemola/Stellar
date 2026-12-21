// "Another wallet": checks recipients against the shared firewall contract.
import { describe } from "./errors.js";
import { Keypair } from "@stellar/stellar-sdk";
import { CONTRACTS, PAYEES, acctUrl, families, readOnly, usd } from "./chain.js";
import { createNet } from "./net.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const short = (a) => a.slice(0, 4) + "…" + a.slice(-4);
const NAMES = { [PAYEES.pharmacy.address]: PAYEES.pharmacy.label, [PAYEES.scam.address]: PAYEES.scam.label };

$("code").textContent = `import { contract, Networks } from "@stellar/stellar-sdk";

const firewall = await contract.Client.from({
  contractId: "${CONTRACTS.firewall}",
  networkPassphrase: Networks.TESTNET,
  rpcUrl: "https://soroban-testnet.stellar.org",
  publicKey: anyExistingAccount, // simulation only: nothing is signed
});
const { result: v } = await firewall.check({ recipient, amount, typical: 0n, balance: 0n });
if (v.level > 0) pauseAndWarn(v); // 1 = caution, 2 = danger; v.flags = families who blocked`;
$("fw").href = acctUrl(CONTRACTS.firewall);
$("fw").textContent = short(CONTRACTS.firewall);

const params = new URLSearchParams(location.search);
$("addr").value = params.get("addr") || PAYEES.scam.address;

const ICON = [
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1.6"/><rect x="14" y="5" width="4" height="14" rx="1.6"/></svg>',
  '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Z"/></svg>',
];
const HEAD = ["Clear: send it", "Caution: pause and warn", "Danger: pause and alert a guardian"];

let checkSeq = 0; // only the latest question may answer
async function check() {
  const out = $("verdict"), b = $("check");
  const my = ++checkSeq;
  const recipient = $("addr").value.trim(), amount = Math.min(1e12, Math.max(0, +$("amt").value || 0)); // keep it a sane i128
  if (!/^[GC][A-Z2-7]{55}$/.test(recipient)) { out.className = "verdict on l1"; out.innerHTML = `<div class="vmsg">That doesn't look like a Stellar address (G… or C…, 56 characters).</div>`; return; }
  b.disabled = true; b.textContent = "Asking the firewall…";
  out.classList.add("asking");
  try {
    const v = await readOnly(CONTRACTS.firewall, "check", { recipient, amount: usd(amount), typical: 0n, balance: 0n });
    if (my !== checkSeq) return;
    const r = [];
    if (v.flags > 0) r.push(`Blocked by ${families(v.flags)} using Pause in the last 30 days`);
    if (v.new_to_network) r.push(v.level ? "Not yet paid by 3 established families through Pause" : "Not yet paid by 3 established families through Pause. On its own that is no reason to pause; with an unusually large amount it would be");
    if (v.verified) r.push("Verified by a registered attester (capped at caution)");
    if (!r.length) r.push("Paid by established families, and no one has blocked it");
    out.className = `verdict on l${v.level}`;
    out.innerHTML = `<div class="vtop"><span class="vic">${ICON[v.level]}</span><div><b class="big">${HEAD[v.level]}</b>${NAMES[recipient] ? `<span class="vname">Known in the demo as <b>${esc(NAMES[recipient])}</b></span>` : `<span class="vname">${short(recipient)}</span>`}</div></div>
      <div class="meter" aria-hidden="true"><i></i><i></i><i></i><span style="--x:${v.level}"></span></div>
      <ul>${r.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
    net.ping(b, v.level);
  } catch (e) {
    if (my !== checkSeq) return;
    out.className = "verdict on l1"; console.warn("check failed", e); out.innerHTML = `<div class="vmsg">${esc(describe(e))}</div>`;
  } finally { if (my === checkSeq) { b.disabled = false; b.textContent = "Check with the firewall"; } }
}

async function radar() {
  try {
    const rows = (await readOnly(CONTRACTS.firewall, "radar", {})).sort((x, y) => y.flags - x.flags);
    const max = Math.max(1, ...rows.map((r) => r.flags));
    $("rrows").innerHTML = rows.length ? rows.map((r) => `<div class="rrow" role="button" tabindex="0" aria-label="Check ${esc(NAMES[r.recipient] || r.recipient)}" data-a="${r.recipient}"><b>${esc(NAMES[r.recipient] || short(r.recipient))}</b><span>${families(r.flags)}</span>${NAMES[r.recipient] ? `<small>${short(r.recipient)}</small>` : "<small>Unnamed account</small>"}<div class="rbar"><i style="width:100%;transform:scaleX(${r.flags / max})"></i></div></div>`).join("")
      : `<div class="empty">No account is flagged right now.</div>`;
  } catch (e) { $("rrows").innerHTML = `<div class="empty">Couldn't load the radar.</div>`; }
}

$("check").addEventListener("click", check);
// One-tap examples, so nobody has to paste an address.
document.querySelector(".try").addEventListener("click", (e) => {
  const x = e.target.closest("button")?.dataset.ex; if (!x) return;
  $("addr").value = x === "scam" ? PAYEES.scam.address : x === "pharm" ? PAYEES.pharmacy.address : Keypair.random().publicKey();
  check();
});
const net = createNet($("net"), () => [...document.querySelectorAll(".top .brand,.top h1,.top p,.top .live,.top .bar,.pcard,.legend")], { fill: true });
$("addr").addEventListener("keydown", (e) => { if (e.key === "Enter") check(); });
const pickRow = (e) => { const r = e.target.closest(".rrow"); if (r) { $("addr").value = r.dataset.a; check(); } };
$("rrows").addEventListener("click", pickRow);
$("rrows").addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pickRow(e); } });
check(); radar();
setInterval(() => { if (!document.hidden) radar(); }, 10000);
