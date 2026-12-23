// Everything the app does on Stellar testnet. No secrets ship with the app:
// each visitor's browser makes its own throwaway testnet keys for "Mum"
// and "Tolu" (funded by Friendbot) and keeps them in localStorage.
import { Address, Keypair, Networks, Operation, SorobanDataBuilder, StrKey, TransactionBuilder, contract, rpc, xdr } from "@stellar/stellar-sdk";
import dep from "../../../deployments/testnet.json";
import { KINDS, WalletError, makeWallet } from "./wallet.js";
import { INCLUSION_FEE, MAX_FEE, bigFees, feeOf, friendbot, needsPayer } from "./fees.js";

export const RPC = "https://soroban-testnet.stellar.org";

export const PASS = Networks.TESTNET;
export const { Purse, Server, bidFor, paidBy, setAside, withResourceFee } = bigFees({ TransactionBuilder, Operation, Keypair, rpc, xdr }, PASS);
export const EXPLORER = "https://stellar.expert/explorer/testnet";
export const CONTRACTS = dep.contracts;
// The smart-account code and passkey verifier on testnet that Ada's passkey
// wallet uses (the kit also refuses wallets running other code).
export const ACCOUNT_WASM_HASH = "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1";
export const WEBAUTHN_VERIFIER = "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F";
export const PAYEES = dep.payees; // { pharmacy: {address,label}, scam: {address,label} }
// Spares for the demo pharmacy. Two visitors who each block it put it under
// caution for 30 days, by design; the story then uses the next clear one.
export const PHARMACIES = [dep.payees.pharmacy, ...(dep.sparePharmacies || [])];
/** The first demo pharmacy the network has no warning about. If none is
 * clear, or testnet doesn't answer, the main one: the story copes with a pause. */
export async function pickPharmacy(ask = (to) => readOnly(CONTRACTS.firewall, "check", { recipient: to, amount: usd(30), typical: 0n, balance: 0n })) {
  try { for (const p of PHARMACIES) if (Number((await ask(p.address)).level) === 0) return p; } catch (e) { console.warn("pharmacy", e?.message); }
  return PHARMACIES[0];
}
// Demo payees replaced after being flagged (see scripts/new-pharmacy.mjs).
// Named in the radar so an old flag never reads as a mystery account.
export const RETIRED = Object.fromEntries((dep.retiredPayees || []).map((p) => [p.address, `${p.label} (retired demo account)`]));
export const PARAMS = dep.params.vault; // testnet clocks
const UNIT = 1e7;
// The firewall keeps the newest 32 blocks per account (MAX_BLOCKS in
// contracts/firewall), so 32 means "at least 32".
export const MAX_FLAGS = 32;
// The firewall's flag rule (contracts/firewall, check): a recipient still new
// to the network is put under caution by one family's block; one that is
// known needs blocks from KNOWN_CAUTION_FLAGS families; DANGER_FLAGS is danger.
const WRITE_TRIES = 3; // a write the ledger rejected is simulated again, up to this many tries in all
export const KNOWN_CAUTION_FLAGS = 2, DANGER_FLAGS = 3;
export const warnsWallets = (flags, newToNetwork) => flags >= DANGER_FLAGS || flags >= (newToNetwork ? 1 : KNOWN_CAUTION_FLAGS);
// The wallets registered to write to the firewall, by name.
export const WALLETS = Object.fromEntries([[dep.contracts.vault, "Pause"], [dep.contracts.pocket, "Pocket"]].filter(([id]) => id));
export const families = (n) => (n >= MAX_FLAGS ? `${MAX_FLAGS}+ families` : n === 1 ? "1 family" : `${n} families`);
// A contract's interface (which values are addresses, numbers, text…) comes
// from its code on the network. Trust that code only if its SHA-256 matches
// the hash pinned in deployments/testnet.json: a lying RPC server must not be
// able to retype a field and smuggle script into the page.
const PINNED = Object.fromEntries(Object.entries(dep.wasmHashes).map(([name, h]) => [dep.contracts[name], h]));
const specs = new Map();
export const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
export function checkWasm(contractId, wasm, digest) {
  if (!PINNED[contractId] || hex(digest) !== PINNED[contractId]) {
    throw new Error("The contract code testnet returned doesn't match this app's pinned version. Nothing was signed.");
  }
  return wasm;
}
function verifiedSpec(contractId) {
  if (!specs.has(contractId)) {
    const p = (async () => {
      const wasm = await retryRead(() => new rpc.Server(RPC).getContractWasmByContractId(contractId));
      return contract.Spec.fromWasm(checkWasm(contractId, wasm, await crypto.subtle.digest("SHA-256", wasm)));
    })();
    p.catch(() => specs.delete(contractId)); // a network blip must not stick
    specs.set(contractId, p);
  }
  return specs.get(contractId);
}
async function pinnedClient(contractId, opts) {
  return new contract.Client(await verifiedSpec(contractId), { contractId, networkPassphrase: PASS, rpcUrl: RPC, server: new Server(RPC), fee: INCLUSION_FEE, ...opts });
}

