// Pause family app: the prototype's story, running on Stellar testnet.
// Ada's own actions show at once and are confirmed when the ledger closes;
// everything else (balances, pauses, Tolu's alerts, the radar) is read
// from the contracts.
import "./guard.js";
import { describe } from "./errors.js";
import {
  Chain, CONTRACTS, MAX_FLAGS, PAYEES, PARAMS, PHARMACIES, RETIRED, ContractError, acctUrl, dollars, families, loadSession, newSession, pickPharmacy, readOnly, saveSession, sleep, txUrl, usd, warnsWallets, testnetBusy,
} from "./chain.js";
import { createNet } from "./net.js";
import { cardFont, drawCard, shareText, toBlob, warningUrl } from "./share.js";
import { KINDS, makeWallet, short } from "./wallet.js";
import { brief, money, timeOfDay } from "./format.js";
import { whyNotCounted, whyUnusual } from "./why.js";

const $ = (id) => document.getElementById(id);
const motion = !matchMedia("(prefers-reduced-motion: reduce)").matches;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Only a real transaction hash (64 hex characters) ever becomes a link.
const txLink = (h, label = "view on explorer ↗") => (/^[0-9a-f]{64}$/.test(h) ? `<a class="tx" href="${txUrl(h)}" target="_blank" rel="noopener">${label}</a>` : "");
// Rebuild a container's HTML; if focus was on a control inside it, put it
// back on the control with the same id (keyboard and screen-reader users
// would otherwise be thrown back to the top of the page).
// If that control is gone (the payment was blocked, say), focus goes to the
// new content's heading, marked data-f: the result is what comes next.
function setHTML(el, html) {
  const f = document.activeElement, had = f && f !== document.body && el.contains(f), id = had ? f.id : "";
  el.innerHTML = html;
  if (had) focusOn((id && document.getElementById(id)) || el.querySelector("[data-f]"));
}
const focusOn = (el) => el?.focus({ preventScroll: true });
// Did the last action leave focus nowhere (its button is gone or hidden)?
const lostFocus = () => { const f = document.activeElement; return !f || f === document.body || !!f.closest("[hidden],[inert]") || !f.isConnected; };
// Say something to screen readers that the page already shows by other means.
function say(msg) { const el = $("say"); el.textContent = ""; setTimeout(() => { el.textContent = msg; }, 60); }
// A button that is waiting keeps focus (a disabled one would drop it), so it
// is marked aria-disabled and its handler ignores the press.
const off = (yes) => (yes ? 'aria-disabled="true"' : "");
const mins = (s) => (s % 60 === 0 && s >= 60 ? `${s / 60} minute${s === 60 ? "" : "s"}` : `${s} seconds`);

const PHARM = { id: "pharm", ...PAYEES.pharmacy, note: "Her local pharmacy", col: "#2b59ff" };
const SCAM = { id: "scam", ...PAYEES.scam, note: "New payee: from the call", col: "#d2412f" };
const NAMES = { ...RETIRED, ...Object.fromEntries(PHARMACIES.map((p) => [p.address, p.label])), [SCAM.address]: SCAM.label };
const AMTS = [30, 120, 900];

// Start-up in slices. Loading the Stellar library, making two test accounts
// and the first render each take a while on a slow phone: let the browser
// paint and take taps in between.
const slice = () => new Promise((go) => setTimeout(go));
await slice();
let session = loadSession();
let chain = new Chain(session);
if (session.pharmacy) PHARM.address = session.pharmacy;
chain.onRetry = () => toast("otoast", `Testnet was busy and didn't take that, so nothing was sent. ${session.wallet ? "Approve it in your wallet" : "Confirm with your passkey"} once more.`);
// What to add to a message while Ada's own signature is being asked for.
const howToSign = () => (session.wallet ? "Approve it in your wallet" : session.passkey ? "Confirm with your passkey" : "");
let S = fresh();

function fresh() {
  return {
    bal: 0, shown: 0, acct: null, skew: 0, acctReady: false, down: false, sending: 0,
    sel: null, amt: null, verdict: null, busy: false,
    holds: new Map(),     // id -> hold (from chain, or optimistic while confirming)
    receipts: new Map(),  // id -> { status, hash, flags, to, amount }
    acting: new Map(),    // hold id -> the action in flight ("undone", "blocked", "approved", "released")
    radar: null, myBlocks: new Set(), tab: "o", gdone: null,
  };
}

// ------------------------------------------------------------------ set-up
const STEPS_ALL = [
  ["accounts", session.wallet ? "Make Tolu's test account and check yours" : "Make test accounts for Ada and Tolu"],
  ["passkey", "Ada makes her passkey"],
  ["open", "Open Ada's Pause vault"],
  ["faucet", "Add $2,000 test dollars to the vault"],
  ["invite", "Ada invites Tolu as her guardian"],
  ["accept", "Tolu accepts"],
];
// The passkey step only when Ada signs with a passkey.
const STEPS = STEPS_ALL.filter(([k]) => k !== "passkey" || session.passkey);
// Passkeys need a secure page and a browser that supports them.
const passkeysPossible = () => !!window.PublicKeyCredential && window.isSecureContext;

const took = {}; // step -> seconds, for steps run in this visit
function renderSteps(state, err) {
  $("steps").innerHTML = STEPS.map(([k, label]) => {
    const st = state[k] || "wait";
    const hash = session.log.find((e) => e.k === k)?.hash;
    return `<li class="${st}"><span class="ic"></span><span>${esc(label)}<span class="sr">: ${{ ok: "done", run: "in progress", err: "failed", wait: "not started" }[st]}</span></span><span class="dur">${st === "ok" && took[k] ? took[k].toFixed(1) + " s" : ""}</span>${hash ? txLink(hash) : ""}</li>`;
  }).join("");
  const n = STEPS.filter(([k]) => state[k] === "ok").length;
  $("prog").style.transform = `scaleX(${(n + (Object.values(state).includes("run") ? 0.35 : 0)) / STEPS.length})`;
  if (!err && lostFocusIn("setup-retry")) focusOn($("setup-h"));
  $("setup-err").hidden = !err;
  $("setup-err").textContent = err || "";
  $("setup-retry").hidden = !err;
}

const lostFocusIn = (id) => document.activeElement === $(id);

// Each set-up step changes the chain once, so a second try fails. If this
// tab was reloaded while a step was in flight, it may already have landed:
// ask the chain instead of showing an error that "Try again" can't fix.
async function already(k, e) {
  if (!(e instanceof ContractError)) return false;
  if (k === "open") return e.kind === "AccountExists";
  try {
    const a = await chain.account();
    if (k === "faucet") return e.kind === "TooSoon" && a.balance + a.held > 0n;
    if (k === "invite") return e.kind === "ChangePending" || (e.kind === "NoChange" && a.guardian === chain.toluId);
    if (k === "accept") return e.kind === "NoChange" && a.guardian === chain.toluId;
  } catch {}
  return false;
}

// The claim, first. While set-up runs, show what the shared firewall tells
// every wallet, right now, about the account Ada is about to be called by.
// A plain read (nothing is signed), and it says where most blocks come from.
const LEVELS = ["Clear", "Caution", "Danger"];
async function showProof() {
  const head = $("proof-head"), body = $("proof-body"), note = $("proof-note"), chip = $("proof-verdict");
  const verdict = (text, cls) => { chip.textContent = text; chip.className = `pv ${cls}`; chip.removeAttribute("aria-hidden"); };
  head.textContent = `Checking \u201c${SCAM.label}\u201d on the firewall\u2026`;
  $("proof-link").href = `./partner.html?addr=${encodeURIComponent(SCAM.address)}`;
  try {
    const v = await readOnly(CONTRACTS.firewall, "check", { recipient: SCAM.address, amount: usd(900), typical: 0n, balance: 0n });
    const n = Number(v.flags) || 0, lv = Number(v.level) | 0;
    verdict(LEVELS[lv] || "Warning", `lv${lv}`);
    if (n > 0) head.textContent = `\u201c${SCAM.label}\u201d is flagged by ${families(n)}`;
    else {
      head.textContent = `No one has blocked \u201c${SCAM.label}\u201d yet`;
      body.textContent = "In a moment you\u2019ll be Ada. When her daughter blocks the scam, every wallet that checks is warned.";
      note.textContent = "A live read from the firewall contract; nothing is signed.";
    }
  } catch (e) {
    console.warn("proof", e);
    verdict("No answer", "none");
    head.textContent = "The shared firewall didn\u2019t answer just now";
    body.textContent = "You\u2019ll see its warning later in the story, once Stellar testnet answers.";
  }
}

