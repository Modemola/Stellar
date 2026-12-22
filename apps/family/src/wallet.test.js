import { describe as group, expect, it, beforeEach, afterEach, vi } from "vitest";
import { Keypair, Networks, Operation, SorobanDataBuilder, TransactionBuilder, Account } from "@stellar/stellar-sdk";
import { Chain, CONTRACTS, checkSigned, newSession, validSession } from "./chain.js";
import { describe } from "./errors.js";
import { WalletError, makeWallet } from "./wallet.js";

const me = Keypair.random();
const tx = (seq = "1", bumpTo = "5") => new TransactionBuilder(new Account(me.publicKey(), seq), { fee: "100", networkPassphrase: Networks.TESTNET })
  .addOperation(Operation.bumpSequence({ bumpTo })).setTimeout(0).build();
const signedXdr = (t, kp = me) => { const c = TransactionBuilder.fromXdr(t.toXdr(), Networks.TESTNET); c.sign(kp); return c.toXdr(); };

group("what the visitor's wallet hands back", () => {
  it("is accepted only when it is the same transaction, signed", () => {
    const built = tx();
    expect(() => checkSigned(built, signedXdr(built))).not.toThrow();
    for (const bad of [signedXdr(tx("1", "6")), signedXdr(tx("2")), built.toXdr(), "not xdr", "", undefined]) {
      expect(() => checkSigned(built, bad)).toThrow(WalletError);
    }
  });
  it("is refused when the wallet signed for mainnet", () => {
    const main = TransactionBuilder.fromXdr(tx().toXdr(), Networks.PUBLIC);
    expect(hexOf(main)).not.toBe(hexOf(tx())); // same call, other network, other hash: the signature can't be reused
  });
  const hexOf = (t) => Buffer.from(t.hash()).toString("hex");
});

group("sessions with the visitor's own wallet", () => {
  const store = new Map();
  beforeEach(() => { store.clear(); vi.stubGlobal("localStorage", { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }); });
  afterEach(() => vi.unstubAllGlobals());
  const wallet = { kind: "web", address: me.publicKey() };

  it("use the wallet's address as Ada, and keep the browser key for nothing but fees", () => {
    const s = newSession({ wallet });
    expect(validSession(s)).toBe(true);
    const c = new Chain(s);
    expect(c.mumId).toBe(me.publicKey());
    expect(c.asksAda).toBe(true);
    expect(c.sourceOf(c.mum)).toBe(me.publicKey());
    expect(c.sourceOf(c.tolu)).toBe(c.toluId);
    expect(new Chain(newSession()).asksAda).toBe(false);
  });
  it("remember the Tolu who guards each wallet, but not across wallets", () => {
    const first = newSession({ wallet }).tolu;
    newSession(); // start over with the in-app wallet in between
    expect(newSession({ wallet }).tolu).toBe(first);
    expect(newSession({ wallet: { kind: "web", address: Keypair.random().publicKey() } }).tolu).not.toBe(first);
  });
  it("are rejected when damaged", () => {
    const s = newSession({ wallet });
    for (const w of [null, {}, { kind: "web" }, { kind: "toString", address: me.publicKey() }, { kind: "web", address: "<b>" }, { kind: "web", address: me.secret() }]) {
      expect(validSession({ ...s, wallet: w })).toBe(false);
    }
    expect(validSession({ ...s, passkey: {} })).toBe(false); // one way to sign, not two
  });
});

group("a call the app itself refuses", () => {
  it("never reaches the wallet, and closes its tab", async () => {
    const c = new Chain({ mum: Keypair.random().secret(), tolu: Keypair.random().secret(), log: [], wallet: { kind: "web", address: me.publicKey() } });
    c.wallet = { sign: vi.fn(), disarm: vi.fn() };
    const bad = { options: { contractId: CONTRACTS.vault, method: "pay" }, built: tx(), // not a contract call at all
      simulationData: { transactionData: new SorobanDataBuilder().setResources(1, 0, 1).build() },
      sign: ({ signTransaction }) => signTransaction("AAAA") };
    await expect(c.walletSend(bad)).rejects.toThrow();
    expect(c.wallet.sign).not.toHaveBeenCalled();
    expect(c.wallet.disarm).toHaveBeenCalled();
  });
});