const readers = new Map();
export function reader(contractId) {
  if (!readers.has(contractId)) {
    const p = pinnedClient(contractId); // a read is a simulation: no account, nothing signed
    p.catch(() => readers.delete(contractId)); // a network blip must not stick
    readers.set(contractId, p);
  }
  return readers.get(contractId);
}
export async function readOnly(contractId, method, args) {
  const tx = await retryRead(async () => (await reader(contractId))[method](args));
  refused(tx, contractId);
  return unwrap(tx.result);
}

/** Public testnet sometimes answers "queue full; retry later" when it is
 * overloaded, and a phone with a weak signal loses a request now and then (each
 * browser has its own words for that). Only for reads and simulations: they
 * change nothing, so asking again is safe. A phone that knows it is offline is
 * told at once. */
const BUSY = /queue full|retry later|too many requests|\b(429|503)\b/i;
const LOST = /failed to fetch|load failed|network ?error|connection was lost/i, LOST_TRIES = 3;
export async function retryRead(fn, tries = 4) {
  for (let i = 1; ; i++) {
    try { return await within(fn()); } catch (e) {
      const m = String(e?.message ?? e), busy = BUSY.test(m);
      if (busy) busySince = Date.now();
      const lost = LOST.test(m) && globalThis.navigator?.onLine !== false;
      if (!(busy && i < tries) && !(lost && i < LOST_TRIES)) throw e;
      await sleep(700 * i);
    }
  }
}
let busySince = -Infinity;
/** Testnet said "too many requests" a moment ago. Then background refreshes
 * wait: retrying them would ask more often, and keep the limit going. */
export const testnetBusy = () => Date.now() - busySince < 12_000;

/** A request with no answer must not leave the page waiting forever. */
export class TimedOut extends Error {}
export function within(promise, ms = 20_000) {
  let t;
  return Promise.race([promise, new Promise((_, no) => { t = setTimeout(() => no(new TimedOut("Testnet timed out")), ms); })]).finally(() => clearTimeout(t));
}

export const usd = (n) => BigInt(Math.round(n * UNIT));
export const dollars = (v) => Number(v) / UNIT;
export const txUrl = (h) => `${EXPLORER}/tx/${h}`;
export const acctUrl = (a) => `${EXPLORER}/${a.startsWith("C") ? "contract" : "account"}/${a}`;

const KEY = "pause.session.v1";

/** Load this browser's session, or make a new one. */
export function loadSession() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null");
    // Same deployment, and in a shape we can use (a damaged entry must not
    // blank the page: start a new session instead).
    if (s && s.vault === CONTRACTS.vault && validSession(s)) return s;
  } catch {}
  return newSession();
}
export function validSession(s) {
  return typeof s === "object" && StrKey.isValidEd25519SecretSeed(s.mum) && StrKey.isValidEd25519SecretSeed(s.tolu) &&
    Array.isArray(s.log) && s.log.every((x) => typeof x?.k === "string") && typeof s.stage === "string" && (s.done === undefined || Array.isArray(s.done)) && (s.off === undefined || (!!s.off && typeof s.off === "object")) &&
    (s.pharmacy === undefined || PHARMACIES.some((p) => p.address === s.pharmacy)) &&
    (s.passkey === undefined || validPasskey(s.passkey)) &&
    (s.wallet === undefined || (validWallet(s.wallet) && s.passkey === undefined));
}
const validWallet = (w) => !!w && typeof w === "object" && Object.hasOwn(KINDS, w.kind) && StrKey.isValidEd25519PublicKey(String(w.address));
/** `{}` while Ada's passkey is still to be made, then her wallet's ids. */
function validPasskey(p) {
  if (!p || typeof p !== "object" || Array.isArray(p)) return false;
  if (p.contractId === undefined && p.credentialId === undefined) return true;
  return StrKey.isValidContract(String(p.contractId)) && typeof p.credentialId === "string" && /^[A-Za-z0-9_-]{16,1024}$/.test(p.credentialId);
}
/** A new Ada and Tolu. With `passkey`, Ada will sign with a passkey; with
 * `wallet` ({ kind, address }), with the visitor's own Stellar wallet. That
 * account and its vault outlive this session, so the Tolu who guards it is
 * remembered too: starting over must not leave it guarded by a lost key. */
