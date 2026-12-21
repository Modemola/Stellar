import { describe as group, expect, it } from "vitest";
import { SorobanDataBuilder } from "@stellar/stellar-sdk";
import { Keypair } from "@stellar/stellar-sdk";
import { CONTRACTS, ContractError, busyRetry, families, refused, unwrap, pad, validSession } from "./chain.js";
import { describe, OFFLINE } from "./errors.js";

// The shape testnet really returns when a contract refuses (checked against
// vault.account for an unknown owner): the code is only in the error string,
// and the SDK's decoded result is Err({ message: "" }).
const refusal = (code) => ({ simulation: { error: `HostError: Error(Contract, #${code})\n\nEvent log...`, events: [] }, result: { isOk: () => false, isErr: () => true, unwrapErr: () => ({ message: "" }) } });

group("contract refusals", () => {
  it("are read from the simulation, with the vault's error name", () => {
    expect(() => refused(refusal(4), CONTRACTS.vault)).toThrow(ContractError);
    try { refused(refusal(4), CONTRACTS.vault); } catch (e) { expect(e.code).toBe(4); expect(e.kind).toBe("InsufficientFunds"); expect(e.message).toBe("Error(Contract, #4) InsufficientFunds"); }
  });
  it("keep the ledger's Error(Contract, #n) form, which the app matches on", () => {
    try { refused(refusal(6), CONTRACTS.vault); } catch (e) { expect(/Error\(Contract, #6\)/.test(e.message)).toBe(true); expect(e.kind).toBe("NoHold"); }
  });
  it("name firewall and faucet errors too", () => {
    try { refused(refusal(3), CONTRACTS.firewall); } catch (e) { expect(e.kind).toBe("AmountTooSmall"); }
    try { refused(refusal(5), CONTRACTS.firewall); } catch (e) { expect(e.kind).toBe("VerifiedByOther"); }
    try { refused(refusal(15), CONTRACTS.vault); } catch (e) { expect(e.kind).toBe("StakeLocked"); }
    try { refused(refusal(16), CONTRACTS.vault); } catch (e) { expect(e.kind).toBe("GuardianTooNew"); }
    try { refused(refusal(1), CONTRACTS.faucet); } catch (e) { expect(e.kind).toBe("TooSoon"); }
  });
  it("leave successful and non-contract simulations alone", () => {
    expect(() => refused({ simulation: { result: {}, transactionData: {} } }, CONTRACTS.vault)).not.toThrow();
    expect(() => refused({ simulation: { error: "HostError: Error(Budget, ExceededLimit)" } }, CONTRACTS.vault)).not.toThrow();
    expect(() => refused({}, CONTRACTS.vault)).not.toThrow();
  });
  it("never become [object Object], even from an Err with an empty message", () => {
    expect(() => unwrap(refusal(4).result)).toThrow(ContractError);
    try { unwrap(refusal(4).result); } catch (e) { expect(e.message).not.toMatch(/object Object/); }
  });
});

group("describe(error)", () => {
  const coded = (code, id = CONTRACTS.vault) => new ContractError(code, id);
  it("explains each refusal a visitor can hit in plain words", () => {
    expect(describe(coded(4))).toBe("Ada's vault doesn't have enough for that right now.");
    expect(describe(coded(9))).toMatch(/20 payments paused/);
    expect(describe(coded(6))).toBe("That payment was already settled.");
    expect(describe(coded(1, CONTRACTS.faucet))).toMatch(/faucet/);
    expect(describe(coded(15))).toMatch(/\$100 stays in Ada's vault/);
    expect(describe(coded(16))).toMatch(/can block straight away/);
  });
  it("names an unexpected refusal instead of hiding it", () => {
    expect(describe(coded(13))).toBe("The contract refused this (GuardianIsRecipient).");
  });
  it("turns network failures into the offline message", () => {
    expect(describe(new TypeError("Failed to fetch"))).toBe(OFFLINE);
    expect(describe(new Error("NetworkError when attempting to fetch resource."))).toBe(OFFLINE);
  });
  it("never shows [object Object], undefined or an empty sentence", () => {
    for (const e of [{}, { code: -32600 }, null, undefined, new Error(""), "", Object.create(null)]) {
      const t = describe(e);
      expect(t).not.toMatch(/object Object|undefined|null/);
      expect(t.length).toBeGreaterThan(20);
    }
    expect(describe({ code: -32600, message: "bad request" })).toBe("Something went wrong on testnet: bad request");
  });
});

group("helpers", () => {
  it("count families, with the firewall's cap shown as 32+", () => {
    expect(families(1)).toBe("1 family"); expect(families(2)).toBe("2 families"); expect(families(32)).toBe("32+ families"); expect(families(40)).toBe("32+ families");
  });
  it("retry a busy testnet, but not other errors", async () => {
    let n = 0;
    expect(await busyRetry(async () => { if (++n < 3) throw new Error("queue full; retry later"); return "ok"; }, 4)).toBe("ok");
    expect(n).toBe(3);
    n = 0;
    await expect(busyRetry(async () => { n++; throw new Error("Error(Contract, #4)"); })).rejects.toThrow("#4");
    expect(n).toBe(1);
  });
});

group("resource margin", () => {
  it("adds 10% CPU, 1 KB of writes and pays for it in the fee", () => {
    const d = new SorobanDataBuilder().setResources(1000, 200, 716).setResourceFee(12000).build();
    const tx = { simulationData: { transactionData: d } };
    pad(tx);
    const out = tx.simulationTransactionData, r = out.resources; // plain properties in this SDK
    expect(r.instructions).toBe(1100);
    expect(r.diskReadBytes).toBe(200);
    expect(r.writeBytes).toBe(716 + 1024);
    expect(BigInt(out.resourceFee)).toBe(34000n);
  });
});

group("saved sessions", () => {
  const good = () => ({ vault: CONTRACTS.vault, mum: Keypair.random().secret(), tolu: Keypair.random().secret(), stage: "medicine", log: [], done: ["accounts"] });
  it("accept a well-formed session", () => expect(validSession(good())).toBe(true));
  it("reject damaged ones, so the page starts fresh instead of going blank", () => {
    for (const bad of [{ ...good(), mum: "S123" }, { ...good(), tolu: undefined }, { ...good(), log: null }, { ...good(), stage: 3 }, { ...good(), done: "x" }]) {
      expect(validSession(bad)).toBe(false);
    }
  });
});

group("slow ledger", () => {
  it("keeps the 'hasn't confirmed yet' message as it is: the payment may still land", () => {
    const m = "Testnet hasn't confirmed ab12cd34… yet. Refresh in a minute to see if it went through.";
    expect(describe(new Error(m))).toBe(m);
  });
});

// ------------------------------------------------ signing safety (Dec 21)
import { Account, Keypair as KP, Operation, TransactionBuilder, Networks as N, nativeToScVal } from "@stellar/stellar-sdk";
import { checkBuilt, checkWasm, MAX_FEE } from "./chain.js";
import dep from "../../../deployments/testnet.json";

function built(contractId, method, fee = "100000") {
  const src = new Account(KP.random().publicKey(), "1");
  return new TransactionBuilder(src, { fee, networkPassphrase: N.TESTNET })
    .addOperation(Operation.invokeContractFunction({ contract: contractId, function: method, args: [nativeToScVal(1, { type: "u64" })] }))
    .setTimeout(30).build();
}

group("before signing", () => {
  it("accepts exactly the call the app asked for", () => {
    expect(() => checkBuilt(built(CONTRACTS.vault, "cancel"), CONTRACTS.vault, "cancel")).not.toThrow();
  });
  it("refuses another contract, another method, or a huge fee", () => {
    expect(() => checkBuilt(built(CONTRACTS.firewall, "cancel"), CONTRACTS.vault, "cancel")).toThrow(/wasn't signed/);
    expect(() => checkBuilt(built(CONTRACTS.vault, "withdraw"), CONTRACTS.vault, "cancel")).toThrow(/wasn't signed/);
    expect(() => checkBuilt(built(CONTRACTS.vault, "cancel", String(MAX_FEE + 1n)), CONTRACTS.vault, "cancel")).toThrow(/wasn't signed/);
  });
  it("refuses authorisation that would need another signature", () => {
    const b = built(CONTRACTS.vault, "cancel");
    const fake = { operations: [{ ...b.operations[0], auth: [{ toJSON: () => ({ credentials: { address: { address: "G…" } } }) }] }], fee: b.fee };
    expect(() => checkBuilt(fake, CONTRACTS.vault, "cancel")).toThrow(/wasn't signed/);
  });
  it("trusts contract code only if it matches the pinned hash", () => {
    const wasm = new Uint8Array([0, 97, 115, 109]);
    const pinned = Uint8Array.from(Buffer.from(dep.wasmHashes.vault, "hex"));
    expect(checkWasm(CONTRACTS.vault, wasm, pinned)).toBe(wasm);
    expect(() => checkWasm(CONTRACTS.vault, wasm, new Uint8Array(32))).toThrow(/pinned/);
    expect(() => checkWasm("CUNKNOWN", wasm, pinned)).toThrow(/pinned/);
  });
});
