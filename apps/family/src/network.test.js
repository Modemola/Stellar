import { describe as group, expect, it, beforeEach, afterEach, vi } from "vitest";
import { Account, Keypair, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { Chain, PHARMACIES, TimedOut, TxFailed, busyRetry, hex, pickPharmacy } from "./chain.js";
import { OFFLINE, describe } from "./errors.js";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
/** Run `p` with the clock pushed on by `ms`; returns its value or its error. */
const run = async (p, ms) => { const r = p.catch((e) => e); await vi.advanceTimersByTimeAsync(ms); return r; };

group("a request that is never answered", () => {
  it("gives up and says so", async () => {
    const e = await run(busyRetry(() => new Promise(() => {})), 21_000);
    expect(e).toBeInstanceOf(TimedOut);
    expect(describe(e)).toBe(OFFLINE);
  });
});

group("sending when the connection drops", () => {
  const kp = Keypair.random();
  const signed = new TransactionBuilder(new Account(kp.publicKey(), "1"), { fee: "100", networkPassphrase: Networks.TESTNET }).addOperation(Operation.bumpSequence({ bumpTo: "9" })).setTimeout(0).build();
  signed.sign(kp);
  const dropped = () => { throw new TypeError("Failed to fetch"); };
  const chain = (sends, landed) => {
    const c = new Chain({ mum: kp.secret(), tolu: Keypair.random().secret(), log: [] });
    c.rpc = { sendTransaction: vi.fn(async () => (sends.shift() ?? dropped)()), getTransaction: vi.fn(async () => (landed ? { status: "SUCCESS" } : { status: "NOT_FOUND" })) };
    return c;
  };
  it("resends the same transaction, never a new one", async () => {
    const c = chain([dropped, () => ({ status: "PENDING" })], true);
    expect(await run(c.submitSigned(signed), 10_000)).toMatchObject({ hash: hex(signed.hash()) });
    expect(c.rpc.sendTransaction.mock.calls.every(([t]) => t === signed)).toBe(true);
  });
  it("finds a payment that arrived although the reply was lost", async () => {
    // The first try landed; the resend is then refused as out of sequence.
    const c = chain([dropped, () => ({ status: "ERROR" })], true);
    expect(await run(c.submitSigned(signed), 10_000)).toMatchObject({ hash: hex(signed.hash()) });
  });
  it("sends the same one again if the network drops it", async () => {
    const c = chain(Array(9).fill(() => ({ status: "PENDING" })), false);
    let looks = 0;
    c.rpc.getTransaction = vi.fn(async () => ({ status: ++looks > 12 ? "SUCCESS" : "NOT_FOUND" }));
    expect(await run(c.submitSigned(signed), 20_000)).toMatchObject({ hash: hex(signed.hash()) });
    expect(c.rpc.sendTransaction).toHaveBeenCalledTimes(2);
    expect(c.rpc.sendTransaction.mock.calls.every(([t]) => t === signed)).toBe(true);
  });
  it("doesn't claim nothing was sent when it can't know", async () => {
    const e = await run(chain([], false).submitSigned(signed), 200_000);
    expect(e).not.toBeInstanceOf(TxFailed); // TxFailed is retried by itself: that could pay twice
    expect(describe(e)).toMatch(/may still go through/);
  });
  it("still reports a plain refusal as one", async () => {
    expect(await run(chain([() => ({ status: "ERROR" })], false).submitSigned(signed), 5_000)).toBeInstanceOf(TxFailed);
  });
});

group("what went wrong, in plain words", () => {
  it("never shows a visitor the technical text", () => {
    const wrong = [new Error("Request failed with status code 500"), new TypeError("Cannot read properties of undefined (reading 'latestLedger')"), new SyntaxError("Unexpected token '<'")];
    for (const e of wrong) expect(describe(e)).toMatch(/isn't answering properly/);
    expect(describe(new TypeError("Failed to fetch"))).toBe(OFFLINE);
    expect(describe(new Error("Request failed with status code 429"))).toMatch(/very busy/);
    expect(describe({ code: 404, message: "Could not obtain contract wasm from server" })).toMatch(/wipes testnet/);
  });
});

group("the demo pharmacy", () => {
  const ask = (levels) => async (a) => ({ level: levels[PHARMACIES.findIndex((p) => p.address === a)] });
  it("is the first one without a warning", async () => {
    expect(PHARMACIES).toHaveLength(3);
    expect(await pickPharmacy(ask([0, 0, 0]))).toBe(PHARMACIES[0]);
    expect(await pickPharmacy(ask([1, 0, 0]))).toBe(PHARMACIES[1]);
    expect(await pickPharmacy(ask([2, 1, 0]))).toBe(PHARMACIES[2]);
    expect(await pickPharmacy(ask([1, 1, 1]))).toBe(PHARMACIES[0]);
  });
  it("is the main one when testnet doesn't answer", async () => {
    expect(await pickPharmacy(async () => { throw new Error("offline"); })).toBe(PHARMACIES[0]);
  });
});