export function newSession({ passkey = false, wallet } = {}) {
  const s = { vault: CONTRACTS.vault, mum: Keypair.random().secret(), tolu: Keypair.random().secret(), stage: "new", log: [] };
  if (passkey) s.passkey = {};
  if (wallet) { s.wallet = wallet; s.tolu = toluFor(wallet.address, s.tolu); }
  saveSession(s);
  return s;
}
const TOLUS = "pause.tolu.v1";
/** The Tolu key this browser already uses for `address`, or `fresh`. */
function toluFor(address, fresh) {
  const k = `${CONTRACTS.vault}:${address}`;
  let all = {};
  try { all = JSON.parse(localStorage.getItem(TOLUS) || "{}") || {}; } catch {}
  if (StrKey.isValidEd25519SecretSeed(String(all[k]))) return all[k];
  try { localStorage.setItem(TOLUS, JSON.stringify({ ...all, [k]: fresh })); } catch {}
  return fresh;
}
export function saveSession(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {}
}

/** Ask again for a transaction that hasn't landed after this many looks (a
 * second or more apart); one that will land usually has by then. */
const RESEND_EVERY = 10;

/** How long a transaction stays valid, in seconds. */
const VALID_FOR = 300;
/** Set-up steps that follow at once on another, and how they are refused by a
 * testnet node that is a ledger behind and doesn't know that one yet: ask
 * again for a few seconds. (The faucet passes the vault's "no such account",
 * number 1, on as it is, so it reads as the faucet's own number 1.) */
const NOT_YET_KNOWN = { fund_vault: ["TooSoon"], propose: ["NoAccount"], accept_guardian: ["NoAccount", "NoChange"] };

const fill = (address) => friendbot(address, (url) => within(fetch(url), 30_000));

export class Chain {
  constructor(session) {
    this.s = session;
    this.mum = Keypair.fromSecret(session.mum);
    this.tolu = Keypair.fromSecret(session.tolu);
    this.queues = new Map(); // one tx at a time per signer (sequence numbers)
    this.clients = new Map();
    // Seconds this device's clock is behind the ledger's (see clockSkew). Time
    // limits are written with this clock and judged by the ledger's.
    this.behind = 0;
    // The visitor's own wallet, when Ada signs with it (see wallet.js).
    this.wallet = session.wallet ? makeWallet(session.wallet) : null;
  }
  /** Ada's address as the vault knows her: the visitor's own wallet, or her
   * passkey wallet (C…), or her browser key (G…). Her browser key pays the
   * fees, except when her own wallet signs: that account pays its own. */
  get mumId() { return this.s.wallet?.address || this.s.passkey?.contractId || this.mum.publicKey(); }
  get usesPasskey() { return !!this.s.passkey; }
  /** Does each of Ada's own actions put a prompt in front of the visitor? */
  get asksAda() { return this.usesPasskey || !!this.wallet; }
  /** The passkey helper, loaded on first use (and again, if that failed). */
  passkey() {
    return (this.pk ||= import("./passkey.js").then(({ Passkey }) => new Passkey(this.mum, this.s.passkey), (e) => { this.pk = null; throw e; }));
  }
  /** Make Ada's passkey and her wallet (set-up step). */
  async makePasskey() {
    this.s.passkey = await (await this.passkey()).create((signed) => this.queue(this.mum, () => this.createWallet(signed)));
  }
  /** Put Ada's passkey wallet on testnet: the kit builds the transaction, the
   * app checks it and sends it like every other call. */
  createWallet(signedXdr) {
    const [{ func, auth }] = TransactionBuilder.fromXDR(signedXdr, PASS).operations;
    return this.feeKeySend({ func, auth, check: (tx) => checkNewWallet(tx, this.mum.publicKey()) });
  }
  /** Pays the fees that are too big for the signer's own transaction. */
  get purse() {
    // One request nobody answers must not hold up every later payment.
    const server = (this.rpc ||= new Server(RPC)), ask = (what) => (address) => retryRead(() => server[what](address));
    return (this._purse ||= new Purse({ key: this.tolu, server: { getAccountEntry: ask("getAccountEntry"), getAccount: ask("getAccount") }, fund: fill, submit: (tx) => this.submitSigned(tx), behind: () => this.behind }));
  }
  get toluId() { return this.tolu.publicKey(); }

  /** Whose account a call by `kp` runs from: Ada's own calls run from the
   * visitor's wallet when she uses one. */
  sourceOf(kp) { return this.wallet && kp === this.mum ? this.mumId : kp.publicKey(); }
  async client(contractId, kp, source = kp.publicKey()) {
    const k = contractId + source;
    if (!this.clients.has(k)) {
      // The visitor's wallet signs through walletSend only: no signer here.
      const signer = source === kp.publicKey() ? contract.basicNodeSigner(kp, PASS) : {};
      const p = pinnedClient(contractId, { publicKey: source, ...signer });
      p.catch(() => this.clients.delete(k)); // a network blip must not stick
      this.clients.set(k, p);
    }
    return this.clients.get(k);
  }