async function setup() {
  const sheet = $("setup");
  sheet.hidden = false; sheet.classList.remove("ok");
  const done = new Set(session.done || []);
  const state = Object.fromEntries([...done].map((k) => [k, "ok"]));
  const mine = session; // choosing another way to sign replaces it, then reloads
  const step = async (k, fn) => {
    if (done.has(k)) return;
    state[k] = "run"; renderSteps(state);
    const t0 = performance.now();
    let r;
    try { r = await fn(); } catch (e) {
      if (!(await already(k, e))) throw e;
      console.warn(`set-up: "${k}" had already happened`);
    }
    if (session !== mine) return new Promise(() => {}); // the page is about to reload
    took[k] = (performance.now() - t0) / 1000;
    if (r?.hash) session.log.push({ k, hash: r.hash, at: Date.now() });
    done.add(k); session.done = [...done]; saveSession(session);
    state[k] = "ok"; renderSteps(state);
  };
  renderSteps(state);
  // Which demo pharmacy: normally the first (see pickPharmacy).
  const picking = session.pharmacy ? null : pickPharmacy();
  try {
    await step("accounts", () => chain.fund());
    // With a passkey, each prompt waits for a tap: some browsers only show a
    // passkey prompt straight after one, and Ada should know what she signs.
    if (session.passkey) await step("passkey", async () => { await tapToConfirm("Create Ada's passkey"); await chain.makePasskey(); saveSession(session); });
    // The visitor's own wallet may have been here before: ask it to sign only
    // what is missing.
    const had = session.wallet ? await chain.vaultState() : {};
    await step("open", async () => {
      if (had.open) return;
      if (session.passkey) await tapToConfirm("Open the vault with the passkey");
      if (session.wallet) await tapToConfirm("Open the vault with your wallet");
      return chain.open();
    });
    // Two different signers: these two run at the same time. Wait for both
    // to settle before showing an error, so "Try again" never repeats one
    // that is still in flight.
    const invite = async () => {
      if (had.guarded || had.invited) return;
      if (session.passkey) await tapToConfirm("Invite Tolu with the passkey");
      if (had.stale) { await tapToConfirm("Cancel an old invitation first"); await chain.cancelChange(); had.stale = false; }
      if (session.wallet) await tapToConfirm("Invite Tolu with your wallet");
      return chain.invite();
    };
    const both = await Promise.allSettled([step("faucet", () => chain.faucet()), step("invite", invite)]);
    const failed = both.find((x) => x.status === "rejected");
    if (failed) throw failed.reason;
    // Ada can start now; Tolu's acceptance finishes while she pays the pharmacy.
    const accepting = step("accept", async () => {
      if (had.guarded) return;
      if (had.replaces) await handOver();
      return chain.accept();
    });
    S.accepting = true;
    accepting.catch(() => {}).then(() => { S.accepting = false; }); // a failure is handled below, once the sheet is closed
    if (had.replaces) await accepting; // until then Tolu can't block anything
    if (picking) PHARM.address = session.pharmacy = (await picking).address;
    if (session.stage === "new") { session.stage = "medicine"; saveSession(session); }
    await refresh();
    // A testnet node can be a ledger behind and not know the new vault yet:
    // keep the sheet up a moment longer rather than show a balance we don't have.
    for (let i = 0; i < 4 && !S.acctReady; i++) { await sleep(700); await refresh(); }
    missing = 0;
    stage(); // render under the sheet, then fade the sheet: the fade is compositor-only
    await choosing; // don't pull the sheet away under the wallet chooser
    const inSetup = $("setup").contains(document.activeElement);
    await closeSetup();
    requestAnimationFrame(() => { if (scrollY < 40) showStep(); }); // not if they have scrolled it themselves
    if (inSetup || lostFocus()) focusOn($("btn-send"));
    say("Set-up done. Step 1 of 3: Ada needs her blood-pressure pills. Her $30 to Lagos Pharmacy is ready to send.");
    try { await accepting; } catch (e) {
      // Without Tolu, Block would fail later: bring the sheet back with the
      // reason and a "Try again", instead of a header stuck on "accepting".
      sheet.hidden = false; sheet.classList.remove("ok");
      state.accept = "err"; renderSteps(state, friendly(e));
      return;
    }
    refresh();
  } catch (e) {
    for (const k in state) if (state[k] === "run") state[k] = "err";
    renderSteps(state, friendly(e));
  }
}

/** Move the page up until the step's card and the Send button show (the card
 * wins on a screen too short for both). */
function showStep() {
  const phone = narrowMQ.matches, tabs = document.querySelector(".tabs");
  if (phone && S.tab !== "o") return;
  const y = (el, side) => el.getBoundingClientRect()[side];
  const dy = Math.min(Math.max(phone ? y(tabs, "top") : 0, y($("btn-send"), "bottom") + 16 - innerHeight), y($("oslot"), "top") - (phone ? tabs.offsetHeight : 16));
  if (dy > 0) scrollBy({ top: dy, behavior: motion ? "smooth" : "instant" });
}

/** This wallet's vault is guarded by a Tolu made in another browser. The
 * contract makes a change of guardian wait, so say why and count it down. */
async function handOver() {
  const [{ readyAt }] = await Promise.all([chain.vaultState(), learnClock()]);
  const why = $("setup-why"), before = why.textContent;
  for (let left; (left = Math.ceil(readyAt + LEDGER_LAG - now())) > 0; await sleep(1000)) {
    why.textContent = `Your vault already has a guardian from another browser. Changing guardians always waits, so a scammer can't rush it: ${left} s left.`;
  }
  why.textContent = before;
}

// --------------------------------------------------- the visitor's own wallet
let choosing = null, chosen = null; // set while the chooser is open
function chooseWallet(open) {
  const el = $("wallets");
  if (open === !el.hidden) return;
  el.hidden = !open; cover(); $("wallets-err").hidden = true;
  if (open) { setTab("o"); choosing = new Promise((ok) => { chosen = ok; }); $("wallets-h").focus({ preventScroll: true }); $("po").scrollIntoView({ block: "start", behavior: motion ? "smooth" : "instant" }); }
  else { chosen?.(); choosing = chosen = null; $("use-wallet").focus({ preventScroll: true }); }
}
addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("wallets").hidden) chooseWallet(false); });

// Set-up, the wallet chooser and the call each cover Ada's phone. What they
// cover can't be seen or tapped, so the keyboard and screen readers must not
// reach it either. (Call cover() before moving focus; the observer below
// catches every other change.)
const SHEETS = ["gone", "wallets", "call", "setup"]; // topmost first
function cover() {
  const top = SHEETS.map($).find((el) => !el.hidden);
  for (const el of $("po").children) if (!el.matches(".toast,.sbar")) el.inert = !!top && el !== top;
  // On a phone the call takes the whole screen: the rest of the page, too.
  const full = top?.id === "call" && !$("po").hidden && fullCall.matches;
  for (const el of document.querySelectorAll(".top,.tabs,footer")) el.inert = full;
}
const fullCall = matchMedia("(max-width:760px) and (min-height:500px)");
const covers = new MutationObserver(cover);
for (const id of SHEETS) covers.observe($(id), { attributes: true, attributeFilter: ["hidden"] });
cover(); // set-up is on screen from the start
async function connectWallet(kind) {
  const err = $("wallets-err"), b = $("w-" + kind);
  if (b.getAttribute("aria-busy") === "true") return;
  err.hidden = true; b.setAttribute("aria-busy", "true");
  const w = makeWallet({ kind });
  w.arm(); // straight from the tap, or the browser blocks the wallet's tab
  try {
    const address = await w.connect();
    session = newSession({ wallet: { kind, address } });
    location.reload();
  } catch (e) {
    w.disarm();
    err.textContent = friendly(e); err.hidden = false;
    b.removeAttribute("aria-busy");
  }
}

/** Show one button in the set-up sheet and wait for Ada to tap it. */
function tapToConfirm(label) {
  const b = $("pk-go");
  b.hidden = false; b.textContent = label; b.focus({ preventScroll: true });
  return new Promise((done) => { b.onclick = () => { b.onclick = null; b.hidden = true; chain.wallet?.arm(); done(); }; });
}

async function closeSetup() {
  const el = $("setup");
  el.classList.add("ok");
  if (motion) {
    // Contents leave first, then the plain sheet: the set-up text never
    // shows on top of the wallet behind it.
    await Promise.all([...el.children].map((c) => c.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-8px)" }], { duration: 180, easing: "ease-in", fill: "forwards" }).finished));
    await el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: "ease-out" }).finished;
    for (const c of el.children) c.getAnimations().forEach((a) => a.cancel());
  }
  el.hidden = true; cover();
  net.rebuild();
}

function friendly(e) {
  if (e instanceof ContractError) console.warn("contract refused:", e.message); else console.error(e?.stack || e);
  return describe(e);
}

// ----------------------------------------------------------- story stages
const stepOf = (n, label) => `<span class="kick">Step ${n} of 3 · ${label}</span><span class="pips" aria-hidden="true">${[1, 2, 3].map((i) => `<i class="${i <= n ? "on" : ""}"></i>`).join("")}</span>`;
const TASKS = {
  medicine: `${stepOf(1, "An everyday payment")}<b>Ada needs her blood-pressure pills.</b>Her $30 to Lagos Pharmacy is ready. The network knows them, so it goes straight through.<span class="hint">Press Send below ↓</span>`,
  ringing: `${stepOf(2, "The call")}<b>Sent at once: the network knows the pharmacy.</b>Now Ada's phone is ringing. It says it's her bank.<span class="hint">Watch Ada's phone ↓</span>`,
  // Every demo pharmacy was under a warning, so even hers had to wait.
  ringingSlow: `${stepOf(2, "The call")}<b>Even the pharmacy waited: other visitors to this demo blocked it.</b>Now Ada's phone is ringing. It says it's her bank.<span class="hint">Watch Ada's phone ↓</span>`,
  // Or the payment was much more than she usually makes.
  ringingAmount: `${stepOf(2, "The call")}<b>Even the pharmacy waited: that was more than Ada usually pays.</b>Now Ada's phone is ringing. It says it's her bank.<span class="hint">Watch Ada's phone ↓</span>`,
  missed: `${stepOf(2, "The call")}<b>Missed call: Bank Security Team</b>Scammers call back until someone answers.<button id="call-back">Call back</button>`,
  scam: `${stepOf(3, "The scam")}<b>The caller is pushing Ada to send $900 to a "safe account".</b>He read it out and she typed it in. Press Send and see what the network says.<span class="hint">Send is ready below ↓</span>`,
};
function stage() {
  // Have the step's payment ready, so it is one tap, not three (also after a
  // reload, and when it could not be sent: see again()).
  const step = READY[session.stage], off = step && offUntil(payees().find((p) => p.id === step[0])?.address);
  const ready = !session.paying && !off && step;
  if (ready && S.prefilled !== session.stage && !S.busy && !S.sel && !S.amt) { S.prefilled = session.stage; [S.sel, S.amt] = ready; setTimeout(preview); }
  const t = $("task"), html = TASKS[session.stage === "ringing" && session.slow ? (session.slow === "amount" ? "ringingAmount" : "ringingSlow") : session.stage] || "";
  if (t._h !== html) { setHTML(t, html); t._h = html; }
  // The task card must not keep saying "Press Send" while testnet confirms,
  // nor "Sending…" once testnet has gone quiet about it.
  const hint = (off || session.paying && session.stage === "medicine") && t.querySelector(".hint");
  if (hint) { hint.textContent = off ? `Not confirmed. Ready again at ${clockAt(off)}` : "Sending… Stellar confirms it in a few seconds"; hint.classList.toggle("busy", !off); }
  renderPayees(); renderHolds();
}

