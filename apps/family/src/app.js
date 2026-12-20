// Pause family app: the prototype's story, running on Stellar testnet.
// Ada's own actions show at once and are confirmed when the ledger closes;
// everything else (balances, pauses, Tolu's alerts, the radar) is read
// from the contracts.
import {
  Chain, CONTRACTS, PAYEES, PARAMS, ContractError, acctUrl, dollars, loadSession, newSession, saveSession, sleep, txUrl,
} from "./chain.js";

const $ = (id) => document.getElementById(id);
const motion = !matchMedia("(prefers-reduced-motion: reduce)").matches;
const money = (n) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const short = (a) => a.slice(0, 4) + "…" + a.slice(-4);
const txLink = (h, label = "view on explorer ↗") => (h ? `<a class="tx" href="${txUrl(h)}" target="_blank" rel="noopener">${label}</a>` : "");
const mins = (s) => (s % 60 === 0 && s >= 60 ? `${s / 60} minute${s === 60 ? "" : "s"}` : `${s} seconds`);

const PHARM = { id: "pharm", ...PAYEES.pharmacy, note: "Her local pharmacy", col: "#2b59ff" };
const SCAM = { id: "scam", ...PAYEES.scam, note: "New payee: from the call", col: "#d2412f" };
const NAMES = { [PHARM.address]: PHARM.label, [SCAM.address]: SCAM.label };
const AMTS = [30, 120, 900];

let session = loadSession();
let chain = new Chain(session);
let S = fresh();

function fresh() {
  return {
    bal: 0, shown: 0, typical: 0n, chainBal: 0n, acctReady: false,
    sel: null, amt: null, verdict: null, busy: false,
    holds: new Map(),     // id -> hold (from chain, or optimistic while confirming)
    receipts: new Map(),  // id -> { status, hash, flags, to, amount }
    acting: new Set(),    // hold ids with an action in flight
    radar: [], myBlocks: new Set(), tab: "o", gdone: null,
  };
}

// ------------------------------------------------------------------ set-up
const STEPS = [
  ["accounts", "Make test accounts for Ada and Tolu"],
  ["open", "Open Ada's Pause vault"],
  ["faucet", "Add $2,000 test dollars to the vault"],
  ["invite", "Ada invites Tolu as her guardian"],
  ["accept", "Tolu accepts"],
];

function renderSteps(state, err) {
  $("steps").innerHTML = STEPS.map(([k, label]) => {
    const st = state[k] || "wait";
    const hash = session.log.find((e) => e.k === k)?.hash;
    return `<li class="${st}"><span class="ic"></span><span>${esc(label)}</span>${hash ? txLink(hash) : ""}</li>`;
  }).join("");
  $("setup-err").hidden = !err;
  $("setup-err").textContent = err || "";
  $("setup-retry").hidden = !err;
}

async function setup() {
  $("setup").hidden = false;
  const done = new Set(session.done || []);
  const state = Object.fromEntries([...done].map((k) => [k, "ok"]));
  const step = async (k, fn) => {
    if (done.has(k)) return;
    state[k] = "run"; renderSteps(state);
    const r = await fn();
    if (r?.hash) session.log.push({ k, hash: r.hash, at: Date.now() });
    done.add(k); session.done = [...done]; saveSession(session);
    state[k] = "ok"; renderSteps(state);
  };
  renderSteps(state);
  try {
    await step("accounts", () => chain.fund());
    await step("open", () => chain.open());
    // Two different signers: these two run at the same time.
    await Promise.all([step("faucet", () => chain.faucet()), step("invite", () => chain.invite())]);
    // Ada can start now; Tolu's acceptance finishes while she pays the pharmacy.
    const accepting = step("accept", () => chain.accept());
    if (session.stage === "new") { session.stage = "medicine"; saveSession(session); }
    await refresh();
    $("setup").hidden = true;
    stage();
    $("gname").textContent = "Tolu is accepting…";
    await accepting;
    refresh();
  } catch (e) {
    for (const k in state) if (state[k] === "run") state[k] = "err";
    renderSteps(state, friendly(e));
  }
}

