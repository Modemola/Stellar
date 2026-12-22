import { afterEach, beforeEach, describe as group, expect, it, vi } from "vitest";
import { Keypair, rpc } from "@stellar/stellar-sdk";

const kit = vi.hoisted(() => ({ connectWallet: null }));
vi.mock("smart-account-kit", () => ({ SmartAccountKit: class { connectWallet(...args) { return kit.connectWallet(...args); } }, LocalStorageAdapter: class {} }));
import { RPC, TimedOut } from "./chain.js";
import { Passkey } from "./passkey.js";

beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

group("the passkey wallet, when testnet doesn't answer", () => {
  it("gives up on a look-up nobody answers, and can be asked again", async () => {
    const p = new Passkey(Keypair.random(), { credentialId: "x", contractId: "C" }), got = [];
    kit.connectWallet = () => new Promise(() => {});
    p.connect().catch((e) => got.push(e));
    await vi.advanceTimersByTimeAsync(21_000);
    expect(got).toEqual([expect.any(TimedOut)]);
    kit.connectWallet = async () => {};
    await expect(p.connect()).resolves.toBeUndefined();
  });
  it("doesn't call a dropped connection a missing account (the kit makes its own RPC client)", async () => {
    vi.stubGlobal("fetch", async () => { throw new TypeError("Failed to fetch"); });
    await expect(new rpc.Server(RPC).getAccount(Keypair.random().publicKey())).rejects.toThrow("Failed to fetch");
  });
});