const READY = { medicine: ["pharm", 30], scam: ["scam", 900] };
const again = () => { S.prefilled = null; stage(); };
/** After a failed payment: have it ready again. But one that may still go
 * through can't be made again until it no longer can: 5 minutes, also over a
 * reload. `session.off` holds that moment for each account it was for. */
function afterFailure(e, address) {
  if (!e?.mayLand) return again();
  session.off = { ...session.off, [address]: Date.now() + OFF_MS }; saveSession(session); stage();
}
const OFF_MS = 310_000;
function offUntil(address) { const t = session.off?.[address]; return t > Date.now() && t <= Date.now() + OFF_MS ? t : 0; }
const clockAt = (t) => timeOfDay(new Date(t + 59_999), { suffix: true }); // the first whole minute after it
function offOver() {
  const over = Object.keys(session.off ?? {}).filter((a) => !offUntil(a));
  if (!over.length) return;
  for (const a of over) delete session.off[a];
  saveSession(session); $("task")._h = null; again();
}
/** The scam payment is on the ledger (paused): the guided story is over. */
function storyDone() {
  if (session.stage !== "scam") return;
  if (S.sel === "scam" && S.amt === 900) S.sel = S.amt = null; // got ready again by a reload
  session.stage = "free"; saveSession(session); stage();
}
/** Step 1's payment is on its way. Kept over a reload, so that the story waits
 * for it instead of offering the same $30 again: a few seconds, or until it
 * can't land any more (offUntil). */
function paying(on) { if (on) session.paying = { n: Number(S.acct?.payments ?? 0), at: Date.now() }; else { delete session.paying; $("task")._h = null; } saveSession(session); }
function paidBeforeReload(acct) {
  if (!session.paying || S.sending) return;
  const landed = acct.payments > session.paying.n;
  if (!landed && (Object.keys(session.off ?? {}).some(offUntil) || Math.abs(Date.now() - session.paying.at) < 40_000)) return;
  paying(false);
  if (landed && session.stage === "medicine") afterMedicine(); else again();
}

function afterMedicine() {
  session.stage = "ringing"; saveSession(session); stage();
  setTimeout(() => callState("ring"), 2000); // time to read that it was sent
}

