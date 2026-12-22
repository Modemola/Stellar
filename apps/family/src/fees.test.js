import { describe as group, expect, it, vi } from "vitest";
import { Account, Keypair } from "@stellar/stellar-sdk";
import { Purse } from "./chain.js";
import { MAX_REFILLS, friendbot } from "./fees.js";

const XLM = 10_000_000n;
/** A purse on a pretend network: Friendbot gives 10,000, merges add up. */
function purse(start) {
  const key = Keypair.random(), net = { balance: start * XLM, funded: new Set(), merges: [] };
  const p = new Purse({
    key,
    server: { getAccountEntry: async () => ({ balance: net.balance }), getAccount: async (a) => new Account(a, "1") },
    fund: vi.fn(async (a) => { net.funded.add(a); }),
    submit: vi.fn(async (tx) => {
      net.merges.push(tx);
      for (const op of tx.operations) {
        expect(op.type).toBe("accountMerge");
        expect(op.destination).toBe(key.publicKey());
        expect(net.funded.delete(op.source)).toBe(true); // funded, and only once
        net.balance += 10_000n * XLM;
      }
      expect(tx.signatures).toHaveLength(tx.operations.length);
    }),
  });
  return { p, net };
}

group("the account that pays big fees", () => {
  it("pays from what it has when that is enough", async () => {
    const { p, net } = purse(10_000n);
    (await p.reserve(900n * XLM))();
    expect(net.merges).toHaveLength(0);
  });
  it("tops itself up once, with enough for the next call too", async () => {
    const { p, net } = purse(100n);
    for (let i = 0; i < 2; i++) { const paid = await p.reserve(7_000n * XLM); net.balance -= 7_000n * XLM; paid(); }
    expect(net.merges.map((tx) => tx.operations.length)).toEqual([2]);
  });
  it("gives the top-up time enough when this device's clock is slow", async () => {
    const { p, net } = purse(0n);
    p.behind = () => 3600;
    (await p.reserve(50n * XLM))();
    expect(net.merges[0].timeBounds.maxTime - Date.now() / 1000).toBeGreaterThan(3600 + 110);
  });
  it("never counts the same money for two payments at once", async () => {
    const { p, net } = purse(10_000n);
    const [a, b] = await Promise.all([p.reserve(6_000n * XLM), p.reserve(6_000n * XLM)]);
    expect(net.merges).toHaveLength(1);
    a(); b();
    expect(p.promised).toBe(0n);
  });
  it("stops at a limit, says why, and still works afterwards", async () => {
    const { p, net } = purse(0n);
    await expect(p.reserve(BigInt(MAX_REFILLS + 1) * 10_000n * XLM)).rejects.toThrow(/unusually high fee .*nothing was sent/);
    expect(p.fund).not.toHaveBeenCalled();
    (await p.reserve(50n * XLM))();
    expect(net.merges).toHaveLength(1);
  });
});

group("asking Friendbot for test XLM", () => {
  const says = (...answers) => vi.fn(async () => {
    const a = answers.shift();
    if (a instanceof Error) throw a;
    return { ok: a[0] === 200, status: a[0], text: async () => a[1] ?? "" };
  });
  it("asks again after a slow or lost answer, and accepts that the account was filled all the same", async () => {
    for (const reply of ["account already funded to starting balance", "createAccountAlreadyExist (AAAA=)"]) {
      const ask = says([504, "timeout"], new TypeError("Failed to fetch"), [400, reply]);
      await expect(friendbot("GABC", ask, 0)).resolves.toBeUndefined();
      expect(ask).toHaveBeenCalledTimes(3);
    }
  });
  it("gives up after four tries, with the reason", async () => {
    const down = says(...Array(4).fill([503, "down"]));
    await expect(friendbot("GABC", down, 0)).rejects.toThrow(/Friendbot.*isn't answering right now \(503\)/);
    expect(down).toHaveBeenCalledTimes(4);
  });
  it("says so soon when there is no connection", async () => {
    const offline = says(...Array(4).fill(new TypeError("Failed to fetch")));
    await expect(friendbot("GABC", offline, 0)).rejects.toThrow("Failed to fetch");
    expect(offline).toHaveBeenCalledTimes(2);
    vi.useFakeTimers();
    const silent = vi.fn(async () => { vi.advanceTimersByTime(30_000); throw new Error("timed out"); });
    await expect(friendbot("GABC", silent, 0)).rejects.toThrow("timed out");
    expect(silent).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