  /** Build and simulate a call; nothing is signed. Throws what the contract refuses. */
  async call(contractId, kp, method, args, source) {
    for (let i = 1; ; i++) {
      const tx = await retryRead(async () => (await this.client(contractId, kp, source))[method](args, { timeoutInSeconds: VALID_FOR + this.behind }));
      try { refused(tx, contractId); return tx; } catch (e) {
        if (i >= 4 || !NOT_YET_KNOWN[method]?.includes(e.kind)) throw e;
        await sleep(1500);
      }
    }
  }

  /** Run `fn` after any earlier transaction by the same signer. */
  queue(kp, fn) {
    const k = kp.publicKey();
    const run = (this.queues.get(k) || Promise.resolve()).catch(() => {}).then(fn);
    this.queues.set(k, run);
    return run;
  }

  /** Simulate a call (fast, nothing is signed). Returns the decoded result. */
  read(contractId, method, args) { return readOnly(contractId, method, args); }

  /** Sign and submit a call; resolves when it is in a ledger. If the
   * ledger rejects it (a time-based rule flipped between simulation and
   * execution, say, so it touched records the simulation didn't list),
   * simulate again and retry after a short random wait. */
  write(contractId, kp, method, args) {
    if (this.signsWithPasskey(kp, method)) return this.queue(kp, () => this.passkeyWrite(contractId, method, args));
    if (this.wallet && kp === this.mum && OWNER_SIGNED.has(method)) return this.queue(kp, () => this.walletWrite(contractId, method, args));
    return this.queue(kp, async () => {
      for (let attempt = 1; ; attempt++) {
        const tx = await this.call(contractId, kp, method, args);
        try { return await this.send(tx); } catch (e) {
          if (attempt >= WRITE_TRIES || !(e instanceof TxFailed)) throw e;
          console.warn(`${method} failed on the ledger; simulating again`);
          await new Promise((r) => setTimeout(r, 300 + Math.random() * 1200));
        }
      }
    });
  }
  /** Calls Ada authorises herself; with a passkey those need her passkey. */
  signsWithPasskey(kp, method) { return this.usesPasskey && kp === this.mum && OWNER_SIGNED.has(method); }

  /** Ada's call, approved in the visitor's own wallet. No automatic retry:
   * each try would be another prompt. */
  async walletWrite(contractId, method, args) {
    try { return await this.walletSend(await this.call(contractId, this.mum, method, args, this.mumId)); } finally { this.wallet.disarm(); }
  }
  /** Check the call before the wallet sees it, and check that what comes
   * back is the very same transaction (same hash), only signed. */
  async walletSend(tx) {
    const { contractId, method } = tx.options;
    try {
      pad(tx);
      await tx.sign({
        signTransaction: async (toSign) => {
          const asked = bidFor(tx, TransactionBuilder.fromXDR(toSign, PASS));
          checkBuilt(asked, contractId, method);
          const signedTxXdr = await this.wallet.sign(asked.toXDR());
          checkSigned(asked, signedTxXdr);
          return { signedTxXdr };
        },
      });
    } finally { this.wallet.disarm(); } // never leave the wallet's tab open behind an error
    return this.submitSigned(tx.signed, (v) => tx.options.parseResultXdr(v));
  }

