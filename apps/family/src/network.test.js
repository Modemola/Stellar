import { describe as group, expect, it, beforeEach, afterEach, vi } from "vitest";
import { Account, Keypair, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { CONTRACTS, Chain, PHARMACIES, RPC, Server, TimedOut, TooLate, TxFailed, retryRead, hex, pickPharmacy, testnetBusy } from "./chain.js";
import { OFFLINE, describe } from "./errors.js";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
/** Run `p` with the clock pushed on by `ms`; returns its value or its error. */
const run = async (p, ms) => { const r = p.catch((e) => e); await vi.advanceTimersByTimeAsync(ms); return r; };

group("a request that is never answered", () => {
  it("stops asking in the background for a while when testnet says it is asked too often", async () => {
    await vi.advanceTimersByTimeAsync(60_000);
    expect(testnetBusy()).toBe(false);
    expect(await run(retryRead(async () => { throw new Error("Request failed with status code 429"); }), 10_000)).toBeInstanceOf(Error);
    await run(retryRead(async () => "ok"), 0); // one answer doesn't mean the limit is gone
    expect(testnetBusy()).toBe(true);
    await vi.advanceTimersByTimeAsync(12_000);
    expect(testnetBusy()).toBe(false);
  });
  it("gives up and says so", async () => {
    const e = await run(retryRead(() => new Promise(() => {})), 21_000);
    expect(e).toBeInstanceOf(TimedOut);
    expect(describe(e)).toBe(OFFLINE);
  });
});

group("a read that gets lost on a weak signal", () => {
  const lossy = (losses, message) => { const ask = vi.fn(async () => { if (ask.mock.calls.length <= losses) throw new TypeError(message); return "ok"; }); return ask; };
  it("is asked again, in every browser's words for it", async () => {
    for (const words of ["Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource.", "Network Error", "The network connection was lost."]) {
      const ask = lossy(2, words);
      expect(await run(retryRead(ask), 5000), words).toBe("ok");
      expect(ask).toHaveBeenCalledTimes(3);
    }
  });
  it("is given up after three tries, and at once by a phone that knows it is offline", async () => {
    const ask = lossy(9, "Load failed");
    expect(describe(await run(retryRead(ask), 5000))).toBe(OFFLINE);
    expect(ask).toHaveBeenCalledTimes(3);
    vi.stubGlobal("navigator", { onLine: false });
    const off = lossy(9, "Load failed");
    expect(describe(await run(retryRead(off), 0))).toBe(OFFLINE);
    expect(off).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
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
  it("doesn't take an error from a server in between for a refusal: the payment may have arrived", async () => {
    // TxFailed makes the app pay again by itself, so it must not come up here.
    for (const status of [429, 502, 503]) {
      const c = chain([() => { throw new Error(`Request failed with status code ${status}`); }, () => ({ status: "ERROR", errorResult: { result: "tx_bad_seq" } })], true);
      expect(await run(c.submitSigned(signed), 10_000)).toMatchObject({ hash: hex(signed.hash()) });
    }
  });
  it("looks once more after the phone slept", async () => {
    const c = chain([() => ({ status: "PENDING" })], true);
    let slept = false;
    c.rpc.getTransaction = vi.fn(async () => {
      if (slept) return { status: "SUCCESS" };
      slept = true; vi.setSystemTime(Date.now() + 300_000);
      throw new TypeError("Failed to fetch");
    });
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

group("a device whose clock is slow", () => {
  const kp = Keypair.random(), tolu = Keypair.random();
  const signed = new TransactionBuilder(new Account(kp.publicKey(), "1"), { fee: "100", networkPassphrase: Networks.TESTNET }).addOperation(Operation.bumpSequence({ bumpTo: "9" })).setTimeout(0).build();
  signed.sign(kp);
  /** The ledger's clock is `ahead` seconds ahead; it takes what is valid for longer than that. */
  const chain = (ahead) => {
    const c = new Chain({ mum: kp.secret(), tolu: tolu.secret(), log: [] }), valid = [];
    c.rpc = {
      sendTransaction: vi.fn(async () => (valid.at(-1) > ahead ? { status: "PENDING" } : { status: "ERROR", errorResult: { result: "tx_too_late" } })),
      getTransaction: vi.fn(async (hash) => (/^0+$/.test(hash) ? { status: "NOT_FOUND", latestLedgerCloseTime: String(Math.floor(Date.now() / 1000) + ahead) } : { status: "SUCCESS" })),
    };
    c.clients.set(CONTRACTS.vault + kp.publicKey(), Promise.resolve({ cancel: async (_, { timeoutInSeconds }) => { valid.push(timeoutInSeconds); return { signed, options: {} }; } }));
    return { c, valid };
  };
  it("learns the ledger's time, so the next try is valid for long enough", async () => {
    const { c, valid } = chain(3600);
    expect(await run(c.cancel(1n), 10_000)).toMatchObject({ hash: hex(signed.hash()) });
    expect(valid[0]).toBe(300);
    expect(valid[1]).toBeGreaterThanOrEqual(3899);
    expect(valid).toHaveLength(2);
  });
  it("is told what is wrong when that isn't enough, and never signs for more than a day", async () => {
    const { c, valid } = chain(9e8);
    const e = await run(c.cancel(1n), 10_000);
    expect(e).toBeInstanceOf(TooLate);
    expect(describe(e)).toMatch(/nothing was sent.*device's clock is wrong/);
    expect(Math.max(...valid)).toBe(300 + 86_400);
  });
  it("counts for a call signed with a passkey too", async () => {
    const { c } = chain(3600), [{ func }] = new TransactionBuilder(new Account(kp.publicKey(), "1"), { fee: "100", networkPassphrase: Networks.TESTNET }).addOperation(Operation.invokeContractFunction({ contract: CONTRACTS.vault, function: "open", args: [] })).setTimeout(0).build().operations;
    await run(c.clockSkew(), 100);
    Object.assign(c.rpc, { getAccount: async (a) => new Account(a, "1"), simulateTransaction: vi.fn(async () => ({ error: "enough seen" })) });
    await run(c.feeKeySend({ func, auth: [] }), 100);
    expect(c.rpc.simulateTransaction.mock.calls[0][0].timeBounds.maxTime - Date.now() / 1000).toBeGreaterThan(3600 + 110);
  });
  it("changes nothing for a clock that is right, or fast", async () => {
    for (const ahead of [-5, -3600]) { const { c } = chain(ahead); await run(c.clockSkew(), 100); expect(c.behind).toBe(0); }
  });
});

group("looking up an account", () => {
  const kp = Keypair.random();
  const lookUp = async (answer) => { vi.stubGlobal("fetch", vi.fn(answer)); const e = await run(new Server(RPC).getAccount(kp.publicKey()), 100); vi.unstubAllGlobals(); return e; };
  const says = (body, status = 200) => async () => new Response(typeof body === "string" ? body : JSON.stringify({ jsonrpc: "2.0", id: 1, ...body }), { status, headers: { "content-type": "application/json" } });
  it("never calls a dropped connection or a busy server a missing account", async () => {
    const offline = await lookUp(async () => { throw new TypeError("Failed to fetch"); });
    expect(describe(offline)).toBe(OFFLINE);
    expect(describe(await lookUp(says({ error: { code: -32000, message: "queue full; retry later" } })))).toMatch(/very busy/);
    expect(describe(await lookUp(says("slow down", 429)))).toMatch(/very busy/);
    for (const wrong of [says("oops", 503), says("<html>Log in to the hotel Wi-Fi</html>")]) expect(describe(await lookUp(wrong))).toMatch(/isn't answering properly/);
  });
  it("still says so when testnet has no such account", async () => {
    expect(describe(await lookUp(says({ result: { latestLedger: 1, entries: [] } })))).toMatch(/wipes testnet/);
  });
});

group("the account that pays big fees", () => {
  it("isn't blocked for good by one request that nobody answers", async () => {
    const c = new Chain({ mum: Keypair.random().secret(), tolu: Keypair.random().secret(), log: [] }), got = [];
    let n = 0;
    c.rpc = { getAccountEntry: () => (n++ ? Promise.resolve({ balance: 10n ** 12n }) : new Promise(() => {})) };
    c.purse.reserve(1n).catch((e) => got.push(e));
    c.purse.reserve(1n).then(() => got.push("the next one is paid"));
    await vi.advanceTimersByTimeAsync(21_000);
    expect(got).toEqual([expect.any(TimedOut), "the next one is paid"]);
  });
});

group("a testnet node that is a ledger behind during set-up", () => {
  const refusal = (n) => ({ simulation: { error: `HostError: Error(Contract, #${n})`, events: [] } });
  const setup = (method, contract, by, ...answers) => {
    const c = new Chain({ mum: Keypair.random().secret(), tolu: Keypair.random().secret(), log: [] });
    c.send = vi.fn(async () => ({ hash: "ab" }));
    c.clients.set(contract + c[by].publicKey(), Promise.resolve({ [method]: vi.fn(async () => answers.shift() ?? {}) }));
    return c;
  };
  it("is asked again, instead of blaming the faucet or the contract", async () => {
    expect(await run(setup("fund_vault", CONTRACTS.faucet, "tolu", refusal(1), refusal(1)).faucet(), 10_000)).toEqual({ hash: "ab" });
    expect(await run(setup("propose", CONTRACTS.vault, "mum", refusal(1)).invite(), 10_000)).toEqual({ hash: "ab" });
    expect(await run(setup("accept_guardian", CONTRACTS.vault, "tolu", refusal(11)).accept(), 10_000)).toEqual({ hash: "ab" });
  });
  it("but a real refusal still comes through, and other calls are never asked twice", async () => {
    expect(await run(setup("fund_vault", CONTRACTS.faucet, "tolu", ...Array(9).fill(refusal(1))).faucet(), 10_000)).toMatchObject({ kind: "TooSoon" });
    const c = setup("pay", CONTRACTS.vault, "mum", refusal(1));
    expect(await run(c.preview(PHARMACIES[0].address, 30), 10_000)).toMatchObject({ kind: "NoAccount" });
    expect((await c.client(CONTRACTS.vault, c.mum)).pay).toHaveBeenCalledTimes(1);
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
    // Your own deployment starts with one; ours has two spares.
    const last = PHARMACIES.length - 1, levels = (clear) => PHARMACIES.map((_, i) => (i === clear ? 0 : 1 + (i % 2)));
    expect(await pickPharmacy(ask(PHARMACIES.map(() => 0)))).toBe(PHARMACIES[0]);
    for (const i of [0, last]) expect(await pickPharmacy(ask(levels(i)))).toBe(PHARMACIES[i]);
    expect(await pickPharmacy(ask(levels(-1)))).toBe(PHARMACIES[0]); // a warning on every one
  });
  it("is the main one when testnet doesn't answer", async () => {
    expect(await pickPharmacy(async () => { throw new Error("offline"); })).toBe(PHARMACIES[0]);
  });
});
