// A stand-in for Stellar testnet, for what can't be arranged on the real one:
// two devices acting at once, a node that is behind, a refused transaction,
// a request nobody answers, a wrong phone clock. Used by states.cjs.
//
// It answers the RPC requests the app makes. The contracts' interfaces are
// read once from the real testnet (so the app's pinned-code check still
// passes); their rules are written out below, following contracts/*/src/lib.rs.
// The app itself runs unchanged on top.
const crypto = require("node:crypto");
const dep = require("../../../deployments/testnet.json");
const RPC = "https://soroban-testnet.stellar.org", P = dep.params.vault, DAY = 86400;
const SCAM = dep.payees.scam.address, PHARM = dep.payees.pharmacy.address, SHOPS = [PHARM, ...(dep.sparePharmacies ?? []).map((p) => p.address)];
const NAME = Object.fromEntries(Object.entries(dep.contracts).map(([n, id]) => [id, n]));
const ERRORS = { vault: ["", "NoAccount", "AccountExists", "BadAmount", "InsufficientFunds", "BadRecipient", "NoHold", "NotGuardian", "NotYet", "TooManyHolds", "TooManyTrusted", "NoChange", "ChangePending", "GuardianIsRecipient", "BadGuardian", "StakeLocked", "GuardianTooNew", "ChangeDiffers"], faucet: ["", "TooSoon", "CapReached"] };
class Refused extends Error { constructor(kind, c = "vault") { super(kind); this.code = ERRORS[c].indexOf(kind); } }
const READS = new Set(["check", "flags", "recipient", "radar", "account", "holds_of", "pending_change"]);
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex"), bytes = (h) => Buffer.from(h, "hex");
const unit = (usd) => BigInt(Math.round(usd * 1e7)), max = (a, b) => (a > b ? a : b);
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
let S, specs, code; // the SDK, the contracts' interfaces, their ledger entries