  async passkeyWrite(contractId, method, args) {
    return this.passkeySend(await this.call(contractId, this.mum, method, args));
  }
  /** Check the call is exactly what the app asked for and that the passkey
   * would authorise nothing else, then have the passkey sign only its
   * authorisation (one prompt). Re-simulate with that signature, add the
   * same resource margin as every other call, check everything again
   * (including the fee), and send it with the fee key.
   *
   * If the ledger rejects it, send the same approval again. It works only
   * once, but until then it is good, and public: with a second approval there
   * would be two good ones, and whoever is paid could send the first too. So
   * whatever goes wrong from there on carries `stillApproved`. */
  async passkeySend(tx) {
    const { contractId, method } = tx.options;
    checkBuilt(tx.built, contractId, method, this.mumId);
    const func = tx.built.operations[0].func;
    const auth = await (await this.passkey()).signAuth(tx);
    let sent = false;
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.feeKeySend({ func, auth, contractId, method, check: (ready) => { checkBuilt(ready, contractId, method, this.mumId); sent = true; }, parse: (v) => tx.options.parseResultXdr(v) });
      } catch (e) {
        if (!(e instanceof TxFailed) || attempt >= WRITE_TRIES) throw sent ? Object.assign(e, { stillApproved: true }) : e;
        console.warn(`${method} failed on the ledger; sending the same approval again`);
        await sleep(300 + Math.random() * 1200);
      }
    }
  }
  /** Simulate a call whose authorisation is already signed, check it, and
   * send it from Ada's throwaway browser key, which only pays the fee. */
  async feeKeySend({ func, auth, contractId, method, check, parse }) {
    const server = (this.rpc ||= new Server(RPC));
    const raw = new TransactionBuilder(await retryRead(() => server.getAccount(this.mum.publicKey())), { fee: INCLUSION_FEE, networkPassphrase: PASS })
      .addOperation(Operation.invokeHostFunction({ func, auth }))
      .setTimeout(120 + this.behind).build();
    const sim = await retryRead(() => server.simulateTransaction(raw));
    if (rpc.Api.isSimulationError(sim)) {
      const m = /Error\(Contract, #(\d+)\)/.exec(String(sim.error));
      throw m ? new ContractError(+m[1], contractId) : new Error(`Testnet couldn't run the signed call: ${String(sim.error).slice(0, 120)}`);
    }
    padSim(sim);
    const ready = bidFor({ simulation: sim }, rpc.assembleTransaction(raw, sim).build());
    check(ready);
    ready.sign(this.mum);
    return this.submitSigned(ready, parse);
  }

  /** Sign, send and wait for the ledger. The SDK's own wait checks at 1,
   * 2.5, 4.75, 8.1 s…, so a transaction that lands at ~5 s was only seen at
   * ~8 s. We check every second instead (one small read per second, only
   * while a transaction is in flight). */
  async send(tx) {
    if (!tx.signed) {
      const { contractId, method, signTransaction } = tx.options;
      pad(tx); checkBuilt(tx.built, contractId, method);
      await tx.sign(!tx.simulation?.bigFee ? {} : {
        signTransaction: async (toSign, opts) => {
          const asked = bidFor(tx, TransactionBuilder.fromXDR(toSign, PASS));
          checkBuilt(asked, contractId, method);
          return signTransaction(asked.toXDR(), opts);
        },
      });
    }
    return this.submitSigned(tx.signed, (v) => tx.options.parseResultXdr(v));
  }
  /** Send a signed transaction, wait for the ledger, decode its result. A fee
   * too big for the signer's own transaction is paid by Tolu's throwaway key,
   * which lives only in this browser and is filled by Friendbot. */
  async submitSigned(signed, parse = () => {}) {
    if (needsPayer(signed)) {
      const paid = await this.purse.reserve(feeOf(signed));
      try { return await this.submitSigned(paidBy(this.tolu, signed), parse); } finally { paid(); }
    }
    const server = (this.rpc ||= new Server(RPC));
    let sub, dropped = false;
    for (let i = 0; ; i++) {
      // Resending the same signed transaction is safe: same hash, so the
      // network treats it as a duplicate, never as a second payment.
      try { sub = await within(server.sendTransaction(signed)); } catch (e) {
        // No answer, or an error from a server in between ("503" too: so no
        // retryRead here). It may have arrived all the same, so never say
        // "not sent" (a second try could pay twice): resend, then look for it.
        console.warn("sendTransaction", e?.message);
        dropped = true;
        if (i < 3) { await sleep(1500); continue; }
        sub = { status: "UNKNOWN" };
      }
      if (sub.status !== "TRY_AGAIN_LATER" || i >= 4) break;
      await sleep(1000);
    }
    // If an earlier try did arrive and has landed, the resend is refused as
    // out of sequence. Only the ledger knows: look for the hash.
    if (dropped && sub.status !== "PENDING") sub = { status: "UNKNOWN" };
    // The hash is ours to compute, never the server's to tell us: it ends up
    // in links on the page.
    const hash = hex(signed.hash());
    if (sub.hash && sub.hash !== hash) throw new Error("Testnet answered about a different transaction. Nothing more was sent.");
    if (sub.status === "ERROR" && /insufficient_?balance/i.test(plainText(sub.errorResult))) {
      throw new Error("not enough test XLM for the network fee");
    }
    if (sub.status === "ERROR" && /too_?late/i.test(plainText(sub.errorResult))) {
      // Approved too slowly, or this device's clock is wrong: with the ledger's
      // time known, the next try is valid for long enough.
      await this.clockSkew().catch(() => {});
      throw new TooLate(`Transaction not accepted: too late (${hash})`);
    }
    if (sub.status === "ERROR" || sub.status === "TRY_AGAIN_LATER") throw new TxFailed(`Transaction not accepted: ${sub.status.toLowerCase()} (${hash})`);
    const got = await this.await(hash, signed);
    if (!got) throw new Error(`Testnet hasn't confirmed ${hash.slice(0, 8)}… yet. It may still go through: check the balance in a minute before you try again.`);
    if (got.status !== "SUCCESS") throw new TxFailed(`Transaction ${got.status.toLowerCase()} (${hash})`);
    // The tx is in a ledger. Decoding its return value occasionally fails in
    // the SDK; callers then read the facts from the contracts instead.
    let result;
    try { result = got.returnValue === undefined ? undefined : unwrap(parse(got.returnValue)); } catch (e) {
      if (e instanceof ContractError) throw e;
      console.warn("could not decode return value of", hash, e?.message);
    }
    return { hash, result, ledger: got.ledger };
  }

  /** Ask about `hash` every second for 30 s, then every 2 s up to ~90 s, and a
   * few times after that: a phone that slept has used up its time without
   * looking. Returns the final response, or null if it never showed up. */
  async await(hash, signed) {
    const server = (this.rpc ||= new Server(RPC));
    const until = Date.now() + 90_000;
    for (let i = 0, extra = 3; Date.now() < until || extra-- > 0; i++) {
      await sleep(i < 30 ? 1000 : 2000);
      try {
        const r = await within(server.getTransaction(hash), 8000);
        if (r.status !== "NOT_FOUND") return r;
      } catch (e) { console.warn("getTransaction", e?.message); }
      // A busy network can drop a waiting transaction without a word. Sending
      // the very same one again is safe (same hash, so it can't pay twice);
      // the answer doesn't matter, only the ledger's does.
      if (signed && i % RESEND_EVERY === RESEND_EVERY - 1) server.sendTransaction(signed).catch(() => {});
    }
    return null;
  }

  // ------------------------------------------------------------- set-up
  async fund() {
    const ours = [this.mum.publicKey(), this.toluId];
    // The visitor's own account only gets test XLM if testnet has none for it.
    if (this.wallet && !(await this.exists(this.mumId))) ours.push(this.mumId);
    await Promise.all(ours.map(fill));
  }
  async exists(address) {
    const server = (this.rpc ||= new Server(RPC));
    try { await retryRead(() => server.getAccount(address)); return true; } catch (e) {
      if (/not found/i.test(String(e?.message))) return false;
      throw e;
    }
  }
  /** What a returning wallet still needs. Its vault may be open already, be
   * guarded by a Tolu from another browser, or have such an invitation
   * waiting: only ask the visitor to sign what is really missing. */
  async vaultState() {
    let acct;
    try { acct = await this.account(); } catch (e) {
      if (e instanceof ContractError && e.kind === "NoAccount") return { open: false };
      throw e;
    }
    const pending = await this.read(CONTRACTS.vault, "pending_change", { owner: this.mumId });
    const invited = pending?.change?.tag === "Guardian" ? pending.change.values?.[0] : undefined;
    return {
      open: true,
      guarded: acct.guardian === this.toluId,
      replaces: !!acct.guardian && acct.guardian !== this.toluId,
      invited: !!pending && invited === this.toluId,
      stale: !!pending && invited !== this.toluId,
      readyAt: pending ? Number(pending.ready_at) : 0,
    };
  }
  cancelChange() { return this.write(CONTRACTS.vault, this.mum, "cancel_change", { owner: this.mumId }); }
  open() { return this.write(CONTRACTS.vault, this.mum, "open", { owner: this.mumId }); }
  faucet() { return this.write(CONTRACTS.faucet, this.tolu, "fund_vault", { owner: this.mumId }); }
  invite() {
    return this.write(CONTRACTS.vault, this.mum, "propose", { owner: this.mumId, change: { tag: "Guardian", values: [this.toluId] } });
  }
  accept() { return this.write(CONTRACTS.vault, this.tolu, "accept_guardian", { guardian: this.toluId, owner: this.mumId }); }

  // ------------------------------------------------------------ payments
  /** Simulate a payment: what the network would do, without sending. */
  async preview(to, amount) {
    return this.queue(this.mum, async () => {
      const tx = await this.call(CONTRACTS.vault, this.mum, "pay", { owner: this.mumId, to, amount: usd(amount) }, this.sourceOf(this.mum));
      return { tx, result: unwrap(tx.result) };
    });
  }
  /** Submit a previewed payment; if the ledger rejects it, pay again from
   * a fresh simulation (the result is the same unless the network changed).
   * An error after which this very payment could still be carried out has
   * `mayLand`: making it again too soon could pay twice. */
  async submit(tx, to, amount) {
    try { return await this.pay(tx, to, amount); } catch (e) {
      throw e.stillApproved || /hasn't confirmed/.test(e.message) ? Object.assign(e, { mayLand: true }) : e;
    }
  }
  pay(tx, to, amount) {
    const first = this.queue(this.mum, () => (this.wallet ? this.walletSend(tx) : this.usesPasskey ? this.passkeySend(tx) : this.send(tx)));
    return first.catch((e) => {
      if (!(e instanceof TxFailed)) throw e;
      // The network's answer changed after this one was simulated. Nothing
      // moved, so ask again; a wallet that needs a prompt gets one more
      // (onRetry lets the app say why). Two leave it to the visitor: a wallet
      // that opens its own tab needs a tap for that, and a passkey's approval
      // was sent three times already and stays good for a few minutes, so a
      // second one could make two payments (see passkeySend).
      if (this.usesPasskey || (this.wallet && !this.wallet.asksWithoutTap)) throw e;
      if (this.asksAda) this.onRetry?.();
      return this.write(CONTRACTS.vault, this.mum, "pay", { owner: this.mumId, to, amount: usd(amount) });
    });
  }
  cancel(id) { return this.write(CONTRACTS.vault, this.mum, "cancel", { owner: this.mumId, hold_id: id }); }
  block(id) { return this.write(CONTRACTS.vault, this.tolu, "block", { guardian: this.toluId, hold_id: id }); }
  flags(recipient) { return this.read(CONTRACTS.firewall, "flags", { recipient }); }
  approve(id) { return this.write(CONTRACTS.vault, this.tolu, "approve", { guardian: this.toluId, hold_id: id }); }
  release(id) { return this.write(CONTRACTS.vault, this.mum, "release", { hold_id: id }); }

  // ---------------------------------------------------------------- reads
  account() { return this.read(CONTRACTS.vault, "account", { owner: this.mumId }); }
  holds() { return this.read(CONTRACTS.vault, "holds_of", { owner: this.mumId }); }
  /** What would happen to this payment now? Ask the vault (a simulation):
   * it adds its own 24-hour rule to the firewall's verdict. If the vault would
   * refuse it (not enough money, say), the firewall still speaks for the payee. */
  async check(recipient, amount) {
    try { return (await this.read(CONTRACTS.vault, "pay", { owner: this.mumId, to: recipient, amount: usd(amount) })).verdict; } catch (e) {
      if (!(e instanceof ContractError)) throw e;
      return this.read(CONTRACTS.firewall, "check", { recipient, amount: usd(amount), typical: 0n, balance: 0n });
    }
  }
  /** Seconds the ledger's clock is ahead of this device's (negative: the
   * device's clock is fast). Asking for a transaction that doesn't exist is the
   * smallest answer with the time in it: 0.3 KB, getLatestLedger is 800 KB. */
  async clockSkew() {
    const r = await retryRead(() => (this.rpc ||= new Server(RPC)).getTransaction("0".repeat(64)));
    const d = Number(r.latestLedgerCloseTime) - Date.now() / 1000;
    if (!Number.isFinite(d)) return 0;
    this.behind = Math.min(Math.max(0, Math.ceil(d)), 86_400); // a day at most: never sign something valid for years
    return d;
  }
  radar() { return this.read(CONTRACTS.firewall, "radar", {}); }
}