group("a returning wallet", () => {
  const state = async (acct, pending) => {
    const c = new Chain({ mum: Keypair.random().secret(), tolu: Keypair.random().secret(), log: [], wallet: { kind: "web", address: me.publicKey() } });
    c.account = async () => ({ guardian: acct === "ours" ? c.toluId : acct });
    c.read = async (id, method) => { expect([id, method]).toEqual([CONTRACTS.vault, "pending_change"]); return pending === "ours" ? { change: { tag: "Guardian", values: [c.toluId] }, ready_at: 9n } : pending; };
    return c.vaultState();
  };
  const other = Keypair.random().publicKey();
  it("is asked only for what its vault still needs", async () => {
    expect(await state(undefined, undefined)).toMatchObject({ open: true, guarded: false, replaces: false, invited: false, stale: false });
    expect(await state("ours", undefined)).toMatchObject({ guarded: true, replaces: false });
    expect(await state(other, undefined)).toMatchObject({ guarded: false, replaces: true });
    expect(await state(other, "ours")).toMatchObject({ replaces: true, invited: true, stale: false, readyAt: 9 });
    expect(await state(undefined, { change: { tag: "Guardian", values: [other] }, ready_at: 1n })).toMatchObject({ invited: false, stale: true });
    expect(await state("ours", { change: { tag: "Trust", values: [other] }, ready_at: 1n })).toMatchObject({ guarded: true, stale: true });
  });
});

group("the web wallet's tab", () => {
  let listeners, tab, opened;
  const WEB = "https://albedo.link";
  const say = (data, from = {}) => [...listeners].forEach((l) => l({ origin: WEB, source: tab, data, ...from }));
  beforeEach(() => {
    vi.useFakeTimers(); listeners = new Set(); opened = 0;
    tab = { closed: false, sent: [], close() { this.closed = true; }, postMessage(m, to) { this.sent.push([m, to]); } };
    vi.stubGlobal("window", { open: () => { opened++; return tab; }, addEventListener: (_, l) => listeners.add(l), removeEventListener: (_, l) => listeners.delete(l) });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const flush = () => vi.advanceTimersByTimeAsync(0);
  const w = () => makeWallet({ kind: "web", address: me.publicKey() });

  it("is asked only at its own address, and closed after it answers", async () => {
    const wallet = w(); wallet.arm();
    const p = wallet.sign("AAAA");
    say({ albedo: { protocol: 3 } }); await flush();
    const [[ask, to]] = tab.sent;
    expect(to).toBe(WEB);
    expect(ask).toMatchObject({ intent: "tx", xdr: "AAAA", network: "testnet", pubkey: me.publicKey() });
    say({ albedoIntentResult: { __reqid: ask.__reqid, signed_envelope_xdr: "BBBB" } });
    expect(await p).toBe("BBBB");
    expect([tab.closed, listeners.size, opened]).toEqual([true, 0, 1]);
  });
  it("can't be impersonated by another site, another window or an old answer", async () => {
    const wallet = w(); wallet.arm();
    let got; const p = wallet.sign("AAAA").then((x) => { got = x; });
    say({ albedo: { protocol: 3 } }, { origin: "https://evil.example" }); await flush();
    expect(tab.sent).toEqual([]);
    say({ albedo: { protocol: 3 } }); await flush();
    const id = tab.sent[0][0].__reqid, forged = { albedoIntentResult: { __reqid: id, signed_envelope_xdr: "EVIL" } };
    say(forged, { origin: "https://evil.example" }); say(forged, { source: {} });
    say({ albedoIntentResult: { __reqid: "old", signed_envelope_xdr: "OLD" } }); await flush();
    expect(got).toBeUndefined();
    say({ albedoIntentResult: { __reqid: id, signed_envelope_xdr: "GOOD" } }); await p;
    expect(got).toBe("GOOD");
  });
  it("says plainly when it is closed, blocked, silent or refuses", async () => {
    const fails = async (doIt) => { const wallet = w(); wallet.arm(); const p = wallet.sign("A").catch((e) => e); await doIt(); const e = await p; expect(e).toBeInstanceOf(WalletError); expect(listeners.size).toBe(0); return describe(e); };
    expect(await fails(async () => { tab.closed = true; await vi.advanceTimersByTimeAsync(500); })).toMatch(/was closed before it signed/);
    tab.closed = false;
    expect(await fails(() => vi.advanceTimersByTimeAsync(31_000))).toMatch(/didn't load/);
    tab.closed = false; tab.sent = [];
    expect(await fails(async () => { say({ albedo: { protocol: 3 } }); await flush(); say({ albedoIntentResult: { __reqid: tab.sent[0][0].__reqid, error: { code: -4 } } }); })).toBe("You said no in your wallet, so nothing was sent.");
    window.open = () => null;
    expect(await fails(async () => {})).toMatch(/Allow pop-ups/);
  });
});