function friendly(e) {
  console.error(e?.stack || e);
  const m = String(e?.message || e);
  if (/Failed to fetch|NetworkError|network/i.test(m)) return "Can't reach Stellar testnet right now. Check your connection and try again.";
  if (/friendbot/i.test(m)) return m;
  return "Something went wrong on testnet: " + m.slice(0, 160);
}

// ----------------------------------------------------------- story stages
const TASKS = {
  medicine: `<b>Ada needs her blood-pressure pills.</b>Pay Lagos Pharmacy $30. An everyday payment goes straight through.`,
  missed: `<b>Missed call: Bank Security Team</b><button id="call-back">Call back</button>`,
  scam: `<b>The caller is pushing Ada to send $900 to a "safe account".</b>Press Send and see what the network says.`,
};
function stage() {
  const t = $("task"), html = TASKS[session.stage] || "";
  if (t._h !== html) { t.innerHTML = html; t._h = html; }
  renderPayees(); renderHolds();
}

function afterMedicine() {
  session.stage = "ringing"; saveSession(session); stage();
  setTimeout(() => callState("ring"), 2200);
}

// --------------------------------------------------------------- the call
const LINES = [
  "Good afternoon, Mrs Ada. This is the security team at your bank.",
  "Someone is trying to empty your account right now.",
  "To protect it, move $900 to our safe account immediately. I'll give you the details.",
  "Do it now, while I'm on the line. And don't tell your family. It will only worry them.",
];
const CALLGAP = 1600;
let callT = [];
function callState(st) {
  callT.forEach(clearTimeout); callT = [];
  const c = $("call"), acts = $("cacts"), caps = $("caps");
  if (st === "off") { c.hidden = true; return; }
  c.hidden = false;
  if (st === "ring") {
    caps.innerHTML = ""; $("cnum").textContent = "Incoming call · +1 555 0199";
    acts.innerHTML = `<button class="c-no" id="call-decline">Decline</button><button class="c-ok" id="call-answer">Answer</button>`;
  } else if (st === "talk") {
    $("cnum").textContent = "On call · 00:00";
    acts.innerHTML = `<button class="c-no" id="call-end" style="visibility:hidden">Hang up</button>`;
    caps.innerHTML = LINES.map((l) => `<p>${esc(l)}</p>`).join("");
    const t0 = Date.now();
    LINES.forEach((l, i) => callT.push(setTimeout(() => {
      caps.children[i].classList.add("on");
      $("cnum").textContent = `On call · 00:${String(Math.floor((Date.now() - t0) / 1000)).padStart(2, "0")}`;
      if (i === LINES.length - 1) $("call-end").style.visibility = "visible";
    }, 300 + i * CALLGAP)));
  }
}
function hangUp(listened) {
  callState("off");
  session.stage = listened ? "scam" : "missed"; saveSession(session);
  if (listened) { S.sel = "scam"; S.amt = 900; toast("otoast", 'The caller read out his "safe account". Ada typed it in.'); }
  stage(); preview();
}

// ----------------------------------------------------------------- render
function payees() {
  return ["medicine", "ringing", "missed", "new"].includes(session.stage) ? [PHARM] : [PHARM, SCAM];
}
function renderPayees() {
  $("payees").innerHTML = payees().map((p) => `<button id="pay-${p.id}" aria-pressed="${S.sel === p.id}">
    <span class="pname"><span class="avatar" style="background:${p.col}">${esc(p.label[0])}</span>${esc(p.label)}</span>
    <span class="tag ${p.id === "scam" ? "new" : ""}">${esc(p.note)}</span></button>`).join("");
  $("amts").innerHTML = AMTS.map((a) => `<button id="amt-${a}" aria-pressed="${S.amt === a}">${money(a).replace(".00", "")}</button>`).join("");
  renderWarn();
}