const plainText = (x) => { try { return JSON.stringify(x, (_, v) => (typeof v === "bigint" ? String(v) : v)) ?? ""; } catch { return ""; } };

/** A transaction declares the resources its simulation measured, exactly.
 * When the real run writes a few more bytes (the ledger said "byte-write
 * resources exceeds amount specified: 756 vs 716" on about half of our test
 * payments), it is rejected and has to be simulated and sent again, which
 * doubles the wait. Declare a small margin, and pay for it: +1 KB written,
 * +10% CPU, and twice the resource fee plus 0.001 XLM. */
export function pad(tx) {
  tx.simulationTransactionData = padded(tx.simulationData.transactionData).build();
}
/** The same margin for a raw simulation result (the passkey path), before
 * it is assembled into a transaction. */
export function padSim(sim) {
  const b = padded(sim.transactionData.build());
  sim.transactionData = b;
  const built = b.build();
  sim.minResourceFee = String(typeof built.resourceFee === "function" ? built.resourceFee() : built.resourceFee);
}
function padded(d) {
  // Accept both forms: SDK plain objects (`resources` field) and XDR
  // objects (`resources()` method).
  const r = typeof d.resources === "function" ? d.resources() : d.resources;
  const get = (o, k, x) => (typeof o[k] === "function" ? Number(o[k]()) : Number(o[x ?? k]));
  const fee = typeof d.resourceFee === "function" ? BigInt(d.resourceFee().toString()) : BigInt(d.resourceFee);
  return new SorobanDataBuilder(d)
    .setResources(Math.ceil(get(r, "instructions") * 1.1), get(r, "diskReadBytes"), get(r, "writeBytes") + 1024)
    .setResourceFee((fee * 2n + 10_000n).toString());
}