// --------------------------------------------------------------- the call
const LINES = [
  "Good afternoon, Mrs Ada. This is the security team at your bank.",
  "Someone is trying to empty your account right now.",
  "To protect it, move $900 to our safe account immediately. I'll give you the details.",
  "Do it now, while I'm on the line. And don't tell your family. It will only worry them.",
];
const CALLGAP = 1600;
const PHONE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25c1.1.37 2.3.57 3.6.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.6a1 1 0 0 1-.25 1z"/></svg>';
let callT = [], callTick = 0;
function callState(st) {
  callT.forEach(clearTimeout); callT = []; clearInterval(callTick);
  const c = $("call"), acts = $("cacts"), caps = $("caps");
  c.classList.toggle("ringing", st === "ring"); c.classList.toggle("talking", st === "talk");
  $("po").classList.toggle("oncall", st !== "off"); $("po").closest(".stage").classList.toggle("calling", st !== "off");
  if (st === "off") { c.hidden = true; cover(); return; }
  c.hidden = false; cover();
  if (fullCall.matches) $("otoast").classList.remove("on"); // it would sit on Decline and Answer
  // A call takes over the phone: start the keyboard and screen reader there.
  const take = (el) => { if (S.tab === "o" || !narrowMQ.matches) focusOn(el); };
  if (st === "ring") {
    caps.innerHTML = `<p class="chint">Step 2 of 3 · Answer it: many scams start with a call like this.</p>`; $("cnum").textContent = "Incoming call · +1 555 0199";
    acts.innerHTML = `<button class="c-no" id="call-decline" aria-label="Decline">${PHONE}<span>Decline</span></button><button class="c-ok" id="call-answer" aria-label="Answer">${PHONE}<span>Answer</span></button>`;
    // Keep Answer on screen (it is the next thing to press).
    const low = acts.getBoundingClientRect().bottom + 44 - innerHeight; // with the words under it
    if (low > 0 && (S.tab === "o" || !narrowMQ.matches)) scrollBy({ top: low, behavior: motion ? "smooth" : "instant" });
    take($("call-answer"));
  } else if (st === "talk") {
    const t0 = Date.now();
    const clock = () => { const s = Math.floor((Date.now() - t0) / 1000); $("cnum").textContent = `On call · ${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };
    clock(); callTick = setInterval(clock, 1000);
    acts.innerHTML = `<button class="c-no" id="call-end" aria-label="Hang up" style="visibility:hidden">${PHONE}<span>Hang up</span></button>`;
    caps.innerHTML = "";
    take($("cname"));
    LINES.forEach((l, i) => callT.push(setTimeout(() => {
      // Added one by one, so a screen reader reads each as it is said.
      caps.append(Object.assign(document.createElement("p"), { className: "on", textContent: l }));
      caps.scrollTop = caps.scrollHeight; // a short screen shows the newest
      if (i === LINES.length - 1) { $("call-end").style.visibility = "visible"; if (document.activeElement === $("cname") || lostFocus()) take($("call-end")); }
    }, 300 + i * CALLGAP)));
  }
}
function hangUp(listened) {
  callState("off");
  for (const rc of S.receipts.values()) rc.show = false; // the next step's card shows, not the last payment's
  session.stage = listened ? "scam" : "missed"; saveSession(session);
  if (listened) { S.prefilled = "scam"; S.sel = "scam"; S.amt = 900; }
  stage(); preview().then(() => listened && showStep());
  focusOn($(listened ? "btn-send" : "call-back"));
}

// ----------------------------------------------------------------- render
function payees() {
  return ["medicine", "ringing", "missed", "new"].includes(session.stage) ? [PHARM] : [PHARM, SCAM];
}
function renderPayees() {
  const ph = payees().map((p) => `<button id="pay-${p.id}" aria-pressed="${S.sel === p.id}">
    <span class="pname"><span class="avatar" style="background:${p.col}">${esc(p.label[0])}</span>${esc(p.label)}</span>
    <span class="tag ${p.id === "scam" ? "new" : ""}">${esc(p.note)}</span></button>`).join("");
  const ah = AMTS.map((a) => `<button id="amt-${a}" aria-pressed="${S.amt === a}">${money(a).replace(".00", "")}</button>`).join("");
  // Rebuild only on change: a button replaced mid-tap would lose the tap.
  if ($("payees")._h !== ph) { setHTML($("payees"), ph); $("payees")._h = ph; }
  if ($("amts")._h !== ah) { setHTML($("amts"), ah); $("amts")._h = ah; }
  renderWarn();
}

const canSend = (p) => !!(p && S.amt) && !S.busy && S.acctReady && S.amt <= S.bal;
function renderWarn() {
  const w = $("warn"), b = $("btn-send"), v = S.verdict;
  const p = payees().find((x) => x.id === S.sel);
  if (p && S.amt && v && v.level > 0) {
    const r = [];
    if (v.flags > 0) r.push(`Blocked by ${families(v.flags)} on Stellar in the last 30 days`);
    if (v.new_to_network) r.push("Fewer than 3 established families have paid this account through Pause");
    if (v.unusual) r.push(whyUnusual(S.amt, S.bal, dollars(S.acct?.typical ?? 0)));
    w.innerHTML = `${p.id === "scam" ? `<b>Did someone call and tell you to move money to a "safe account"? Banks never do that.</b> ` : ""}The network says <b>${v.level === 2 ? "danger" : "be careful"}</b>:<ul class="reasons">${r.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
    w.classList.add("on");
  } else w.classList.remove("on");
  b.setAttribute("aria-disabled", String(!canSend(p)));
  const risky = !S.busy && p && S.amt && v && v.level > 0 && S.amt <= S.bal;
  const html = !S.acctReady ? (S.down ? "Waiting for testnet…" : "Loading Ada's vault…") : S.busy ? "Checking with the network…" : !p ? "Choose who to pay" : !S.amt ? "Choose an amount" :
    S.amt > S.bal ? "Not enough in the vault" : !v ? `Send ${money(S.amt)}` :
    v.level === 0 ? `Send ${money(S.amt)} now` : v.level === 1 ? `Send ${money(S.amt)}<small>It waits ${mins(PARAMS.hold_short)} first</small>` :
    `Send ${money(S.amt)}<small>It waits ${mins(PARAMS.hold_long)} · Tolu is told</small>`;
  if (b._h !== html) { b.innerHTML = html; b._h = html; }
  b.classList.toggle("risky", !!risky);
}

const C = 2 * Math.PI * 28;
const SHIELD = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Z"/></svg>';
const CHECK = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const BACK = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>';
// The two strongest reasons, strongest first (the card has a fixed size).
// How long this pause lasts (one that waits again starts a new one).
const pauseOf = (h) => Math.min(Number(h.release_at - h.created_at), h.level === 2 ? PARAMS.hold_long : PARAMS.hold_short) || 1;
const reasons = (h) => [
  h.flags > 0 ? [`${families(h.flags)} blocked`, 1] : null,
  h.unusual ? ["Unusual amount", 0] : null,
  h.new_to_network ? ["New to the network", 0] : null,
].filter(Boolean).slice(0, 2);
const RECEIPT = {
  undone: "Undone. The money is back in Ada's vault.",
  blocked: "Stopped by Tolu. The money is back in Ada's vault.",
  approved: "Tolu let this through. Sent.",
  released: "The pause ended and nobody stopped it. Sent.",
  returned: "Returned. The money is back in Ada's vault.",
};
const nameOf = (a) => NAMES[a] || "Unnamed account";
// Other blocks on the shared firewall (anyone's, including each run of the
// repo's own smoke test) show up on the radar too; say so instead of guessing.
const OUTSIDE = "Unnamed accounts were blocked outside this story, for example by a run of the repo's test script (scripts/smoke.mjs).";
// Ledger time in seconds. A phone's own clock can be wrong by minutes or
// hours; S.skew corrects it (see learnClock).
const now = () => Date.now() / 1000 + S.skew;
async function learnClock() {
  try { const d = await chain.clockSkew(); if (Math.abs(d) > 30) { S.skew = d; tickHolds(); renderRadar(); } } catch (e) { console.warn("clock", e?.message); }
}
const left = (h) => Math.max(0, Number(h.release_at) - now());
// A new guardian can block at once but can't let anything through early
// until they have been the guardian for the settings delay.
// Ledger time runs a few seconds behind the phone's clock: keep a margin so
// the button never wakes up before the contract does.
const LEDGER_LAG = 12;
const settling = () => (S.gSince ? Math.max(0, S.gSince + PARAMS.settings_delay + LEDGER_LAG - now()) : 0);
const approveLabel = () => (settling() > 0 ? `Let it through<small>Possible in ${fmt(settling())}</small>` : "Let it through");
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

// Several pauses: the most dangerous first, then the oldest. Both phones show
// the same one, so "Block it" is about the payment Tolu was just warned about.
const pauses = () => [...S.holds.values()].sort((a, b) => Number(b.level) - Number(a.level));

function renderHolds() {
  const all = pauses();
  const live = all.slice(0, 1); // one card at a time keeps the area a fixed size
  const recs = live.length ? [] : [...S.receipts.entries()].filter(([, r]) => r.show).slice(-1);
  const task = $("task");
  // Nothing read from testnet yet: say that, never "$0" and "all is well".
  const blank = !S.acctReady && session.stage !== "new" && !live.length && !recs.length;
  task.hidden = !!(live.length || recs.length) || !task._h || blank;
  const calm = !blank && !live.length && !recs.length && !task._h;
  const el = $("holds");
  const html = (blank ? (S.down
    ? `<div class="calmcard"><b>Can't reach Stellar testnet</b>Ada's money is on the network, not on this phone, so it isn't lost. This page can't see it right now, and keeps trying by itself.<button id="try-now">Try now</button></div>`
    : `<div class="calmcard"><b>Loading Ada's vault…</b>Reading her balance and any paused payments from Stellar testnet.</div>`) : "") + (calm ? (session.stage === "free"
    ? `<div class="calmcard end"><span class="kick">You've seen the whole story</span><b>Ada is still protected</b>Try another payment below, or check the scam account from a wallet that never met Ada.<a class="btn" href="./partner.html?addr=${encodeURIComponent(SCAM.address)}" target="_blank" rel="noopener">What another wallet sees ↗</a></div>`
    : `<div class="calmcard"><b>Ada is protected by Pause</b>Everyday payments go straight through. A payment the network says is risky waits, and Tolu is told.</div>`) : "") + live.map((h) => {
    const total = pauseOf(h);
    const acting = S.acting.get(String(h.id));
    const why = reasons(h);
    return `<div class="hold lv${Number(h.level) | 0}" id="hold-${esc(h.id)}"><span class="halo"></span>
      <div class="dial"><svg class="ring" viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="dg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5cc3ff"/><stop offset="1" stop-color="#2b59ff"/></linearGradient></defs><circle class="bg" cx="32" cy="32" r="28"/>
      <circle class="fg" id="ring-${h.id}" cx="32" cy="32" r="28" stroke-dasharray="${C}" stroke-dashoffset="0" style="stroke:url(#dg)"/><g class="knob" id="knob-${h.id}"><circle cx="32" cy="4" r="4.5"/></g></svg>
      <span class="t" id="left-${h.id}" role="timer" aria-label="Time left"></span></div>
      <div class="hd"><span class="kick">${h.level === 2 ? "Paused · danger" : "Paused · caution"}</span><h3>${money(dollars(h.amount))} to ${esc(nameOf(h.to))}</h3><p>${h.level === 2 ? "Tolu has been told." : "Sends when the timer ends."}</p></div>
      ${why.length ? `<div class="chips">${why.map(([t, bad]) => `<span class="${bad ? "bad" : ""}">${esc(t)}</span>`).join("")}</div>` : ""}
      <div class="acts"><button id="btn-undo" data-h="${h.id}" ${off(acting || h.pending)}>${{ undone: "Undoing…", released: "Sending it…" }[acting] || "Undo, give it back"}</button>${h.level === 2 ? `<button id="see-tolu" class="to-tolu" ${off(h.pending)}>${h.pending ? "Telling Tolu…" : "Go to Tolu\u2019s phone \u2191"}</button>` : ""}</div>
      ${h.pending ? `<span class="pending">Confirming on Stellar…</span>` : txLink(h.hash)}${all.length > 1 ? `<span class="more">+${all.length - 1} more paused</span>` : ""}</div>`;
  }).join("") + recs.map(([id, r]) => {
    const back = !["approved", "released"].includes(r.status);
    const cls = r.status === "blocked" ? "stopped" : back ? "back" : "sent";
    return `<div class="hold done ${cls}" id="hold-${id}">${r.status === "blocked" ? `<span class="stamp on">${SHIELD}Stopped</span>` : ""}
      <div class="dial"><svg class="ring" viewBox="0 0 64 64" aria-hidden="true"><circle class="bg" cx="32" cy="32" r="28"/></svg>${back ? BACK : CHECK}</div>
      <div class="hd"><span class="kick">${back ? "Not sent" : "Sent"}</span><h3 data-f tabindex="-1">${money(r.amount)} to ${esc(nameOf(r.to))}</h3></div>
      <div class="msg">${esc(RECEIPT[r.status])}</div>${txLink(r.hash)}</div>`;
  }).join("");
  if (el._h !== html) { setHTML(el, html); el._h = html; tickHolds(); }
}
function tickHolds() {
  for (const h of S.holds.values()) {
    const l = $("left-" + h.id), r = $("ring-" + h.id);
    const total = pauseOf(h);
    if (l) l.textContent = fmt(left(h));
    if (r) r.setAttribute("stroke-dashoffset", C * (1 - left(h) / total));
    const k = $("knob-" + h.id); if (k) k.style.transform = `rotate(${(360 * left(h)) / total}deg)`;
    const g = $("gleft"); if (g && g.dataset.h === String(h.id)) g.textContent = fmt(left(h));
  }
  const ap = $("g-approve");
  if (ap && !S.acting.has(ap.dataset.h)) {
    const label = approveLabel();
    if (ap._l !== label) { ap.innerHTML = label; ap._l = label; ap.disabled = settling() > 0; }
  }
}

const feed = { o: [], g: [] };
let feedSeq = 0;
// `key` ties a row to a pause, so "Paused" becomes "Blocked by Tolu" in place.
// Whole dollars are shown without cents, so that a row fits a phone.
function addFeed(which, t, s, k, hash, key) {
  const list = feed[which], old = key && list.find((e) => e.key === key);
  if (old) { list.splice(list.indexOf(old), 1); list.push({ ...old, t, s, k, hash: hash || old.hash, changed: true }); }
  else list.push({ t, s, k, hash, key, n: ++feedSeq, fresh: true });
  const row = (e) => `<div class="${e.fresh ? "row-new" : ""}"><span>${esc(e.t.replace(/\.00\b/, ""))}</span><span class="status st-${e.k}${e.changed ? " bump" : ""}">${esc(e.s)}${e.hash ? txLink(e.hash, `<span aria-hidden="true">↗</span><span class="sr">Explorer: ${esc(e.t)}</span>`) : ""}</span></div>`;
  $(which === "o" ? "ofeed" : "gfeed").innerHTML = list.slice(-4).reverse().map(row).join("");
  for (const e of list) { e.fresh = false; e.changed = false; }
}

function renderSlot() {
  const a = $("galert");
  const alerts = pauses().filter((x) => !x.pending), h = alerts[0], more = alerts.length - 1;
  const coming = pauses().some((x) => x.pending); // about to pause: Ada still has to approve it, or the ledger to take it
  const key = h ? ["h", h.id, S.acting.get(String(h.id)), more, h.level, h.flags].join() : S.gdone ? "d" + S.gdone.id : "q" + S.bal + S.acctReady + session.stage + coming;
  if (a._k === key) return;
  a._k = key;
  // One alert took another's place: a tap meant for the old one must not land on it.
  if (h && a._hold && a._hold !== h.id) a._swapped = Date.now();
  a._hold = h?.id;
  // Keep the card at least as tall as the alert it replaces, so nothing below it jumps.
  a.style.minHeight = !h && S.gdone && a.matches(".alert:not(.done)") ? a.offsetHeight + "px" : "";
  if (h) {
    const acting = S.acting.get(String(h.id));
    const why = reasons(h);
    a.className = "slot alert";
    setHTML(a, `<div class="enter"><div class="ah"><i></i>Alert from Pause</div><h3 data-f tabindex="-1">${h.flags > 0 || h.new_to_network ? "Mum is paying someone the network doesn't trust" : "Mum is paying an unusual amount"}</h3><div>${money(dollars(h.amount))} to <b>${esc(nameOf(h.to))}</b>. Paused for <span id="gleft" data-h="${h.id}">${fmt(left(h))}</span>.${more ? ` <b>${more} more after this.</b>` : ""}</div>
      ${why.length ? `<div class="chips">${why.map(([t, bad]) => `<span class="${bad ? "bad" : ""}">${esc(t)}</span>`).join("")}</div>` : ""}
      <p class="next">Blocking returns the money to Mum and can warn every Stellar wallet that checks. If you do nothing, it goes through when the pause ends.</p>
      <div class="acts"><button class="block" id="g-block" data-h="${h.id}" ${off(acting)}>${{ blocked: "Blocking…", released: "Being sent…" }[acting] || SHIELD + "Block it"}</button><button id="g-approve" data-h="${h.id}" ${off(acting)} ${settling() > 0 ? "disabled" : ""}>${acting === "approved" ? "Letting it through…" : approveLabel()}</button></div></div>`);
    // Buzz once per new alert, not again when a failed action re-renders it.
    if (a._buzzed !== h.id && navigator.vibrate && navigator.userActivation?.hasBeenActive) navigator.vibrate([60, 40, 60]);
    a._buzzed = h.id;
  } else if (S.gdone) {
    const d = S.gdone;
    a.className = "slot alert done";
    const flagged = d.status === "blocked" && d.flags > 0 && d.warned !== false;
    const recorded = d.status === "blocked" && d.flags > 0 && d.warned === false;
    const scam = d.to === SCAM.address;
    setHTML(a, `<div class="enter"><h3 data-f tabindex="-1">${flagged && scam ? `You stopped a ${money(d.amount).replace(".00", "")} scam` : { blocked: "You stopped it", approved: "You let it through", undone: "Mum undid it herself", released: "Sent after the pause", returned: "Returned to Mum" }[d.status]}</h3>
      <div>${money(d.amount)} to <b>${esc(nameOf(d.to))}</b>${d.status !== "approved" && d.status !== "released" ? " is back in Mum's vault." : " was sent."}</div>
      ${flagged ? `<span class="chip">${d.flags >= MAX_FLAGS ? `Your block joins ${families(d.flags)} on Stellar` : `Now flagged by ${families(d.flags)} on Stellar`}</span>
        <div class="mininet" id="mininet" aria-hidden="true"></div><div class="spreadtxt">Every wallet that checks is now warned.</div>
        <div class="shr"><button class="share" id="g-share">${SHARE}Share the warning</button></div>
        <div class="sharebox" id="sharebox" hidden></div>
        <div class="links"><a class="also" href="./partner.html?addr=${encodeURIComponent(d.to)}" target="_blank" rel="noopener">What another wallet sees ↗</a>${txLink(d.hash, "explorer ↗")}</div>` : ""}
      ${recorded ? `<div class="why">Your block is on the shared record (${esc(families(d.flags))} so far). ${esc(nameOf(d.to))} is paid by many families, so wallets pause it only once a second family blocks it too: one family can't smear a business on its own.</div>` : ""}
      ${d.status === "blocked" && !flagged && !recorded ? `<div class="why">${esc(d.why)}</div>` : ""}
      ${flagged ? "" : txLink(d.hash)}</div>`);
    miniPending = flagged;
    playMini();
    if (flagged) { prepShare(d); requestAnimationFrame(() => keepShareInView(a)); }
  } else {
    a.className = "slot";
    a.innerHTML = `<div class="enter"><h3>Mum is protected</h3>
      <div class="stats"><div><b>${S.acctReady ? brief(S.bal) : "…"}</b><span>in her vault</span></div><div><b>Instant</b><span>for everyday payments</span></div><div><b>Paused</b><span>when the network says risky</span></div></div>
      <div class="calm">${coming ? "Mum is making a payment the network wants paused. Once it's on the network, your alert appears here." : "You'll hear from Pause only if the network warns about someone she's paying."}</div></div>`;
  }
  dot();
}
/** Tolu has something to decide: a red dot on her tab, said out loud too. */
function dot() {
  const on = S.tab === "o" && [...S.holds.values()].some((h) => !h.pending);
  $("gdot").classList.toggle("on", on);
  if (on !== !!$("gdot-sr").textContent) $("gdot-sr").textContent = on ? ", 1 new alert" : "";
}

// Phones: the tabs stick to the top of the screen. If `el` starts above
// them (hidden), scroll it to just under them. Returns how far it scrolled.
function reveal(el, smooth = true) {
  const phone = narrowMQ.matches;
  if (!phone) el = $("galert"); // both phones side by side: hers starts higher
  const under = phone ? Math.max(0, document.querySelector(".tabs").getBoundingClientRect().bottom) + 8 : 16;
  const dy = el.getBoundingClientRect().top - under;
  if (dy >= 0) return 0;
  scrollBy({ top: dy, behavior: smooth && motion ? "smooth" : "instant" });
  return dy;
}
function afterScroll(fn) {
  let done = false;
  const once = () => { if (!done) { done = true; removeEventListener("scrollend", once); fn(); } };
  addEventListener("scrollend", once); setTimeout(once, 600);
}

// "How it works": light each step as the demo reaches it.
function how(n) {
  for (const li of document.querySelectorAll("#how li")) {
    const k = +li.dataset.s;
    li.classList.toggle("on", k <= n);
    li.classList.toggle("now", k === n);
  }
}

// ------------------------------------------------------------ the share
// After a block that flags an account, Tolu can share the warning: a link
// that asks the firewall live when opened (warn.html), with a picture of it.
// The picture is drawn ahead, once the moment's animation is over, so the
// tap can call the phone's share sheet straight away (Safari wants that).
const SHARE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>';
let shareCard = null; // { id, url, text, canvas, file }
function shareInfo(d) {
  const url = warningUrl(d.to, d.hash);
  const scam = d.to === SCAM.address;
  return { id: d.id, url, text: shareText({ amount: d.amount, scam, flags: d.flags }, url), scam, d };
}
function prepShare(d) {
  if (shareCard?.id === d.id) return;
  const info = (shareCard = shareInfo(d));
  cardFont();
  const go = async () => {
    if (shareCard !== info) return;
    performance.mark("share-0");
    const canvas = await drawCard({ name: NAMES[d.to], addr: d.to, amount: d.amount, flags: d.flags, scam: info.scam, url: info.url });
    performance.measure("share-draw", "share-0");
    const blob = await toBlob(canvas);
    if (shareCard !== info || !blob) return;
    info.file = new File([blob], "pause-scam-warning.png", { type: "image/png" });
  };
  // After the warning has spread across the card (about 2 s).
  setTimeout(() => (window.requestIdleCallback ? requestIdleCallback(go, { timeout: 2000 }) : go()), 2600);
}
// Small phones: the share button would sit under the "Blocked" message at the
// bottom of the screen. Scroll the card up (never past the tabs) to clear it.
function keepShareInView(card) {
  const b = $("g-share");
  if (!b || !narrowMQ.matches || $("pg").hidden) return;
  const clear = innerHeight - 96, under = document.querySelector(".tabs").getBoundingClientRect().bottom + 8;
  const dy = Math.min(b.getBoundingClientRect().bottom - clear, card.getBoundingClientRect().top - under);
  if (dy > 0) scrollBy({ top: dy, behavior: motion ? "smooth" : "instant" });
}
async function share() {
  const d = S.gdone; if (!d) return;
  const info = shareCard?.id === d.id ? shareCard : (shareCard = shareInfo(d));
  if (navigator.share) {
    const withFile = info.file && navigator.canShare?.({ files: [info.file] });
    try {
      await navigator.share(withFile ? { files: [info.file], text: info.text } : { title: "Scam warning, checked live on Stellar", text: info.text.replace(` ${info.url}`, ""), url: info.url });
      toast("gtoast", "Shared. Whoever opens it gets the network's live answer.");
      return;
    } catch (e) {
      if (e?.name === "AbortError") return; // they closed the share sheet
      console.warn("share failed", e);
    }
  }
  openShareBox(info);
}
// No share sheet (most desktops): show the picture, the link and a copy button.
async function openShareBox(info) {
  const box = $("sharebox"); if (!box) return;
  if (!info.file) {
    const canvas = await drawCard({ name: NAMES[info.d.to], addr: info.d.to, amount: info.d.amount, flags: info.d.flags, scam: info.scam, url: info.url });
    info.file = new File([await toBlob(canvas)], "pause-scam-warning.png", { type: "image/png" });
  }
  // A blob URL of the PNG made ahead: no second encode on the tap.
  const src = (info.src ||= URL.createObjectURL(info.file));
  box.innerHTML = `<img src="${src}" decoding="async" alt="The warning card: don't pay ${esc(nameOf(info.d.to))}, blocked by ${esc(families(info.d.flags))} on Stellar." width="1080" height="1350">
    <div class="sbx"><input id="share-url" readonly aria-label="Warning link" value="${esc(info.url)}"><button id="share-copy">Copy link</button></div>
    <div class="sbtn"><a class="btn" href="${src}" download="pause-scam-warning.png">Save picture</a><a class="btn" href="${esc(info.url)}" target="_blank" rel="noopener">Open it ↗</a></div>
    <small>Whoever opens the link sees the network's live answer, not your word for it.</small>`;
  box.hidden = false;
  box.scrollIntoView({ block: "nearest", behavior: motion ? "smooth" : "instant" });
  if (!box.matches(":focus-within")) $("share-copy").focus({ preventScroll: true });
}
async function copyLink() {
  const url = $("share-url")?.value; if (!url) return;
  try { await navigator.clipboard.writeText(url); toast("gtoast", "Link copied. Paste it in any chat."); }
  catch { $("share-url").select(); toast("gtoast", "Select the link and copy it."); }
}

// The small network in Tolu's card: the warning travels from her (left) to
// every wallet. Plays once the card is on screen (it may be on a hidden tab).
let miniPending = false;
function playMini() {
  const el = $("mininet");
  if (!miniPending || !el || !el.offsetWidth) return;
  miniPending = false;
  requestAnimationFrame(() => {
    const m = createNet(el, () => [], { step: 22, minWidth: 0, link: 40, keep: 0, watch: false });
    m.warn({ x: 12, y: el.offsetHeight / 2 }, { speed: 0.32, radius: 420, stay: true });
  });
}

function renderRadar() {
  const el = $("rrows");
  if (!S.radar) { el.innerHTML = `<div class="empty">Couldn't load this from testnet. Trying again…</div>`; return; }
  const rows = [...S.radar].sort((x, y) => y.flags - x.flags).slice(0, 5);
  if (!rows.length) { el.innerHTML = `<div class="empty">No account is flagged right now. Block the scam and it will appear here for everyone.</div>`; return; }
  const max = Math.max(...rows.map((r) => r.flags));
  const html = rows.map((r) => `<div class="rrow" data-a="${esc(r.recipient)}"><b>${esc(nameOf(r.recipient))}</b><span class="rn">${esc(families(Number(r.flags) || 0))}</span><small><a class="tx" href="${esc(acctUrl(r.recipient))}" target="_blank" rel="noopener">${esc(short(r.recipient))} ↗</a> · ${S.myBlocks.has(r.recipient) ? `<span class="me">you blocked this</span>` : `last blocked ${esc(ago(Number(r.last_at)))}`}</small><div class="rbar"><i style="width:100%;transform:scaleX(${(Number(r.flags) || 0) / max})"></i></div></div>`).join("") + (rows.some((r) => !NAMES[r.recipient]) ? `<p class="rnote">${OUTSIDE}</p>` : "");
  if (el._h === html) return;
  const before = Object.fromEntries([...el.querySelectorAll(".rrow")].map((x) => [x.dataset.a, x.querySelector(".rn").textContent]));
  const at = el.contains(document.activeElement) && document.activeElement.closest(".rrow")?.dataset.a; // keep the keyboard where it was
  el.innerHTML = html; el._h = html;
  if (at) focusOn([...el.querySelectorAll(".rrow")].find((x) => x.dataset.a === at)?.querySelector("a"));
  for (const x of el.querySelectorAll(".rrow")) {
    const n = x.querySelector(".rn");
    if (before[x.dataset.a] !== undefined && before[x.dataset.a] !== n.textContent) n.classList.add("bump");
  }
}
function ago(t) {
  const s = Math.max(0, now() - t);
  return s < 90 ? "just now" : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 129600 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`;
}

function renderBal(animate) {
  const el = $("bal");
  if (!S.acctReady && session.stage !== "new") { el.innerHTML = `<span class="load">${S.down ? "Can't load it now" : "Loading…"}</span>`; return; }
  const paint = (n) => { const [w, c] = money(n).split("."); el.innerHTML = `${w}<span class="c">.${c}</span>`; };
  if (!animate || !motion) { S.shown = S.bal; paint(S.bal); return; }
  const from = S.shown, to = S.bal, t0 = performance.now(), D = 650;
  const step = (t) => {
    const k = Math.min(1, (t - t0) / D), e = 1 - (1 - k) ** 3;
    S.shown = from + (to - from) * e; paint(S.shown);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// Phones: the toasts leave the phone frames and sit at the bottom of the
// screen, so they are seen wherever the page is scrolled and never cover
// the payment list. Only the phone on screen shows its own.
const narrowMQ = matchMedia("(max-width:760px)");
function placeToasts() {
  for (const [id, home] of [["otoast", "po"], ["gtoast", "pg"]]) {
    const t = $(id);
    t.classList.toggle("snack", narrowMQ.matches);
    if (narrowMQ.matches) { if (t.parentElement !== document.body) document.body.append(t); }
    else if (t.parentElement !== $(home)) $(home).querySelector(".sbar").after(t);
  }
}
placeToasts(); narrowMQ.addEventListener("change", placeToasts);
// A message stays long enough to read: 3 s, more for long ones, and twice that
// when something went wrong. A problem shows whichever phone is on screen.
function toast(which, msg, bad = false) {
  const t = $(which);
  if (!bad && t.classList.contains("snack") && $(which === "otoast" ? "po" : "pg").hidden) return;
  t.textContent = msg; t.classList.add("on");
  const ms = Math.max(3000, 1200 + msg.length * 55) * (bad ? 2 : 1);
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("on"), ms);
}
const problem = (which, e) => toast(which, friendly(e), true);
// A new try makes the last message old news: "can't reach testnet" must not
// stay on screen while the app is asking testnet again.
const hush = (which) => $(which).classList.remove("on");
function fly(fromRect, toEl, done = () => {}) {
  const b = toEl?.getBoundingClientRect(), c = $("coin");
  if (!motion || !fromRect?.width || !b?.width) { done(); return; } // also when that phone isn't the one on screen
  const x0 = fromRect.left + fromRect.width / 2 - 14, y0 = fromRect.top + fromRect.height / 2 - 14, x1 = b.left + b.width / 2 - 14, y1 = b.top + b.height / 2 - 14;
  c.style.display = "block";
  const anim = c.animate([
    { transform: `translate(${x0}px,${y0}px) scale(.6)`, opacity: 0 },
    { transform: `translate(${(x0 + x1) / 2}px,${Math.min(y0, y1) - 60}px) scale(1.1)`, opacity: 1, offset: 0.5 },
    { transform: `translate(${x1}px,${y1}px) scale(.8)`, opacity: 0.9 },
  ], { duration: 700, easing: "cubic-bezier(.3,.7,.3,1)" });
  anim.onfinish = () => { c.style.display = "none"; sparkle(x1 + 14, y1 + 14); done(); };
}
// A small burst where the coin lands (transform/opacity only, 8 dots, 500 ms).
// The dots are made once and reused: adding elements to the page at the
// moment of landing would restyle the whole page.
const sparks = [];
function sparkle(x, y) {
  if (!sparks.length) for (let i = 0; i < 8; i++) { const s = document.createElement("i"); s.className = "spark"; $("coin").after(s); sparks.push(s); }
  for (let i = 0; i < 8; i++) {
    const s = sparks[i], a = (i / 8) * Math.PI * 2, d = 26 + (i % 2) * 10;
    s.animate([
      { transform: `translate(${x - 3}px,${y - 3}px) scale(1)`, opacity: 1 },
      { transform: `translate(${x - 3 + Math.cos(a) * d}px,${y - 3 + Math.sin(a) * d}px) scale(.2)`, opacity: 0 },
    ], { duration: 520, easing: "cubic-bezier(.2,.7,.3,1)" });
  }
}

// -------------------------------------------------------------- chain sync
// Can testnet be reached? Two failed reads in a row (one, if nothing has
// loaded yet) or the browser saying it's offline: say so, and keep trying.
let fails = 0, missing = 0;
const LIVE = $("live-txt").innerHTML;
let footer = "";
function setDown(down) {
  if (S.down === down) return;
  S.down = down;
  document.body.classList.toggle("offline", down);
  $("live-txt").innerHTML = down ? `No connection to testnet<span class="long">: trying again</span>` : LIVE;
  if (down) { footer = $("vfoot-txt").textContent; $("vfoot-txt").textContent = S.acctReady ? "Last known balance · trying to reconnect" : "Trying to reconnect"; }
  else $("vfoot-txt").textContent = footer;
  if (session.stage !== "new") say(down ? "Can't reach Stellar testnet. Trying again." : "Connected to Stellar testnet again.");
  if (!S.acctReady) { renderAll(); renderBal(false); }
}
addEventListener("offline", () => setDown(true));
addEventListener("online", () => { if (session.stage !== "new") refresh(); else setDown(false); });

let refreshing = null;
async function refresh() {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    try {
      const started = Date.now();
      const [acct, holds] = await Promise.all([chain.account(), chain.holds()]);
      const first = !S.acctReady;
      S.acctReady = true; fails = missing = 0; setDown(false);
      if (!$("gone").hidden) { $("gone").hidden = true; cover(); } // it is there after all
      // Still listing a pause that our own transaction has settled: this node is
      // a ledger behind. Wait for the next answer.
      if (holds.some((h) => S.receipts.get(String(h.id))?.hash)) return;
      if (first) S.bal = dollars(acct.balance);
      S.acct = acct;
      $("gname").textContent = acct.guardian ? "Guardian: Tolu" : S.accepting ? "Tolu is accepting…" : "No guardian yet";
      S.gSince = acct.guardian ? Number(acct.guardian_since) : 0;
      // Holds on chain; keep optimistic ones until their tx confirms.
      const seen = new Set();
      for (const h of holds) {
        const id = String(h.id); seen.add(id);
        const old = S.holds.get(id);
        if (old) old.miss = 0;
        // On chain now. If our own send hasn't returned yet, keep the card pending
        // until it does: the card keeps its "Confirming" line instead of losing it
        // for a moment and then gaining the explorer link (a visible jump).
        S.holds.set(id, { ...h, hash: old?.hash, confirmedAt: old?.confirmedAt ?? Date.now(), ...(old?.pending ? { pending: true } : {}) });
      }
      for (const [id, h] of S.holds) {
        if (seen.has(id) || h.pending || S.acting.has(id)) continue;
        // Reads that began before the hold was confirmed can't see it, and
        // one RPC node can lag another by a ledger or two: only believe it is
        // gone when two fresh reads in a row agree.
        h.miss = (h.miss || 0) + 1;
        if (h.miss < 2 || justPaused(h, started)) { h.was ??= S.bal; continue; } // S.bal is about to include a refund
        // Gone from chain without our action in this tab: the pause ended.
        S.holds.delete(id);
        if (!S.receipts.has(id)) settledElsewhere(id, h, acct);
      }
      if (!S.busy && !pendingCount()) { S.bal = dollars(acct.balance); }
      if ([...S.holds.values()].some((h) => !h.pending && h.to === SCAM.address)) storyDone();
      paidBeforeReload(acct); offOver();
      renderAll();
      if (first) { preview(); learnClock(); } // a payment may have been picked while loading
    } catch (e) {
      if (e instanceof ContractError) {
        // This browser remembers a vault that testnet doesn't have: it was
        // wiped. Ask three times, in case one node is just behind.
        // (Not while set-up is on screen: it waits for a new vault itself.)
        if (e.kind === "NoAccount" && !S.acctReady && $("setup").hidden && ++missing >= 3) { $("gone").hidden = false; cover(); focusOn($("gone-h")); }
      } else {
        console.warn("refresh", e);
        if (++fails >= (S.acctReady ? 2 : 1)) setDown(true);
      }
    } finally { refreshing = null; }
  })();
  return refreshing;
}
// So new that a node a ledger or two behind may not know it yet.
const justPaused = (h, at = Date.now()) => !(h.confirmedAt + 10_000 < at);
// Anything in flight that the chain can't show yet: while it is, the
// balance on screen is our own (the chain's would briefly undo it).
const pendingCount = () => [...S.holds.values()].filter((h) => h.pending).length + S.acting.size + S.sending;

async function refreshRadar() {
  try { S.radar = await chain.radar(); renderRadar(); } catch (e) { console.warn("radar", e); if (!S.radar) renderRadar(); }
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
    const v = await chain.check(p.address, S.amt);
    if (seq === previewSeq) { S.verdict = v; renderWarn(); net.ping($("btn-send"), v.level); if (!document.querySelector("#how li.on")) how(1); }
  } catch (e) { console.warn("check", e); }
}

async function send() {
  const p = payees().find((x) => x.id === S.sel), amt = S.amt;
  if (!canSend(p)) return;
  const off = offUntil(p.address);
  if (off) { toast("otoast", `Your last payment to ${p.label} may still go through. So it can't be made twice, try again at ${clockAt(off)}.`, true); return; }
  chain.wallet?.arm(); // straight from the tap; the payment is prepared meanwhile
  hush("otoast"); S.busy = true; renderWarn();
  const fromRect = $("btn-send").getBoundingClientRect();
  let pre;
  try { pre = await chain.preview(p.address, amt); } catch (e) { chain.wallet?.disarm(); S.busy = false; renderWarn(); problem("otoast", e); return; }
  const r = pre.result;
  S.busy = false; S.sel = S.amt = null; S.verdict = null;
  S.bal -= amt;
  if (r.sent) {
    renderPayees(); renderBal(true);
    toast("otoast", `Sending ${money(amt)} to ${p.label}…${howToSign() ? ` ${howToSign()}.` : ""}`);
    const step1 = session.stage === "medicine" && p.id === "pharm";
    if (step1) { paying(true); stage(); }
    S.sending++;
    try {
      const { hash, result } = await chain.submit(pre.tx, p.address, amt);
      if (step1) paying(false);
      // A second try can end in a pause: the network may have learned something in between.
      const sent = result?.sent !== false;
      addFeed("o", `${money(amt)} to ${p.label}`, ...(sent ? ["Sent instantly", "instant", hash] : ["Paused", "undone", hash, String(result.hold_id)]));
      toast("otoast", sent ? `Sent ${money(amt)} to ${p.label}. The network said: clear.` : `The network's answer changed, so ${money(amt)} to ${p.label} is paused instead.`);
      if (sent && step1) afterMedicine(); else if (session.stage === "scam") again(); else stage();
    } catch (e) {
      if (step1 && !e?.mayLand) paying(false);
      S.bal += amt; renderBal(true); problem("otoast", e); afterFailure(e, p.address);
    } finally { S.sending--; }
    refresh();
    return;
  }
  // Held: show it now, confirm in the background.
  let id = String(r.hold_id);
  const at = BigInt(Math.floor(now()));
  const wait = BigInt(r.verdict.level === 2 ? PARAMS.hold_long : PARAMS.hold_short);
  const h = { id: r.hold_id, owner: chain.mumId, to: p.address, amount: BigInt(amt * 1e7), level: r.verdict.level, flags: r.verdict.flags,
    new_to_network: r.verdict.new_to_network, unusual: r.verdict.unusual, created_at: at, release_at: at + wait, pending: true };
  for (const rc of S.receipts.values()) rc.show = false;
  S.gdone = null;
  S.holds.set(id, h);
  how(2);
  say(`Paused: ${money(amt)} to ${p.label} waits ${mins(Number(wait))}.${r.verdict.level === 2 ? " Tolu is told." : ""} You can undo it.`);
  if (session.stage === "medicine" && p.id === "pharm") toast("otoast", `${r.verdict.flags > 0 ? "Other visitors to this demo blocked this pharmacy" : "That is more than she usually pays"}, so even it waits. Undo it, or wait ${mins(Number(wait))}, and the story goes on.`);
  renderPayees(); renderHolds(); renderSlot();
  // On a phone the new pause card can sit under the sticky tabs: bring it
  // into view first, then fly the coin from where the Send button is now.
  const dy = reveal($("oslot"));
  const go = () => {
    fly(dy ? new DOMRect(fromRect.x, fromRect.y - dy, fromRect.width, fromRect.height) : fromRect, $("ring-" + id));
    requestAnimationFrame(() => renderBal(true));
  };
  if (dy && motion) afterScroll(go); else requestAnimationFrame(go);
  if (howToSign()) toast("otoast", `${howToSign()} to send it into the pause.`);
  try {
    const { hash, result } = await chain.submit(pre.tx, p.address, amt);
    if (result?.sent) { // the network's answer changed on the way (a warning ran out, say), so it didn't wait
      S.holds.delete(id);
      addFeed("o", `${money(amt)} to ${p.label}`, "Sent instantly", "instant", hash);
      toast("otoast", `The network's answer changed to clear, so ${money(amt)} to ${p.label} was sent at once.`);
      if (session.stage === "medicine" && p.id === "pharm") afterMedicine(); else if (session.stage === "scam") again(); else stage();
      renderAll(); refresh();
      return;
    }
    // Usually the preview's id. Not if this family paused another payment in
    // between (a second tab), so take the one on the ledger.
    let real = result?.hold_id;
    if (real === undefined) {
      try {
        const mine = (await chain.holds()).filter((x) => x.to === p.address && x.amount === h.amount);
        real = mine.length ? mine.reduce((a, b) => (b.created_at > a.created_at ? b : a)).id : r.hold_id;
      } catch (e) { console.warn("holds after pay", e); real = r.hold_id; } // the payment itself landed
    }
    if (String(real) !== id) {
      const cur = S.holds.get(id) || h;
      S.holds.delete(id); id = String(real); cur.id = h.id = real; S.holds.set(id, cur);
    }
    // A refresh may already have replaced the card with the chain's copy.
    for (const x of [h, S.holds.get(id)]) if (x) { x.pending = false; x.hash = hash; x.confirmedAt = Date.now(); }
    addFeed("o", `${money(amt)} to ${p.label}`, "Paused", "undone", hash, id);
    addFeed("g", `Alert: ${money(amt)} to ${p.label}`, "Paused", "undone", hash, id);
    toast("gtoast", `Mum's ${money(amt)} to ${p.label} is paused.`);
    if (p.id === "scam") storyDone(); else if (session.stage === "scam") again();
    renderHolds(); renderSlot();
  } catch (e) {
    S.holds.delete(id); S.bal += amt; afterFailure(e, p.address); renderAll(); problem("otoast", e);
  }
}

async function act(kind, id) {
  const h = S.holds.get(String(id));
  if (!h || h.pending || S.acting.has(String(id))) { if (kind === "released") releasing.delete(String(id)); return; } // try again if that action fails
  S.acting.set(String(id), kind); renderHolds(); renderSlot();
  if (kind !== "released") hush(kind === "undone" ? "otoast" : "gtoast"); // a release is the app's own, not a tap
  if (kind === "undone") { chain.wallet?.arm(); if (howToSign()) toast("otoast", `${howToSign()} to undo it.`); }
  try {
    const r = kind === "undone" ? await chain.cancel(h.id) : kind === "blocked" ? await chain.block(h.id) : kind === "approved" ? await chain.approve(h.id) : await chain.release(h.id);
    S.acting.delete(String(id));
    if (kind === "released" && !(r.result ?? !(await chain.holds()).some((x) => x.id === h.id))) { waitsAgain(h); return; }
    S.holds.delete(String(id));
    let flags = 0;
    if (kind === "blocked") {
      // The block returns the recipient's flag count; if it couldn't be
      // decoded, ask the firewall. A family's block counts only once it is
      // established, so compare with the count before.
      flags = r.result !== undefined ? Number(r.result) : 0;
      if (r.result === undefined) {
        try { const now = await chain.flags(h.to); flags = now > (h.flags ?? 0) ? now : 0; } catch (e) { console.warn("flags after block", e); }
      }
    }
    settled(String(id), h, kind, r.hash, flags);
    if (kind === "blocked") { S.myBlocks.add(h.to); refreshRadar(); if (S.gdone?.warned) { net.warn($("galert")); how(3); } }
  } catch (e) {
    S.acting.delete(String(id));
    if (e?.kind === "NoHold" || /Error\(Contract, #6\)/.test(String(e?.message))) {
      // NoHold: the pause was already settled (its timer ran out, or the
      // other phone acted first). Show what actually happened, not an error,
      // as soon as a fresh read agrees (see refresh).
      console.warn("hold already settled:", kind, id);
      h.miss ||= 1; h.was ??= S.bal;
      if (kind === "released") setTimeout(() => releasing.delete(String(id)), 8000);
      else if (justPaused(h)) toast(kind === "undone" ? "otoast" : "gtoast", "Testnet is still catching up with that payment. Try again in a few seconds.", true);
      renderHolds(); renderSlot(); refresh();
      return;
    }
    if (kind === "released") {
      // Nobody pressed anything: retry quietly (offline, a busy testnet, or
      // the ledger clock a little behind this phone's: "not yet").
      if (e?.kind !== "NotYet") console.warn("release failed, will retry:", e?.message || e);
      setTimeout(() => releasing.delete(String(id)), e?.kind === "NotYet" ? 3000 : 8000);
      renderHolds(); renderSlot();
      return;
    }
    console.error("action failed:", kind, e?.stack || e);
    renderHolds(); renderSlot();
    problem(kind === "undone" ? "otoast" : "gtoast", e);
  }
  refresh();
}

// The timer ended, but another family's block reached the network while the
// payment waited: the vault starts a new pause instead of sending it.
function waitsAgain(h) {
  h.release_at = BigInt(Math.floor(now()) + PARAMS.hold_short); // about; the next read has the real time
  h.confirmedAt = Date.now();
  releasing.delete(String(h.id));
  toast("otoast", `While it waited, someone blocked ${nameOf(h.to)}. So ${money(dollars(h.amount))} waits again instead of going out.`);
  toast("gtoast", `${nameOf(h.to)} was blocked by another family, so Mum's ${money(dollars(h.amount))} waits again.`);
  renderHolds(); renderSlot(); refresh();
}

// A hold that left the chain without an action from this tab. The vault
// deletes settled holds, so tell a refund from a payment by the balance:
// a refund puts the amount back into Ada's spendable balance (h.was: what it
// was before; half the amount leaves room for small payments in between).
function settledElsewhere(id, h, acct) {
  if (S.receipts.has(id)) return;
  const bal = dollars(acct.balance), refunded = bal > (h.was ?? S.bal) + dollars(h.amount) / 2;
  // Sent before its timer ended: only Tolu can do that.
  settled(id, h, refunded ? "returned" : left(h) > LEDGER_LAG ? "approved" : "released", undefined, 0, bal);
}

function settled(id, h, status, hash, flags = 0, bal) {
  const amount = dollars(h.amount), back = status === "undone" || status === "blocked" || status === "returned";
  // Did this block put a warning in front of every wallet? (A business many
  // families already pay needs a second family's block; see warnsWallets.)
  const warned = status === "blocked" && flags > 0 && warnsWallets(flags, h.new_to_network ?? true);
  const rec = { status, hash, flags, warned, to: h.to, amount, show: true, id, why: status === "blocked" && !flags ? whyNotCounted({ amount, to: h.to }, S.acct, now()) : "" };
  for (const rc of S.receipts.values()) rc.show = false;
  S.receipts.set(id, rec);
  S.gdone = rec;
  // In the middle of the story the next step's card comes back after a while.
  setTimeout(() => { if (rec.show && TASKS[session.stage]) { rec.show = false; again(); } }, 8000);
  const label = { undone: "Undone by Ada", blocked: "Blocked by Tolu", approved: "Let through by Tolu", released: "Sent after the pause", returned: "Returned to Ada" }[status];
  addFeed("o", `${money(amount)} to ${nameOf(h.to)}`, label, status, hash, id);
  addFeed("g", `${money(amount)} to ${nameOf(h.to)}`, { undone: "Mum undid it", blocked: "You blocked it", approved: "You let it through", released: "Sent after the pause", returned: "Returned to Mum" }[status], status, hash, id);
  const ring = $("hold-" + id)?.querySelector(".ring");
  const from = ring?.getBoundingClientRect();
  if (bal !== undefined) S.bal = bal; else if (back) S.bal += amount;
  renderHolds(); renderSlot();
  // Step 1's payment had to wait (see pickPharmacy): now the story goes on.
  if (session.stage === "medicine" && h.to === PHARM.address) { session.slow = h.flags > 0 ? true : "amount"; afterMedicine(); }
  if (back && from) requestAnimationFrame(() => fly(from, $("bal"), () => renderBal(true)));
  else renderBal(back);
  toast("otoast", back ? `${money(amount)} is back in Ada's vault.` : `${money(amount)} sent to ${nameOf(h.to)}.`);
  if (status === "blocked") toast("gtoast", warned ? `Blocked. ${nameOf(h.to)} is now flagged by ${families(flags)} on Stellar.` : "Blocked. The money is back with Mum.");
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
  const was = S.tab;
  S.tab = t;
  $("tab-o").setAttribute("aria-pressed", t === "o"); $("tab-g").setAttribute("aria-pressed", t === "g");
  document.querySelector(".tabs").dataset.tab = t;
  const narrow = matchMedia("(max-width:760px)").matches;
  $("po").hidden = narrow && t !== "o"; $("pg").hidden = narrow && t !== "g";
  if (narrow) $(t === "o" ? "gtoast" : "otoast").classList.remove("on");
  if (t === "g") playMini();
  if (narrow && was !== t) reveal($(t === "o" ? "po" : "pg"), false);
  if (narrow && motion && was !== t) {
    $(t === "o" ? "po" : "pg").animate([{ transform: `translateX(${t === "g" ? 28 : -28}px)`, opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 280, easing: "cubic-bezier(.2,.9,.25,1)" });
  }
  dot(); cover();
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
  else if (id === "g-block" || id === "g-approve") { if (Date.now() - ($("galert")._swapped || 0) > 700) act(id === "g-block" ? "blocked" : "approved", b.dataset.h); }
  else if (id === "call-answer") callState("talk");
  else if (id === "call-decline") hangUp(false);
  else if (id === "call-end") hangUp(true);
  else if (id === "call-back") callState("ring");
  else if (id === "tab-o") setTab("o");
  else if (id === "tab-g") setTab("g");
  else if (id === "see-tolu") { if (b.getAttribute("aria-disabled") !== "true") { setTab("g"); focusOn($("galert").querySelector("[data-f]")); } }
  else if (id === "try-now") { b.textContent = "Trying…"; refresh().then(() => { if ($("try-now")) $("try-now").textContent = "Try now"; else if (lostFocus()) focusOn($("btn-send")); }); }
  else if (id === "gone-start") { session = newSession({ passkey: !!session.passkey, wallet: session.wallet }); location.reload(); }
  else if (id === "g-share") share();
  else if (id === "share-copy") copyLink();
  else if (id === "setup-retry") setup();
  else if (id === "use-wallet") chooseWallet(true);
  else if (id === "wallets-back") chooseWallet(false);
  else if (id === "w-extension" || id === "w-web") connectWallet(id.slice(2));
  else if (id === "use-passkey") {
    if (session.stage === "new" || confirm("Start over with Ada signing by passkey? This demo's test keys and history are discarded.")) { session = newSession({ passkey: true }); location.reload(); }
  }
  else if (id === "reset") {
    // Starting over throws away Ada's and Tolu's test keys: ask first.
    if (session.stage === "new" || confirm(session.wallet ? "Start over with the in-app wallet? Your own wallet and its test vault stay as they are, and you can connect it again." : "Start over with a new Ada and Tolu? This demo's test keys and history are discarded.")) { session = newSession(); location.reload(); }
  }
});
addEventListener("resize", () => setTab(S.tab));

// Poll the chain: Ada's vault every 4 s, the shared radar every 10 s.
const awake = () => !document.hidden && !testnetBusy();
setInterval(() => { if (awake() && session.stage !== "new") refresh(); }, 4000);
setInterval(() => { if (awake()) refreshRadar(); }, 10000);

// The phones' status bars show the visitor's real time.
const clock = () => { const t = timeOfDay(new Date()); for (const e of document.querySelectorAll(".sclock")) e.textContent = t; };
clock(); setInterval(clock, 15000);

// ------------------------------------------------------------------- start
await slice();
const net = createNet($("net"), () => [...document.querySelectorAll(".top .brand,.top h1,.top p,.top .live,.top .bar,.how,.phone,.legend")], { fill: true });
setTab("o");
$("partner-link").href = `./partner.html?addr=${encodeURIComponent(SCAM.address)}`;
renderPayees(); renderSlot(); renderBal(false); refreshRadar();
// Phones have no browser extensions: offer the wallet that works there first.
if (matchMedia("(hover:none) and (pointer:coarse)").matches) $("w-extension").before($("w-web"));
$("use-wallet").hidden = !!session.wallet;
if (session.wallet) {
  const who = `${KINDS[session.wallet.kind].name} ${short(session.wallet.address)}`;
  $("vfoot-txt").textContent = `Protected · signed by ${who}`;
  $("setup-why").textContent = `Signing with ${who}. Everything here is on Stellar's test network, so no real money can move.`;
  $("setup-h").textContent = "Setting up your vault";
  document.querySelector("#setup-h + p").textContent = "Your wallet plays Ada. It opens her Pause vault on Stellar testnet and invites her daughter Tolu.";
}
$("use-passkey").hidden = !!session.wallet || !!session.passkey || !passkeysPossible();
if (session.passkey) { $("vfoot-txt").textContent = "Protected · Ada signs with her passkey"; $("setup-why").textContent = "Ada's money answers only to her passkey. Her browser's test key just pays the fees."; }
// Hooks for the e2e and animation tests. Never the keys: nothing here can sign.
window.__pause = { S, CONTRACTS, SCAM: SCAM.address, TASKS, net: () => net, fly, render: () => { renderHolds(); renderSlot(); } };
// A call can't survive a reload: whoever left mid-ring finds a missed call.
if (session.stage === "ringing") { session.stage = "missed"; saveSession(session); }
if (session.stage === "new" || !(session.done || []).includes("accept")) { showProof(); setup(); }
else {
  $("setup").hidden = true;
  if (navigator.onLine === false) setDown(true);
  renderAll();
  refresh().then(stage);
}