function renderWarn() {
  const w = $("warn"), b = $("btn-send"), v = S.verdict;
  const p = payees().find((x) => x.id === S.sel);
  if (p && S.amt && v && v.level > 0) {
    const r = [];
    if (v.flags > 0) r.push(`Blocked by ${v.flags} ${v.flags === 1 ? "family" : "families"} on Stellar in the last 30 days`);
    if (v.new_to_network) r.push("Nobody has paid this account through Pause before");
    if (v.unusual) r.push(`Unusual for Ada: ${Math.round((S.amt / Math.max(S.bal, 1)) * 100)}% of her balance`);
    w.innerHTML = `${p.id === "scam" ? `<b>Did someone call and tell you to move money to a "safe account"? Banks never do that.</b> ` : ""}The network says <b>${v.level === 2 ? "danger" : "be careful"}</b>:<ul class="reasons">${r.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
    w.classList.add("on");
  } else w.classList.remove("on");
  b.disabled = !(p && S.amt) || S.busy || !S.acctReady || S.amt > S.bal;
  b.textContent = S.busy ? "Checking with the network…" : !p ? "Choose who to pay" : !S.amt ? "Choose an amount" :
    S.amt > S.bal ? "Not enough in the vault" : !v ? `Send ${money(S.amt)}` :
    v.level === 0 ? `Send ${money(S.amt)} now` : v.level === 1 ? `Send ${money(S.amt)}: waits ${mins(PARAMS.hold_short)}` :
    `Send ${money(S.amt)}: waits ${mins(PARAMS.hold_long)}, Tolu is told`;
}

const C = 2 * Math.PI * 28;
const SHIELD = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Z"/></svg>';
const RECEIPT = {
  undone: "Undone. The money is back in Ada's vault.",
  blocked: "Stopped by Tolu. The money is back in Ada's vault.",
  approved: "Tolu let this through. Sent.",
  released: "The pause ended and nobody stopped it. Sent.",
  returned: "Returned. The money is back in Ada's vault.",
};
const nameOf = (a) => NAMES[a] || "Unnamed account";
const left = (h) => Math.max(0, Number(h.release_at) - Date.now() / 1000);
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function renderHolds() {
  const all = [...S.holds.values()];
  const live = all.slice(0, 1); // one card at a time keeps the area a fixed size
  const recs = live.length ? [] : [...S.receipts.entries()].filter(([, r]) => r.show).slice(-1);
  const task = $("task");
  task.hidden = !!(live.length || recs.length) || !task._h;
  const calm = !live.length && !recs.length && !task._h;
  $("holds").innerHTML = (calm ? `<div class="calmcard"><b>Ada is protected by Pause</b>Everyday payments go straight through. A payment the network says is risky waits, and Tolu is told.</div>` : "") + live.map((h) => {
    const total = Number(h.release_at - h.created_at) || 1;
    const acting = S.acting.has(String(h.id));
    return `<div class="hold" id="hold-${h.id}"><span class="halo"></span>
      <svg class="ring" viewBox="0 0 64 64" aria-hidden="true"><circle class="bg" cx="32" cy="32" r="28"/>
      <circle class="fg" id="ring-${h.id}" cx="32" cy="32" r="28" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - left(h) / total)}"/></svg>
      <div><h3>${money(dollars(h.amount))} to ${esc(nameOf(h.to))} is paused</h3><p>Sends in <span id="left-${h.id}">${fmt(left(h))}</span>${h.level === 2 ? ". Tolu has been told." : "."}</p></div>
      <div class="acts"><button id="btn-undo" data-h="${h.id}" ${acting || h.pending ? "disabled" : ""}>${acting ? "Undoing…" : "Undo, give it back"}</button></div>
      ${h.pending ? `<span class="pending">Confirming on Stellar…</span>` : txLink(h.hash)}${all.length > 1 ? `<span class="more">+${all.length - 1} more paused</span>` : ""}</div>`;
  }).join("") + recs.map(([id, r]) => `<div class="hold done" id="hold-${id}">${r.status === "blocked" ? `<span class="stamp on">${SHIELD}Stopped</span>` : ""}
      <svg class="ring" viewBox="0 0 64 64" aria-hidden="true"><circle class="bg" cx="32" cy="32" r="28"/></svg>
      <div><h3>${money(r.amount)} to ${esc(nameOf(r.to))}</h3><p>${r.status === "blocked" || r.status === "undone" ? "Not sent" : "Sent"}</p></div>
      <div class="msg">${esc(RECEIPT[r.status])}</div>${txLink(r.hash)}</div>`).join("");
}
function tickHolds() {
  for (const h of S.holds.values()) {
    const l = $("left-" + h.id), r = $("ring-" + h.id);
    const total = Number(h.release_at - h.created_at) || 1;
    if (l) l.textContent = fmt(left(h));
    if (r) r.setAttribute("stroke-dashoffset", C * (1 - left(h) / total));
    const g = $("gleft"); if (g && g.dataset.h === String(h.id)) g.textContent = fmt(left(h));
  }
}

const feed = { o: [], g: [] };
function addFeed(which, t, s, k, hash) {
  feed[which].push({ t, s, k, hash });
  const row = (e) => `<div><span>${esc(e.t)}</span><span class="status st-${e.k}">${esc(e.s)}${e.hash ? txLink(e.hash, "↗") : ""}</span></div>`;
  $(which === "o" ? "ofeed" : "gfeed").innerHTML = feed[which].slice(-4).reverse().map(row).join("");
}

function renderSlot() {
  const a = $("galert");
  const h = [...S.holds.values()].find((x) => !x.pending);
  const key = h ? "h" + h.id + S.acting.has(String(h.id)) : S.gdone ? "d" + S.gdone.id : "q" + S.bal + session.stage;
  if (a._k === key) return;
  a._k = key;
  if (h) {
    const acting = S.acting.has(String(h.id));
    const why = [h.flags > 0 ? `Blocked by ${h.flags} ${h.flags === 1 ? "family" : "families"} on Stellar` : "", h.new_to_network ? "Nobody has paid them through Pause" : "", h.unusual ? "Unusual amount for Mum" : ""].filter(Boolean);
    a.className = "slot alert";
    a.innerHTML = `<div class="enter"><h3>Mum is paying someone the network doesn't trust</h3><div>${money(dollars(h.amount))} to <b>${esc(nameOf(h.to))}</b>. Paused for <span id="gleft" data-h="${h.id}">${fmt(left(h))}</span>.</div>
      <div class="calm">${esc(why.join(" · "))}</div>
      <div class="acts"><button class="block" id="g-block" data-h="${h.id}" ${acting ? "disabled" : ""}>${acting ? "Blocking…" : "Block it"}</button><button id="g-approve" data-h="${h.id}" ${acting ? "disabled" : ""}>Let it through</button></div></div>`;
  } else if (S.gdone) {
    const d = S.gdone;
    a.className = "slot alert done";
    const flagged = d.status === "blocked" && d.flags > 0;
    a.innerHTML = `<div class="enter"><h3>${{ blocked: "You stopped it", approved: "You let it through", undone: "Mum undid it herself", released: "Sent after the pause", returned: "Returned to Mum" }[d.status]}</h3>
      <div>${money(d.amount)} to <b>${esc(nameOf(d.to))}</b>${d.status !== "approved" && d.status !== "released" ? " is back in Mum's vault." : " was sent."}</div>
      ${flagged ? `<span class="chip">Now flagged by ${d.flags} ${d.flags === 1 ? "family" : "families"} on Stellar</span>
        <div class="why">Every wallet that checks the Pause firewall is now warned about this account.</div>
        <a class="cta" href="./partner.html?addr=${encodeURIComponent(d.to)}" target="_blank" rel="noopener">See what another wallet sees ↗</a>` : ""}
      ${d.status === "blocked" && !flagged ? `<div class="why">This block protected Mum but didn't add a network warning: her account is too new. A family's block counts after ${PARAMS.min_payments} completed payment and ${PARAMS.min_age} seconds of history on testnet (2 payments and 7 days for real), so fake accounts can't smear anyone.</div>` : ""}
      ${txLink(d.hash)}</div>`;
  } else {
    a.className = "slot";
    a.innerHTML = `<div class="enter"><h3>Mum is protected</h3>
      <div class="stats"><div><b>${money(S.bal).replace(".00", "")}</b><span>in her vault</span></div><div><b>Instant</b><span>for everyday payments</span></div><div><b>Paused</b><span>when the network says risky</span></div></div>
      <div class="calm">You'll hear from Pause only if the network warns about someone she's paying.</div></div>`;
  }
  $("gdot").classList.toggle("on", !!h && S.tab === "o");
}

function renderRadar() {
  const el = $("rrows");
  const rows = [...S.radar].sort((x, y) => y.flags - x.flags).slice(0, 5);
  if (!rows.length) { el.innerHTML = `<div class="empty">No account is flagged right now. Block the scam and it will appear here for everyone.</div>`; return; }
  const max = Math.max(...rows.map((r) => r.flags));
  const html = rows.map((r) => `<div class="rrow ${S.myBlocks.has(r.recipient) ? "me" : ""}" data-a="${r.recipient}"><b>${esc(nameOf(r.recipient))}</b><span class="rn">${r.flags} ${r.flags === 1 ? "family" : "families"}</span><small><a class="tx" href="${acctUrl(r.recipient)}" target="_blank" rel="noopener">${short(r.recipient)} ↗</a> · last blocked ${ago(Number(r.last_at))}</small><div class="rbar"><i style="width:100%;transform:scaleX(${r.flags / max})"></i></div></div>`).join("");
  if (el._h === html) return;
  const before = Object.fromEntries([...el.querySelectorAll(".rrow")].map((x) => [x.dataset.a, x.querySelector(".rn").textContent]));
  el.innerHTML = html; el._h = html;
  for (const x of el.querySelectorAll(".rrow")) {
    const n = x.querySelector(".rn");
    if (before[x.dataset.a] !== undefined && before[x.dataset.a] !== n.textContent) n.classList.add("bump");
  }
}
function ago(t) {
  const s = Math.max(0, Date.now() / 1000 - t);
  return s < 90 ? "just now" : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 129600 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`;
}