/** Calls that need the vault owner's own authorisation. */
const OWNER_SIGNED = new Set(["open", "propose", "pay", "cancel", "withdraw", "cancel_change", "untrust"]);

function signable(ok, built) {
  if (!ok) throw new Error("The transaction testnet prepared isn't the one this app asked for, so it wasn't signed.");
  if (feeOf(built) > MAX_FEE) throw new Error(`Testnet asked for an unusually high fee (${(Number(feeOf(built)) / 1e7).toFixed(1)} test XLM), so this wasn't signed. Nothing was sent.`);
}
// This SDK's XDR objects serialise to plain JSON, which is stable to check.
const plain = (x) => JSON.parse(JSON.stringify(x, (_, v) => (typeof v === "bigint" ? v.toString() : v)));

/** Before signing, check the transaction is exactly what the app asked for,
 * whatever the server's simulation said: one call to the pinned contract and
 * method, for a bounded fee, authorised only by the signer itself.
 *
 * With `wallet` (Ada's passkey wallet, C…), every authorisation the passkey
 * would sign must be for that wallet, for exactly this call with exactly
 * these arguments, and nothing nested inside it: a lying server can't slip
 * "and also transfer the tokens" past the passkey prompt. */
export function checkBuilt(built, contractId, method, wallet) {
  const ops = built.operations;
  const call = ops.length === 1 && ops[0].type === "invokeHostFunction" ? plain(ops[0].func)?.invoke_contract : null;
  const auth = call ? (ops[0].auth || []).map(plain) : [];
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const byWallet = (a) => {
    const cred = a.credentials?.address_v2 ?? a.credentials?.address;
    const root = a.root_invocation;
    return !!cred && cred.address === wallet && Array.isArray(root?.sub_invocations) && root.sub_invocations.length === 0 &&
      same(root.function?.contract_fn, call);
  };
  const ok = !!call && call.contract_address === contractId && call.function_name === method &&
    (wallet ? auth.length > 0 && auth.every(byWallet) : auth.every((a) => a.credentials === "source_account"));
  signable(ok, built);
}

