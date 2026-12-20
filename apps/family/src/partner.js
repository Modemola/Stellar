// "Another wallet": checks recipients against the shared firewall contract.
import { CONTRACTS, PAYEES, acctUrl, readOnly, usd } from "./chain.js";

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

async function check() {
  const out = $("verdict"), b = $("check");
  const recipient = $("addr").value.trim(), amount = Math.max(0, +$("amt").value || 0);
  if (!/^[GC][A-Z2-7]{55}$/.test(recipient)) { out.className = "verdict on l1"; out.textContent = "That doesn't look like a Stellar address (G… or C…, 56 characters)."; return; }
  b.disabled = true; b.textContent = "Asking the firewall…";
  try {
    const v = await readOnly(CONTRACTS.firewall, "check", { recipient, amount: usd(amount), typical: 0n, balance: 0n });
    const r = [];
    if (v.flags > 0) r.push(`Blocked by ${v.flags} ${v.flags === 1 ? "family" : "families"} using Pause in the last 30 days`);
    if (v.new_to_network) r.push("Never paid successfully through Pause");
    if (v.verified) r.push("Verified by a registered attester (capped at caution)");
    const head = ["Clear: send it", "Caution: pause and warn", "Danger: pause and alert a guardian"][v.level];
    out.className = `verdict on l${v.level}`;
    out.innerHTML = `<b class="big">${head}</b>${NAMES[recipient] ? `Known in the demo as <b>${esc(NAMES[recipient])}</b>.` : ""}${r.length ? `<ul>${r.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}`;
  } catch (e) {
    out.className = "verdict on l1"; out.textContent = "Couldn't reach Stellar testnet: " + String(e?.message || e).slice(0, 140);
  } finally { b.disabled = false; b.textContent = "Check with the firewall"; }
}

async function radar() {
  try {
    const rows = (await readOnly(CONTRACTS.firewall, "radar", {})).sort((x, y) => y.flags - x.flags);
    const max = Math.max(1, ...rows.map((r) => r.flags));
    $("rrows").innerHTML = rows.length ? rows.map((r) => `<div class="rrow" data-a="${r.recipient}"><b>${esc(NAMES[r.recipient] || short(r.recipient))}</b><span>${r.flags} ${r.flags === 1 ? "family" : "families"}</span><small>${short(r.recipient)}</small><div class="rbar"><i style="width:100%;transform:scaleX(${r.flags / max})"></i></div></div>`).join("")
      : `<div class="empty">No account is flagged right now.</div>`;
  } catch (e) { $("rrows").innerHTML = `<div class="empty">Couldn't load the radar.</div>`; }
}

$("check").addEventListener("click", check);
$("addr").addEventListener("keydown", (e) => { if (e.key === "Enter") check(); });
$("rrows").addEventListener("click", (e) => { const r = e.target.closest(".rrow"); if (r) { $("addr").value = r.dataset.a; check(); } });
check(); radar();
setInterval(() => { if (!document.hidden) radar(); }, 10000);