function renderBal(animate) {
  const el = $("bal");
  if (!animate || !motion) { S.shown = S.bal; el.textContent = money(S.bal); return; }
  const from = S.shown, to = S.bal, t0 = performance.now(), D = 650;
  const step = (t) => {
    const k = Math.min(1, (t - t0) / D), e = 1 - (1 - k) ** 3;
    S.shown = from + (to - from) * e; el.textContent = money(S.shown);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function toast(which, msg) {
  const t = $(which); t.textContent = msg; t.classList.add("on");
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("on"), 3000);
}
function fly(fromRect, toEl, done = () => {}) {
  if (!motion || !fromRect || !toEl) { done(); return; }
  const b = toEl.getBoundingClientRect(), c = $("coin");
  const x0 = fromRect.left + fromRect.width / 2 - 14, y0 = fromRect.top + fromRect.height / 2 - 14, x1 = b.left + b.width / 2 - 14, y1 = b.top + b.height / 2 - 14;
  c.style.display = "block";
  const anim = c.animate([
    { transform: `translate(${x0}px,${y0}px) scale(.6)`, opacity: 0 },
    { transform: `translate(${(x0 + x1) / 2}px,${Math.min(y0, y1) - 60}px) scale(1.1)`, opacity: 1, offset: 0.5 },
    { transform: `translate(${x1}px,${y1}px) scale(.8)`, opacity: 0.9 },
  ], { duration: 700, easing: "cubic-bezier(.3,.7,.3,1)" });
  anim.onfinish = () => { c.style.display = "none"; done(); };
}

// -------------------------------------------------------------- chain sync
let refreshing = null;
async function refresh() {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    try {
      const started = Date.now();
      const [acct, holds] = await Promise.all([chain.account(), chain.holds()]);
      S.acctReady = true;
      S.typical = acct.typical;
      $("gname").textContent = acct.guardian ? "Guardian: Tolu" : "No guardian yet";
      // Holds on chain; keep optimistic ones until their tx confirms.
      const seen = new Set();
      for (const h of holds) {
        const id = String(h.id); seen.add(id);
        const old = S.holds.get(id);
        if (old) old.miss = 0;
        S.holds.set(id, { ...h, hash: old?.hash, confirmedAt: old?.confirmedAt }); // on chain, so no longer pending
      }
      for (const [id, h] of S.holds) {
        if (seen.has(id) || h.pending || S.acting.has(id)) continue;
        // Reads that began before the hold was confirmed can't see it, and
        // one RPC node can lag another: only believe it is gone when two
        // fresh reads in a row agree.
        if (!(h.confirmedAt < started) || (h.miss = (h.miss || 0) + 1) < 2) continue;
        // Gone from chain without our action in this tab: the pause ended.
        S.holds.delete(id);
        if (!S.receipts.has(id)) settledElsewhere(id, h, acct);
      }
      if (!S.busy && !pendingCount()) { S.bal = dollars(acct.balance); }
      renderAll();
    } catch (e) {
      if (!(e instanceof ContractError)) console.warn("refresh", e);
    } finally { refreshing = null; }
  })();
  return refreshing;
}
const pendingCount = () => [...S.holds.values()].filter((h) => h.pending).length + S.acting.size;