/** The same for creating Ada's passkey wallet: one new contract, running the
 * audited smart-account code, whose only signer is one passkey, checked by
 * the known passkey verifier. */
export function checkNewWallet(built, feeKey) {
  const ops = built.operations;
  const made = ops.length === 1 && ops[0].type === "invokeHostFunction" ? plain(ops[0].func)?.create_contract_v2 : null;
  const [signers, policies] = made?.constructor_args ?? [];
  const [kind, verifier] = signers?.vec?.length === 1 ? signers.vec[0].vec ?? [] : [];
  const ok = !!made && made.executable?.wasm === ACCOUNT_WASM_HASH && made.contract_id_preimage?.address?.address === feeKey &&
    made.constructor_args.length === 2 && kind?.symbol === "External" && verifier?.address === WEBAUTHN_VERIFIER && policies?.map?.length === 0 &&
    (ops[0].auth || []).map(plain).every((a) => a.credentials === "source_account");
  signable(ok, built);
}

/** What the visitor's wallet hands back must be the transaction the app
 * built and checked, with a signature added and nothing else changed. */
export function checkSigned(built, signedXdr) {
  let same = false;
  try {
    const signed = TransactionBuilder.fromXdr(signedXdr, PASS);
    same = hex(signed.hash()) === hex(built.hash()) && signed.signatures.length > 0;
  } catch { /* not a transaction at all */ }
  if (!same) throw new WalletError("Your wallet returned something other than the payment you were asked to approve, so it wasn't sent.");
}

export function unwrap(v) {
  if (v && typeof v.isOk === "function") {
    if (v.isErr()) throw new ContractError(null, null, v.unwrapErr()?.message);
    return v.unwrap();
  }
  return v;
}

// The contracts' error enums (contracts/*/src/lib.rs), by code. The SDK
// turns a contract error into { message: <doc comment> }, which is empty for
// these, so read the code from the simulation instead.
const ERRORS = {
  [CONTRACTS.vault]: [, "NoAccount", "AccountExists", "BadAmount", "InsufficientFunds", "BadRecipient", "NoHold", "NotGuardian", "NotYet",
    "TooManyHolds", "TooManyTrusted", "NoChange", "ChangePending", "GuardianIsRecipient", "BadGuardian", "StakeLocked", "GuardianTooNew", "ChangeDiffers"],
  [CONTRACTS.firewall]: [, "NotVault", "NotAttester", "AmountTooSmall", "NotPendingAdmin", "VerifiedByOther", "RoleRetiring"],
  [CONTRACTS.faucet]: [, "TooSoon", "CapReached"],
};
/** If the simulation says the contract refused, throw that as a ContractError. */
export function refused(tx, contractId) {
  const sim = tx?.simulation;
  if (!sim || !rpc.Api.isSimulationError(sim)) return;
  const m = /Error\(Contract, #(\d+)\)/.exec(String(sim.error));
  if (m) throw new ContractError(+m[1], contractId);
}
export class ContractError extends Error {
  /** `code` and `kind` (e.g. 4, "InsufficientFunds") when known. The message
   * keeps the "Error(Contract, #n)" form the ledger uses. */
  constructor(code, contractId, detail) {
    const kind = code ? ERRORS[contractId]?.[code] || "" : "";
    super(code ? `Error(Contract, #${code})${kind ? " " + kind : ""}` : detail || "The contract refused this call");
    this.code = code; this.kind = kind;
  }
}
export class TxFailed extends Error {}
/** Refused because its time limit had passed on the ledger's clock. */
export class TooLate extends TxFailed {}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