/** Read the contracts' interfaces from testnet, once, through `page`. */
async function load(page) {
  S = await import("@stellar/stellar-sdk");
  const ask = async (keys) => (await page.evaluate(async ([url, keys]) => (await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getLedgerEntries", params: { keys } }) })).json(), [RPC, keys])).result.entries;
  specs = {}; code = { entries: {} };
  for (const n of ["firewall", "vault", "faucet"]) {
    const keys = [new S.Contract(dep.contracts[n]).getFootprint(), S.xdr.LedgerKey.contractCode(new S.xdr.LedgerKeyContractCode({ hash: bytes(dep.wasmHashes[n]) }))].map((k) => k.toXdr("base64"));
    for (const e of await ask(keys)) code.entries[e.key] = e;
    const wasm = S.xdr.LedgerEntryData.fromXdr(code.entries[keys[1]].xdr, "base64").value.code;
    specs[n] = (await S.contract.Client.fromWasm(Buffer.from(wasm), { contractId: dep.contracts[n], networkPassphrase: S.Networks.TESTNET, rpcUrl: RPC, publicKey: dep.admin.firewall })).spec;
  }
  const council = S.xdr.LedgerKey.account(new S.xdr.LedgerKeyAccount({ accountId: S.Keypair.fromPublicKey(dep.admin.firewall).xdrPublicKey() })).toXdr("base64");
  [code.account] = await ask([council]);
}

// ------------------------------------------------------- the contracts' rules
const live = (r, now) => (r?.blocks || []).filter((b) => now - b.at < P.signal_window);
function check(st, { recipient, amount, typical, balance }, now) {
  const r = st.payees[recipient], flags = live(r, now).length, new_to_network = (r?.vouches || 0) < 3;
  const unusual = (typical > 0n && amount >= unit(50) && amount > typical * 3n) || (balance > 0n && amount * 2n > balance);
  const byFlags = flags >= 3 ? 2 : flags >= (new_to_network ? 1 : 2) ? 1 : 0;
  const byPay = new_to_network && unusual ? 2 : unusual || (new_to_network && amount >= unit(50)) ? 1 : 0;
  return { level: Math.max(byFlags, byPay), flags, new_to_network, unusual, verified: false };
}
const vaultOf = (st, owner) => { if (!st.vaults[owner]) throw new Refused("NoAccount"); return st.vaults[owner]; };
/** As in the vault: 64 bits of a hash of the family and its own count. */
const pauseId = (a, owner) => { a.pauses++; return Buffer.from(sha(owner + a.pauses)).readBigUInt64BE(); };
const holdOf = (st, id) => { if (!st.holds[id]) throw new Refused("NoHold"); return st.holds[id]; };
function close(st, h) { delete st.holds[h.id]; const a = st.vaults[h.owner]; a.holds = a.holds.filter((x) => x !== h.id); a.held -= h.amount; return a; }
function refund(st, h) { const a = close(st, h); a.balance += h.amount; a.out.total = max(a.out.total - h.amount, 0n); return a; }
/** What left lately: all of it at first, fading evenly over a day. */
const left = (out, now) => { const x = out.total * max(BigInt(DAY) - (BigInt(now) - out.at), 0n), d = BigInt(DAY); return x / d + (x % d ? 1n : 0n); };
function complete(a, amount) { a.payments++; a.typical = a.typical ? (a.typical * 3n + amount) / 4n : amount; }
/** Are other families' blocks a warning by themselves? */
const warns = (st, to, amount, now) => { const v = check(st, { recipient: to, amount, typical: 0n, balance: 0n }, now); return v.flags > 0 && v.level > 0; };
function run(st, name, fn, args, now) {
  if (name === "firewall") {
    if (fn === "check") return check(st, args, now);
    if (fn === "flags") return live(st.payees[args.recipient], now).length;
    if (fn === "recipient") return { blocks: live(st.payees[args.recipient], now).map((b) => ({ family: bytes(b.family), guardian: bytes(b.guardian), vault: dep.contracts.vault, at: BigInt(b.at) })), vouches: [], verified_by: undefined, verified_at: 0n };
    if (fn === "radar") return st.radar.map((a) => ({ recipient: a, flags: live(st.payees[a], now).length, last_at: BigInt(live(st.payees[a], now).at(-1).at) }));
  }
  if (name === "vault") {
    if (fn === "account") return vaultOf(st, args.owner);
    if (fn === "holds_of") return vaultOf(st, args.owner).holds.map((id) => st.holds[id]);
    if (fn === "pay") {
      const a = vaultOf(st, args.owner), { to, amount } = args;
      if (amount > a.balance) throw new Refused("InsufficientFunds");
      if (BigInt(now) < a.stake_until && a.balance - amount < BigInt(P.min_stake)) throw new Refused("StakeLocked");
      const verdict = check(st, { recipient: to, amount, typical: a.typical, balance: a.balance }, now);
      a.out = { total: left(a.out, now), at: BigInt(now) };
      if ((a.out.total + amount) * 2n > a.balance + a.out.total && !verdict.unusual) { verdict.unusual = true; verdict.level = Math.max(verdict.level, verdict.new_to_network ? 2 : 1); }
      a.out.total += amount; a.balance -= amount;
      if (!verdict.level) { complete(a, amount); return { sent: true, hold_id: 0n, verdict }; }
      const id = pauseId(a, args.owner); a.held += amount; a.holds.push(id);
      st.holds[id] = { id, owner: args.owner, to, amount, kind: 0, level: verdict.level, flags: verdict.flags, new_to_network: verdict.new_to_network, unusual: verdict.unusual, warned: warns(st, to, amount, now), created_at: BigInt(now), release_at: BigInt(now + (verdict.level === 1 ? P.hold_short : P.hold_long)) };
      return { sent: false, hold_id: id, verdict };
    }
    const h = holdOf(st, args.hold_id), a = vaultOf(st, h.owner);
    if (fn === "cancel") return refund(st, h);
    if (fn === "release") {
      if (BigInt(now) < h.release_at) throw new Refused("NotYet");
      const v = check(st, { recipient: h.to, amount: h.amount, typical: 0n, balance: 0n }, now);
      if ((!h.warned && v.flags && v.level) || v.level > h.level) { h.warned ||= warns(st, h.to, h.amount, now); h.flags = v.flags; h.level = Math.max(h.level, v.level); h.release_at = BigInt(now + (h.level === 1 ? P.hold_short : P.hold_long)); return false; }
      complete(close(st, h), h.amount); return true;
    }
    if (a.guardian !== args.guardian) throw new Refused("NotGuardian");
    if (fn === "approve") return complete(close(st, h), h.amount);
    if (fn === "block") {
      refund(st, h);
      a.reports = a.reports.filter(([, t]) => BigInt(now) - t < BigInt(P.signal_window));
      const again = a.reports.some(([who]) => who === h.to);
      const counts = a.payments >= P.min_payments && a.staked_since !== undefined && BigInt(now) - a.staked_since >= P.min_age && a.balance >= BigInt(P.min_stake) && (again || a.reports.length < P.max_reports) && h.amount >= unit(dep.params.firewallMinFlagUsd);
      if (!counts) return 0;
      const r = (st.payees[h.to] ||= {});
      r.blocks = [...live(r, now).filter((b) => b.family !== sha(h.owner)), { family: sha(h.owner), guardian: sha(args.guardian), at: now }].slice(-32);
      if (!again) a.reports.push([h.to, BigInt(now)]);
      a.stake_until = BigInt(now + P.signal_window); st.radar = [h.to, ...st.radar.filter((x) => x !== h.to)];
      return r.blocks.length;
    }
  }
  throw new Error(`fakenet has no ${name}.${fn}`);
}

// ---------------------------------------------------------------- the network
class FakeNet {
  /** `ledgerMs` between ledgers · `scamFlags` families have blocked the scam
   * account · `ahead` seconds the ledger's clock is ahead of the browser's.
   * Settable at any time: `lag` (reads come from that many ledgers ago),
   * `refuse` (function names whose next transaction the ledger rejects) and
   * `hook(what)` ("read vault.account", "send vault.block", "poll"…), which may
   * return "abort", "hang", { status } or { delay }. */
  constructor({ ledgerMs = 700, scamFlags = 32, ahead = 0 } = {}) {
    Object.assign(this, { ahead, lag: 0, refuse: [], hook: null, done: [], sent: {}, waiting: [], ledger: 100 });
    const at = this.now() - 3600;
    this.st = { accounts: {}, vaults: {}, holds: {}, payees: { [SCAM]: { blocks: Array.from({ length: scamFlags }, (_, i) => ({ family: sha("f" + i), guardian: sha("g" + i), at })) } }, radar: scamFlags ? [SCAM] : [] };
    for (const a of SHOPS) this.st.payees[a] = { vouches: 3 };
    this.past = { 100: structuredClone(this.st) };
    this.ledgerMs = ledgerMs; this.start();
  }
  start() { this.timer = setInterval(() => this.close(), this.ledgerMs); }
  now() { return Math.floor(Date.now() / 1000) + this.ahead; }
  stop() { clearInterval(this.timer); }
  /** Another family's block, as seen on the shared record. */
  flag(address, n = 1) { const r = (this.st.payees[address] ||= {}); const more = Array.from({ length: n }, (_, i) => ({ family: sha(address + i), guardian: sha(i + address), at: this.now() - 60 })); r.blocks = [...(r.blocks || []).filter((b) => !more.some((m) => m.family === b.family)), ...more]; // a family counts once
    this.st.radar = [address, ...this.st.radar.filter((x) => x !== address)]; }
  /** A family that finished set-up an hour ago; returns its browser session. */
  family({ stage = "free", balance = 1970, typical = 30, payments = 1 } = {}) {
    const mum = S.Keypair.random(), tolu = S.Keypair.random(), t = BigInt(this.now() - 3600);
    for (const k of [mum, tolu]) this.st.accounts[k.publicKey()] = 1000n;
    this.st.vaults[mum.publicKey()] = { guardian: tolu.publicKey(), balance: unit(balance), held: 0n, typical: unit(typical), payments, opened_at: t, trusted: [], holds: [], reports: [], vouches: [], staked_since: t, pauses: 0, stake_until: 0n, out: { total: 0n, at: 0n }, guardian_since: t };
    return { vault: dep.contracts.vault, mum: mum.secret(), tolu: tolu.secret(), stage, log: [], pharmacy: PHARM, done: ["accounts", "open", "faucet", "invite", "accept"] };
  }
  /** A payment that is already paused, with `left` seconds to go. */
  pause(session, { to = SCAM, usd = 900, level = 2, left = 600 } = {}) {
    const owner = S.Keypair.fromSecret(session.mum).publicKey(), a = this.st.vaults[owner], id = pauseId(a, owner), amount = unit(usd), now = this.now();
    a.balance -= amount; a.held += amount; a.holds.push(id);
    this.st.holds[id] = { id, owner, to, amount, kind: 0, level, flags: level === 2 ? 32 : 0, new_to_network: level === 2, unusual: true, warned: warns(this.st, to, amount, now), created_at: BigInt(now + left - (level === 2 ? P.hold_long : P.hold_short)), release_at: BigInt(now + left) };
    this.past[this.ledger] = structuredClone(this.st);
  }
  close() {
    this.ledger++;
    for (const t of this.waiting.splice(0)) {
      this.st.accounts[t.source] = t.sequence; t.ledger = this.ledger; t.at = this.now();
      const no = this.refuse.indexOf(t.fn), draft = structuredClone(this.st);
      if (no >= 0) this.refuse.splice(no, 1); // changed under it: rejected, nothing happens
      else try { t.value = run(draft, t.name, t.fn, t.args, t.at); this.st = draft; t.ok = true; this.done.push(t.fn); } catch { /* the contract refused */ }
      this.sent[t.hash] = t;
    }
    this.past[this.ledger] = structuredClone(this.st); delete this.past[this.ledger - 30];
  }
  call(envelope) {
    const outer = S.TransactionBuilder.fromXDR(envelope, S.Networks.TESTNET), tx = outer.innerTransaction || outer, { func } = tx.operations[0];
    const to = JSON.parse(JSON.stringify(func, (_, v) => (typeof v === "bigint" ? String(v) : v))).invoke_contract, name = NAME[to.contract_address], fn = to.function_name;
    const args = Object.fromEntries(specs[name].getFunc(fn).inputs.map((x, i) => [x.name.toString(), S.scValToNative(func.value.args[i])]));
    return { name, fn, args, source: tx.source, sequence: BigInt(tx.sequence), until: Number(tx.timeBounds.maxTime), hash: Buffer.from(outer.hash()).toString("hex") };
  }
  encode(name, fn, value) {
    const out = specs[name].getFunc(fn).outputs[0], type = out?.type === "scSpecTypeResult" ? out.value.okType : out;
    const nothing = !type || type.type === "scSpecTypeVoid" || (type.type === "scSpecTypeTuple" && !type.value.valueTypes.length);
    return nothing ? S.xdr.ScVal.scvVoid() : specs[name].nativeToScVal(value, type);
  }
  answer(method, params) {
    const x = S.xdr, head = { latestLedger: this.ledger, latestLedgerCloseTime: String(this.now()) };
    if (method === "getLedgerEntries") return { ...head, entries: params.keys.map((key) => {
      if (code.entries[key]) return code.entries[key];
      const who = JSON.parse(JSON.stringify(x.LedgerKey.fromXdr(key, "base64"))).account?.account_id;
      if (who !== dep.admin.firewall && !this.st.accounts[who]) return null;
      const e = x.LedgerEntryData.fromXdr(code.account.xdr, "base64"); // the council's own entry, with another name
      Object.assign(e.value, { accountId: S.Keypair.fromPublicKey(who).xdrPublicKey(), seqNum: this.st.accounts[who] ?? 1n, signers: [], numSubEntries: 0 });
      return { ...code.account, key, xdr: e.toXdr("base64") };
    }).filter(Boolean) };
    if (method === "simulateTransaction") {
      const { name, fn, args } = this.call(params.transaction);
      let value;
      try { value = run(structuredClone(this.past[this.ledger - this.lag] || this.st), name, fn, args, this.now()); } catch (e) { if (!(e instanceof Refused)) throw e; return { ...head, error: `HostError: Error(Contract, #${e.code})`, events: [] }; }
      const record = (...k) => x.LedgerKey.contractData(new x.LedgerKeyContractData({ contract: new S.Address(dep.contracts.vault).toScAddress(), key: x.ScVal.scvVec(k), durability: x.ContractDataDurability.persistent }));
      const writes = READS.has(fn) ? [] : [record(x.ScVal.scvSymbol("Hold"), x.ScVal.scvU64(args.hold_id ?? (value.hold_id || 1n)))];
      return { ...head, minResourceFee: "100000", transactionData: new S.SorobanDataBuilder().setFootprint([], writes).setResources(1e6, 1000, 1000).setResourceFee("100000").build().toXdr("base64"), events: [], results: [{ auth: [], xdr: this.encode(name, fn, value).toXdr("base64") }] };
    }
    if (method === "sendTransaction") {
      const t = this.call(params.transaction), known = this.sent[t.hash] || this.waiting.some((w) => w.hash === t.hash);
      if (t.until < this.now()) return { ...head, hash: t.hash, status: "ERROR", errorResultXdr: "AAAAAAAAAGT////9AAAAAA==" }; // too late, by the ledger's clock
      const ok = known || (t.sequence === this.st.accounts[t.source] + 1n && !this.waiting.some((w) => w.source === t.source));
      if (ok && !known) this.waiting.push({ ...t, envelope: params.transaction });
      return { ...head, hash: t.hash, status: known ? "DUPLICATE" : ok ? "PENDING" : "ERROR", ...(ok ? {} : { errorResultXdr: "AAAAAAAAAGT////7AAAAAA==" }) };
    }
    if (method === "getTransaction") {
      const t = this.sent[params.hash];
      if (!t) return { ...head, status: "NOT_FOUND" };
      const none = (T) => T.fromXdr("AAAAAA==", "base64"), soroban = t.ok ? new x.SorobanTransactionMeta({ ext: none(x.SorobanTransactionMetaExt), events: [], returnValue: this.encode(t.name, t.fn, t.value), diagnosticEvents: [] }) : null;
      const meta = x.TransactionMeta.v3(new x.TransactionMetaV3({ ext: none(x.ExtensionPoint), txChangesBefore: [], operations: [], txChangesAfter: [], sorobanMeta: soroban }));
      return { ...head, status: t.ok ? "SUCCESS" : "FAILED", ledger: t.ledger, createdAt: String(t.at), applicationOrder: 1, feeBump: false, envelopeXdr: t.envelope, resultXdr: "AAAAAAAAAGQAAAAAAAAAAAAAAAA=", resultMetaXdr: meta.toXdr("base64") };
    }
    throw new Error("fakenet has no " + method);
  }
  /** Give `ctx` (a browser context) this network instead of the real one. */
  attach(ctx) {
    return ctx.route((u) => u.href.startsWith(RPC), async (r) => {
      const { id, method, params } = r.request().postDataJSON(), t = params?.transaction && this.call(params.transaction);
      const what = t ? `${method === "sendTransaction" ? "send" : READS.has(t.fn) ? "read" : "try"} ${t.name}.${t.fn}` : method === "getTransaction" ? "poll" : method;
      const act = await this.hook?.(what);
      if (act === "hang") return;
      if (act === "abort") return r.abort("internetdisconnected");
      if (act?.status) return r.fulfill({ status: act.status, headers: { "access-control-allow-origin": "*" }, body: "oops" });
      const body = JSON.stringify({ jsonrpc: "2.0", id, result: this.answer(method, params) }); // what is true now…
      await wait(20 + (act?.delay || 0)); // …may arrive later
      await r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body }).catch(() => {});
    });
  }
}
module.exports = { FakeNet, load, SCAM, PHARM, wait };