async function refreshRadar() {
  try { S.radar = await chain.radar(); renderRadar(); } catch (e) { console.warn("radar", e); }
}

function renderAll() { renderPayees(); renderHolds(); renderSlot(); renderBal(S.shown !== S.bal); }

// ---------------------------------------------------------------- actions
let previewSeq = 0;
async function preview() {
  const p = payees().find((x) => x.id === S.sel);
  S.verdict = null; renderWarn();
  if (!p || !S.amt || !S.acctReady) return;
  const seq = ++previewSeq;
  try {
    const v = await chain.check(p.address, S.amt, S.typical, BigInt(Math.round(S.bal * 1e7)));
    if (seq === previewSeq) { S.verdict = v; renderWarn(); }
  } catch (e) { console.warn("check", e); }
}

async function send() {
  const p = payees().find((x) => x.id === S.sel), amt = S.amt;
  if (!p || !amt || S.busy) return;
  S.busy = true; renderWarn();
  const fromRect = $("btn-send").getBoundingClientRect();
  let pre;
  try { pre = await chain.preview(p.address, amt); } catch (e) { S.busy = false; renderWarn(); toast("otoast", friendly(e)); return; }
  const r = pre.result;
  S.busy = false; S.sel = S.amt = null; S.verdict = null;
  S.bal -= amt;
  if (r.sent) {
    renderPayees(); renderBal(true);
    toast("otoast", `Sending ${money(amt)} to ${p.label}…`);
    try {
      const { hash } = await chain.submit(pre.tx, p.address, amt);
      addFeed("o", `${money(amt)} to ${p.label}`, "Sent instantly", "instant", hash);
      toast("otoast", `Sent ${money(amt)} to ${p.label}. The network said: clear.`);
      if (session.stage === "medicine" && p.id === "pharm") afterMedicine();
    } catch (e) { S.bal += amt; renderBal(true); toast("otoast", friendly(e)); }
    refresh();
    return;
  }
  // Held: show it now, confirm in the background.
  let id = String(r.hold_id);
  const now = BigInt(Math.floor(Date.now() / 1000));
  const wait = BigInt(r.verdict.level === 2 ? PARAMS.hold_long : PARAMS.hold_short);
  const h = { id: r.hold_id, owner: chain.mumId, to: p.address, amount: BigInt(amt * 1e7), level: r.verdict.level, flags: r.verdict.flags,
    new_to_network: r.verdict.new_to_network, unusual: r.verdict.unusual, created_at: now, release_at: now + wait, pending: true };
  for (const rc of S.receipts.values()) rc.show = false;
  S.gdone = null;
  S.holds.set(id, h);
  renderPayees(); renderHolds();
  requestAnimationFrame(() => {
    fly(fromRect, $("ring-" + id));
    requestAnimationFrame(() => renderBal(true));
  });
  if (session.stage === "scam") { session.stage = "free"; saveSession(session); stage(); }
  try {
    const { hash, result } = await chain.submit(pre.tx, p.address, amt);
    // Another family may have paused a payment between our simulation and
    // the ledger, so the stored hold can have a later id than the preview's.
    let real = result?.hold_id;
    if (real === undefined) {
      const mine = (await chain.holds()).filter((x) => x.to === p.address && x.amount === h.amount);
      real = mine.length ? mine.reduce((a, b) => (b.id > a.id ? b : a)).id : r.hold_id;
    }
    if (String(real) !== id) {
      const cur = S.holds.get(id) || h;
      S.holds.delete(id); id = String(real); cur.id = h.id = real; S.holds.set(id, cur);
    }
    // A refresh may already have replaced the card with the chain's copy.
    for (const x of [h, S.holds.get(id)]) if (x) { x.pending = false; x.hash = hash; x.confirmedAt = Date.now(); }
    addFeed("o", `${money(amt)} to ${p.label}`, "Paused", "undone", hash);
    addFeed("g", `Alert: ${money(amt)} to ${p.label}`, "Paused", "undone", hash);
    toast("gtoast", `Mum's ${money(amt)} to ${p.label} is paused.`);
    renderHolds(); renderSlot();
  } catch (e) {
    S.holds.delete(id); S.bal += amt; renderAll(); toast("otoast", friendly(e));
  }
}

