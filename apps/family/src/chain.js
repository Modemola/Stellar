// Everything the app does on Stellar testnet. No secrets ship with the app:
// each visitor's browser makes its own throwaway testnet keys for "Mum"
// and "Tolu" (funded by Friendbot) and keeps them in localStorage.
import { Keypair, Networks, contract, rpc } from "@stellar/stellar-sdk";
import dep from "../../../deployments/testnet.json";

export const RPC = "https://soroban-testnet.stellar.org";
export const PASS = Networks.TESTNET;
export const EXPLORER = "https://stellar.expert/explorer/testnet";
export const CONTRACTS = dep.contracts;
export const PAYEES = dep.payees; // { pharmacy: {address,label}, scam: {address,label} }
export const PARAMS = dep.params.vault; // testnet clocks
export const UNIT = 1e7;
// The firewall keeps the newest 32 blocks per account (MAX_BLOCKS in
// contracts/firewall), so 32 means "at least 32".
export const MAX_FLAGS = 32;
export const families = (n) => (n >= MAX_FLAGS ? `${MAX_FLAGS}+ families` : n === 1 ? "1 family" : `${n} families`);
// Reads are simulations and sign nothing, but need an existing account as
// their source: use the public firewall council account.
const READ_SOURCE = dep.admin.firewall;
const readers = new Map();
export function reader(contractId) {
  if (!readers.has(contractId)) {
    const p = contract.Client.from({ contractId, networkPassphrase: PASS, rpcUrl: RPC, publicKey: READ_SOURCE });
    p.catch(() => readers.delete(contractId)); // a network blip must not stick
    readers.set(contractId, p);
  }
  return readers.get(contractId);
}
export async function readOnly(contractId, method, args) {
  const tx = await busyRetry(async () => (await reader(contractId))[method](args));
  return unwrap(tx.result);
}

/** Public testnet sometimes answers "queue full; retry later" when it is
 * overloaded. Simulations change nothing, so asking again is safe. */
const BUSY = /queue full|retry later|too many requests|\b(429|503)\b/i;
export async function busyRetry(fn, tries = 4) {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (e) {
      if (i >= tries || !BUSY.test(String(e?.message ?? e))) throw e;
      await sleep(700 * i);
    }
  }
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
    if (s && s.vault === CONTRACTS.vault) return s; // same deployment
  } catch {}
  return newSession();
}
export function newSession() {
  const s = { vault: CONTRACTS.vault, mum: Keypair.random().secret(), tolu: Keypair.random().secret(), stage: "new", log: [] };
  saveSession(s);
  return s;
}
export function saveSession(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {}
}

export class Chain {
  constructor(session) {
    this.s = session;
    this.mum = Keypair.fromSecret(session.mum);
    this.tolu = Keypair.fromSecret(session.tolu);
    this.queues = new Map(); // one tx at a time per signer (sequence numbers)
    this.clients = new Map();
  }
  get mumId() { return this.mum.publicKey(); }
  get toluId() { return this.tolu.publicKey(); }

  async client(contractId, kp) {
    const k = contractId + kp.publicKey();
    if (!this.clients.has(k)) {
      const p = contract.Client.from({
        contractId, networkPassphrase: PASS, rpcUrl: RPC, publicKey: kp.publicKey(),
        ...contract.basicNodeSigner(kp, PASS),
      });
      p.catch(() => this.clients.delete(k)); // a network blip must not stick
      this.clients.set(k, p);
    }
    return this.clients.get(k);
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
   * ledger rejects it (e.g. a time-based rule flipped between simulation and
   * execution, so it touched records the simulation didn't list), simulate
   * again and retry once. */
  write(contractId, kp, method, args) {
    return this.queue(kp, async () => {
      for (let attempt = 1; ; attempt++) {
        const tx = await busyRetry(async () => (await this.client(contractId, kp))[method](args));
        try { return await this.send(tx); } catch (e) {
          if (attempt >= 2 || !(e instanceof TxFailed)) throw e;
          console.warn(`${method} failed on the ledger; simulating again`);
        }
      }
    });
  }
  async send(tx) {
    const sent = await tx.signAndSend();
    const hash = sent.sendTransactionResponse?.hash;
    let status = sent.getTransactionResponse?.status;
    if (status === "NOT_FOUND" && hash) {
      // The SDK stopped waiting, but the transaction may still land. Never
      // resend it blind (that would act twice); keep asking about this hash.
      status = await this.await(hash);
      if (status === "SUCCESS") return { hash, result: undefined };
      if (status === "NOT_FOUND") throw new Error(`Testnet hasn't confirmed ${hash.slice(0, 8)}… yet. Refresh in a minute to see if it went through.`);
    }
    if (status && status !== "SUCCESS") throw new TxFailed(`Transaction ${status.toLowerCase()} (${hash})`);
    // The tx is in a ledger. Decoding its return value occasionally fails in
    // the SDK; callers then read the facts from the contracts instead.
    let result;
    try { result = unwrap(sent.result); } catch (e) {
      if (e instanceof ContractError) throw e;
      console.warn("could not decode return value of", hash, e?.message);
    }
    return { hash, result };
  }

  async await(hash) {
    const server = (this.rpc ||= new rpc.Server(RPC));
    for (let i = 0; i < 30; i++) {
      await sleep(2000);
      try {
        const r = await server.getTransaction(hash);
        if (r.status !== "NOT_FOUND") return r.status;
      } catch (e) { console.warn("getTransaction", e?.message); }
    }
    return "NOT_FOUND";
  }

  // ------------------------------------------------------------- set-up
  async fund() {
    await Promise.all([this.mumId, this.toluId].map(async (a) => {
      for (let i = 0; i < 3; i++) {
        const r = await fetch(`https://friendbot.stellar.org/?addr=${a}`);
        if (r.ok || (await r.text()).includes("createAccountAlreadyExist")) return;
        await sleep(1500);
      }
      throw new Error("Friendbot didn't fund the test account. Please try again.");
    }));
  }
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
      const tx = await (await this.client(CONTRACTS.vault, this.mum)).pay({ owner: this.mumId, to, amount: usd(amount) });
      return { tx, result: unwrap(tx.result) };
    });
  }
  /** Submit a previewed payment; if the ledger rejects it, pay again from
   * a fresh simulation (the result is the same unless the network changed). */
  submit(tx, to, amount) {
    return this.queue(this.mum, () => this.send(tx)).catch((e) => {
      if (!(e instanceof TxFailed)) throw e;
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
  check(recipient, amount, typical, balance) {
    return this.read(CONTRACTS.firewall, "check", { recipient, amount: usd(amount), typical, balance });
  }
  radar() { return this.read(CONTRACTS.firewall, "radar", {}); }
}

export function unwrap(v) {
  if (v && typeof v.isOk === "function") {
    if (v.isErr()) throw new ContractError(v.unwrapErr());
    return v.unwrap();
  }
  return v;
}
export class ContractError extends Error {
  constructor(e) { super(e?.message || String(e)); this.detail = e; }
}
export class TxFailed extends Error {}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