async function act(kind, id) {
  const h = S.holds.get(String(id));
  if (!h || S.acting.has(String(id))) return;
  S.acting.add(String(id)); renderHolds(); renderSlot();
  try {
    const r = kind === "undone" ? await chain.cancel(h.id) : kind === "blocked" ? await chain.block(h.id) : kind === "approved" ? await chain.approve(h.id) : await chain.release(h.id);
    S.acting.delete(String(id));
    S.holds.delete(String(id));
    let flags = 0;
    if (kind === "blocked") {
      // The block returns the recipient's flag count; if it couldn't be
      // decoded, ask the firewall. A family's block counts only once it is
      // established, so compare with the count before.
      flags = r.result !== undefined ? Number(r.result) : 0;
      if (r.result === undefined) { const now = await chain.flags(h.to); flags = now > (h.flags ?? 0) ? now : 0; }
    }
    settled(String(id), h, kind, r.hash, flags);
    if (kind === "blocked") { S.myBlocks.add(h.to); refreshRadar(); }
  } catch (e) {
    S.acting.delete(String(id));
    if (/Error\(Contract, #6\)/.test(String(e?.message))) {
      // NoHold: the pause was already settled (its timer ran out, or the
      // other phone acted first). Show what actually happened, not an error.
      console.warn("hold already settled:", kind, id);
      S.holds.delete(String(id));
      try { settledElsewhere(String(id), h, await chain.account()); } catch { refresh(); }
      return;
    }
    console.error("action failed:", kind, e?.stack || e);
    renderHolds(); renderSlot();
    toast(kind === "undone" ? "otoast" : "gtoast", friendly(e));
  }
  refresh();
}

// A hold that left the chain without an action from this tab. The vault
// deletes settled holds, so tell a refund from a payment by the balance:
// a refund puts the amount back into Ada's spendable balance.
function settledElsewhere(id, h, acct) {
  if (S.receipts.has(id)) return;
  const refunded = dollars(acct.balance) >= S.bal + dollars(h.amount) - 0.005;
  settled(id, h, refunded ? "returned" : "released");
  if (refunded) S.bal = dollars(acct.balance);
}

function settled(id, h, status, hash, flags = 0) {
  const amount = dollars(h.amount), back = status === "undone" || status === "blocked" || status === "returned";
  const rec = { status, hash, flags, to: h.to, amount, show: true, id };
  for (const rc of S.receipts.values()) rc.show = false;
  S.receipts.set(id, rec);
  S.gdone = rec;
  const label = { undone: "Undone by Ada", blocked: "Blocked by Tolu", approved: "Let through by Tolu", released: "Sent after the pause", returned: "Returned to Ada" }[status];
  addFeed("o", `${money(amount)} to ${nameOf(h.to)}`, label, status, hash);
  addFeed("g", `${money(amount)} to ${nameOf(h.to)}`, { undone: "Mum undid it", blocked: "You blocked it", approved: "You let it through", released: "Sent after the pause", returned: "Returned to Mum" }[status], status, hash);
  const ring = $("hold-" + id)?.querySelector(".ring");
  const from = ring?.getBoundingClientRect();
  if (back) S.bal += amount;
  renderHolds(); renderSlot();
  if (back && from) requestAnimationFrame(() => fly(from, $("bal"), () => renderBal(true)));
  else renderBal(back);
  toast("otoast", back ? `${money(amount)} is back in Ada's vault.` : `${money(amount)} sent to ${nameOf(h.to)}.`);
  if (status === "blocked") toast("gtoast", flags > 0 ? `Blocked. ${nameOf(h.to)} is now flagged by ${flags} ${flags === 1 ? "family" : "families"} on Stellar.` : "Blocked. The money is back with Mum.");
}

// Auto-release: when a pause ends, anyone may release it; Ada's browser does.
const releasing = new Set();
setInterval(() => {
  tickHolds();
  for (const h of S.holds.values()) {
    if (!h.pending && left(h) <= 0 && !releasing.has(String(h.id)) && !S.acting.has(String(h.id))) {
      releasing.add(String(h.id));
      sleep(2500).then(() => act("released", h.id));
    }
  }
}, 1000);

// ------------------------------------------------------------------ events
function setTab(t) {
  S.tab = t;
  $("tab-o").setAttribute("aria-pressed", t === "o"); $("tab-g").setAttribute("aria-pressed", t === "g");
  const narrow = matchMedia("(max-width:760px)").matches;
  $("po").hidden = narrow && t !== "o"; $("pg").hidden = narrow && t !== "g";
  $("gdot").classList.toggle("on", t === "o" && [...S.holds.values()].some((h) => !h.pending));
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  const id = b.id;
  if (id.startsWith("pay-") || id.startsWith("amt-")) {
    for (const rc of S.receipts.values()) rc.show = false;
    if (id.startsWith("pay-")) S.sel = id.slice(4); else S.amt = +id.slice(4);
    renderPayees(); renderHolds(); preview();
  }
  else if (id === "btn-send") send();
  else if (id === "btn-undo") act("undone", b.dataset.h);
  else if (id === "g-block") act("blocked", b.dataset.h);
  else if (id === "g-approve") act("approved", b.dataset.h);
  else if (id === "call-answer") callState("talk");
  else if (id === "call-decline") hangUp(false);
  else if (id === "call-end") hangUp(true);
  else if (id === "call-back") callState("ring");
  else if (id === "tab-o") setTab("o");
  else if (id === "tab-g") setTab("g");
  else if (id === "setup-retry") setup();
  else if (id === "reset") { session = newSession(); location.reload(); }
});
addEventListener("resize", () => setTab(S.tab));

// Poll the chain: Ada's vault every 4 s, the shared radar every 10 s.
setInterval(() => { if (!document.hidden && session.stage !== "new") refresh(); }, 4000);
setInterval(() => { if (!document.hidden) refreshRadar(); }, 10000);

// ------------------------------------------------------------------- start
setTab("o");
$("partner-link").href = `./partner.html?addr=${encodeURIComponent(SCAM.address)}`;
renderPayees(); renderSlot(); renderBal(false); refreshRadar();
window.__pause = { S, session: () => session, chain: () => chain, CONTRACTS };
if (session.stage === "new" || !(session.done || []).includes("accept")) setup();
else {
  $("setup").hidden = true;
  if (session.stage === "ringing") session.stage = "missed";
  refresh().then(stage);
}
