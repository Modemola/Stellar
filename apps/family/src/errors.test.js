import { afterEach, describe as group, expect, it, vi } from "vitest";
import { SorobanDataBuilder } from "@stellar/stellar-sdk";
import { Keypair } from "@stellar/stellar-sdk";
import { CONTRACTS, ContractError, busyRetry, families, refused, unwrap, pad, padSim, validSession, TooLate, TxFailed } from "./chain.js";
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
    expect(describe(coded(2, CONTRACTS.faucet))).toMatch(/all of today's test dollars/);
    expect(describe(coded(15))).toMatch(/\$100 stays in Ada's vault/);
    expect(describe(coded(16))).toMatch(/can block straight away/);
  });
  it("names an unexpected refusal instead of hiding it", () => {
    expect(describe(coded(13))).toBe("The contract refused this (GuardianIsRecipient).");
  });
  it("turns network failures into the offline message", () => {
    expect(describe(new TypeError("Failed to fetch"))).toBe(OFFLINE);
    expect(describe(new Error("NetworkError when attempting to fetch resource."))).toBe(OFFLINE);
    for (const safari of [new Error("Load failed"), new TypeError("Load failed")]) expect(describe(safari)).toBe(OFFLINE);
  });
  it("doesn't blame testnet when one of the app's own files didn't arrive (Chrome, Firefox, Safari)", () => {
    for (const m of ["Failed to fetch dynamically imported module: https://x.test/assets/passkey-1.js", "error loading dynamically imported module: https://x.test/a.js", "Importing a module script failed."]) expect(describe(new TypeError(m))).toMatch(/^Part of this page didn't load\. Reload the page/);
  });
  it("doesn't blame the connection when the account can't pay the network fee", () => {
    expect(describe(new Error("not enough test XLM for the network fee"))).toMatch(/enough test XLM.*Friendbot.*Nothing was sent/);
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
  it("gives a passkey-signed call the same margin, fee included", () => {
    const sim = { transactionData: new SorobanDataBuilder().setResources(1000, 200, 716).setResourceFee(12000), minResourceFee: "12000" };
    padSim(sim);
    const out = sim.transactionData.build(), r = out.resources;
    expect([r.instructions, r.diskReadBytes, r.writeBytes]).toEqual([1100, 200, 716 + 1024]);
    expect(BigInt(out.resourceFee)).toBe(34000n);
    expect(sim.minResourceFee).toBe("34000"); // what the assembled transaction pays
  });
});

group("saved sessions", () => {
  const good = () => ({ vault: CONTRACTS.vault, mum: Keypair.random().secret(), tolu: Keypair.random().secret(), stage: "medicine", log: [], done: ["accounts"] });
  it("accept a well-formed session", () => expect(validSession(good())).toBe(true));
  it("reject damaged ones, so the page starts fresh instead of going blank", () => {
    for (const bad of [{ ...good(), mum: "S123" }, { ...good(), tolu: undefined }, { ...good(), log: null }, { ...good(), log: [null] }, { ...good(), stage: 3 }, { ...good(), done: "x" }]) {
      expect(validSession(bad)).toBe(false);
    }
  });
});

group("slow ledger", () => {
  it("keeps the 'hasn't confirmed yet' message as it is: the payment may still land", () => {
    const m = "Testnet hasn't confirmed ab12cd34… yet. It may still go through: check the balance in a minute before you try again.";
    expect(describe(new Error(m))).toBe(m);
  });
});

// ------------------------------------------------ signing safety (Dec 21)
import { Account, Address, Keypair as KP, Operation, TransactionBuilder, Networks as N, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { ACCOUNT_WASM_HASH, WEBAUTHN_VERIFIER, bidFor, checkBuilt, checkNewWallet, checkWasm, paidBy, setAside, withResourceFee } from "./chain.js";
import { MAX_FEE, feeOf, needsPayer, ORDINARY_MAX } from "./fees.js";
import dep from "../../../deployments/testnet.json";

function built(contractId, method, fee = "100000") {
  const src = new Account(KP.random().publicKey(), "1");
  return new TransactionBuilder(src, { fee, networkPassphrase: N.TESTNET })
    .addOperation(Operation.invokeContractFunction({ contract: contractId, function: method, args: [nativeToScVal(1, { type: "u64" })] }))
    .setTimeout(30).build();
}

/** The same call as testnet prepares it, with its footprint and a fee. */
const contractCall = (method, resourceFee = "1000") => {
  const raw = built(CONTRACTS.vault, method, "100");
  return TransactionBuilder.cloneFrom(raw, { fee: "100", networkPassphrase: N.TESTNET }).setSorobanData(new SorobanDataBuilder().setResources(1000, 0, 0).setResourceFee(resourceFee).build()).build();
};

group("a fee too big for an ordinary transaction", () => {
  const big = 6_000_000_000n; // 600 XLM; the ordinary fee field holds 429
  it("is set aside, so the call can still be assembled", () => {
    const sim = (fee) => ({ transactionData: new SorobanDataBuilder().setResourceFee(fee), minResourceFee: String(fee) });
    const usual = setAside(sim(ORDINARY_MAX));
    expect([usual.bigFee, usual.minResourceFee]).toEqual([undefined, String(ORDINARY_MAX)]);
    const huge = setAside(sim(big));
    expect([huge.bigFee, huge.minResourceFee]).toEqual([big, "100"]);
    expect(huge.transactionData.build().resourceFee).toBe(100n);
    expect(bidFor({ simulation: usual }, "as built")).toBe("as built");
  });
  it("is paid by the other key, around the same signed call", () => {
    const ada = KP.random(), tolu = KP.random();
    const call = bidFor({ simulation: { bigFee: big } }, contractCall("cancel"));
    expect([call.fee, feeOf(call), needsPayer(call)]).toEqual(["100", (big * 3n) / 2n + 10_000n, true]);
    expect(() => checkBuilt(call, CONTRACTS.vault, "cancel")).not.toThrow();
    call.sign(ada);
    const sent = paidBy(tolu, call);
    expect(sent.feeSource).toBe(tolu.publicKey());
    expect(BigInt(sent.fee)).toBeGreaterThan((big * 3n) / 2n);
    expect(sent.innerTransaction.hash().toString()).toBe(call.hash().toString());
    expect(needsPayer(contractCall("cancel", "50000"))).toBe(false);
  });
});

group("before signing", () => {
  it("accepts exactly the call the app asked for", () => {
    expect(() => checkBuilt(built(CONTRACTS.vault, "cancel"), CONTRACTS.vault, "cancel")).not.toThrow();
  });
  it("refuses another contract, another method, or a huge fee", () => {
    expect(() => checkBuilt(built(CONTRACTS.firewall, "cancel"), CONTRACTS.vault, "cancel")).toThrow(/wasn't signed/);
    expect(() => checkBuilt(built(CONTRACTS.vault, "withdraw"), CONTRACTS.vault, "cancel")).toThrow(/wasn't signed/);
    let tooHigh;
    try { checkBuilt(withResourceFee(contractCall("cancel"), MAX_FEE + 10_000_000n), CONTRACTS.vault, "cancel"); } catch (e) { tooHigh = e; }
    expect(describe(tooHigh)).toBe("Testnet asked for an unusually high fee (60001.0 test XLM), so this wasn't signed. Nothing was sent.");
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

// ------------------------------------------- the passkey signs nothing else
// A passkey-owned vault: the passkey wallet (C…) authorises Ada's calls.
const WALLET = "CAZZPEYTA2AQQ3ZRUQRHZPQ2WORVKCZRQGSZPAH3ASSNPFMO2QFVIMIL";
const PAY_ARGS = () => [nativeToScVal(WALLET, { type: "address" }), nativeToScVal(KP.random().publicKey(), { type: "address" }), nativeToScVal(9000000000n, { type: "i128" })];
function authEntry(address, contract, fn, args, subs = []) {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(new xdr.SorobanAddressCredentials({
      address: new Address(address).toScAddress(), nonce: xdr.Int64.fromString("7"), signatureExpirationLedger: 0, signature: xdr.ScVal.scvVoid(),
    })),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(new xdr.InvokeContractArgs({
        contractAddress: new Address(contract).toScAddress(), functionName: fn, args,
      })),
      subInvocations: subs,
    }),
  });
}
function passkeyCall(args, auth) {
  const src = new Account(KP.random().publicKey(), "1");
  return new TransactionBuilder(src, { fee: "100000", networkPassphrase: N.TESTNET })
    .addOperation(Operation.invokeContractFunction({ contract: CONTRACTS.vault, function: "pay", args, auth }))
    .setTimeout(30).build();
}

group("before the passkey signs", () => {
  it("accepts the wallet authorising exactly this call", () => {
    const args = PAY_ARGS();
    const tx = passkeyCall(args, [authEntry(WALLET, CONTRACTS.vault, "pay", args)]);
    expect(() => checkBuilt(tx, CONTRACTS.vault, "pay", WALLET)).not.toThrow();
  });
  it("refuses an authorisation for a different payment than the one sent", () => {
    const args = PAY_ARGS(), other = PAY_ARGS(); // same amount, another recipient
    expect(() => checkBuilt(passkeyCall(args, [authEntry(WALLET, CONTRACTS.vault, "pay", other)]), CONTRACTS.vault, "pay", WALLET)).toThrow(/wasn't signed/);
  });
  it("refuses anything nested inside, such as a token transfer", () => {
    const args = PAY_ARGS();
    const transfer = new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(new xdr.InvokeContractArgs({
        contractAddress: new Address(dep.contracts.faucet).toScAddress(), functionName: "transfer", args: [],
      })),
      subInvocations: [],
    });
    expect(() => checkBuilt(passkeyCall(args, [authEntry(WALLET, CONTRACTS.vault, "pay", args, [transfer])]), CONTRACTS.vault, "pay", WALLET)).toThrow(/wasn't signed/);
  });
  it("refuses an authorisation for someone else, or a second one", () => {
    const args = PAY_ARGS();
    const theirs = authEntry(dep.contracts.faucet, CONTRACTS.vault, "pay", args);
    expect(() => checkBuilt(passkeyCall(args, [theirs]), CONTRACTS.vault, "pay", WALLET)).toThrow(/wasn't signed/);
    const mine = authEntry(WALLET, CONTRACTS.vault, "pay", args);
    expect(() => checkBuilt(passkeyCall(args, [mine, theirs]), CONTRACTS.vault, "pay", WALLET)).toThrow(/wasn't signed/);
  });
  it("refuses a call the passkey wouldn't be asked about at all", () => {
    expect(() => checkBuilt(passkeyCall(PAY_ARGS(), []), CONTRACTS.vault, "pay", WALLET)).toThrow(/wasn't signed/);
  });
  it("accepts the newer credential shape testnet returns (address_v2)", () => {
    const args = PAY_ARGS();
    const real = passkeyCall(args, [authEntry(WALLET, CONTRACTS.vault, "pay", args)]);
    const v2 = (a) => { const j = JSON.parse(JSON.stringify(a)); j.credentials = { address_v2: j.credentials.address }; return { toJSON: () => j }; };
    const fake = { toEnvelope: () => real.toEnvelope(), operations: [{ ...real.operations[0], auth: real.operations[0].auth.map(v2) }], fee: real.fee };
    expect(() => checkBuilt(fake, CONTRACTS.vault, "pay", WALLET)).not.toThrow();
  });
});

group("saved sessions with a passkey", () => {
  const base = () => ({ mum: KP.random().secret(), tolu: KP.random().secret(), log: [], stage: "new" });
  it("accepts a passkey still to be made, and a made one", () => {
    expect(validSession({ ...base(), passkey: {} })).toBe(true);
    expect(validSession({ ...base(), passkey: { contractId: WALLET, credentialId: "AbCdEf0123456789_-xyz" } })).toBe(true);
  });
  it("rejects a damaged passkey entry instead of using it", () => {
    for (const passkey of [null, [], "x", { contractId: "GABC", credentialId: "AbCdEf0123456789" }, { contractId: WALLET }, { contractId: WALLET, credentialId: "<script>" }]) {
      expect(validSession({ ...base(), passkey })).toBe(false);
    }
  });
});

group("passkey prompts", () => {
  it("a closed or timed-out passkey prompt is not a network fault", () => {
    const e = new Error("NotAllowedError: The operation either timed out or was not allowed.");
    expect(describe(e)).toBe("The passkey request was cancelled or timed out. Nothing was sent.");
    expect(describe(new Error("The passkey request was cancelled. Nothing was sent."))).toMatch(/cancelled/);
  });
});

group("a transaction the ledger rejected", () => {
  it("says nothing was sent, in plain words", () => {
    const m = describe(new TxFailed("Transaction failed (8c27bb657260b99093602ef3b963d5f69a3db65fdaf363819c4c2a981d6a99c8)"));
    expect(m).toBe("Testnet was busy and didn't accept this, so nothing was sent. Please try again.");
    expect(m).not.toMatch(/[0-9a-f]{64}/);
  });
});

import { Chain } from "./chain.js";
group("a payment Ada approved with her passkey, and the ledger rejects", () => {
  // Her approval is public by then and still unused: a second one would leave
  // two good ones, and whoever is paid could send the first as well.
  afterEach(() => vi.restoreAllMocks());
  const passkeyChain = (outcomes) => {
    vi.spyOn(Math, "random").mockReturnValue(0); // the shortest wait between tries
    const args = PAY_ARGS(), c = Object.create(Chain.prototype);
    const signAuth = vi.fn(async () => ["her signature"]);
    Object.defineProperty(c, "mumId", { value: WALLET });
    c.passkey = async () => ({ signAuth });
    c.feeKeySend = vi.fn(async ({ check }) => {
      const x = outcomes.shift();
      if (x.beforeSending) throw x.beforeSending;
      check(tx.built); // it is sent right after this
      if (x instanceof Error) throw x;
      return x;
    });
    const tx = { built: passkeyCall(args, [authEntry(WALLET, CONTRACTS.vault, "pay", args)]), options: { contractId: CONTRACTS.vault, method: "pay" } };
    return { c, tx, signAuth };
  };
  it("sends the same approval again, without asking her twice", async () => {
    const { c, tx, signAuth } = passkeyChain([new TxFailed("busy"), new TxFailed("busy"), { hash: "h" }]);
    expect(await c.passkeySend(tx)).toEqual({ hash: "h" });
    expect(signAuth).toHaveBeenCalledTimes(1);
    expect(c.feeKeySend.mock.calls.map(([x]) => x.auth)).toEqual([["her signature"], ["her signature"], ["her signature"]]);
  });
  it("gives up after three tries, and at once when it can't know what happened", async () => {
    const busy = passkeyChain([1, 2, 3, 4].map(() => new TxFailed("busy")));
    await expect(busy.c.passkeySend(busy.tx)).rejects.toBeInstanceOf(TxFailed);
    expect(busy.c.feeKeySend).toHaveBeenCalledTimes(3);
    const slow = passkeyChain([new Error("Testnet hasn't confirmed abcdef01… yet."), { hash: "h" }]);
    await expect(slow.c.passkeySend(slow.tx)).rejects.toThrow("hasn't confirmed");
    expect(slow.c.feeKeySend).toHaveBeenCalledTimes(1);
  });
  it("says that the approval is still good, whatever went wrong after it was sent", async () => {
    for (const x of [new TypeError("Failed to fetch"), new Error("Request failed with status code 503"), new Error("Testnet hasn't confirmed abcdef01… yet."), new ContractError(5, CONTRACTS.vault)]) {
      const { c, tx } = passkeyChain([new TxFailed("busy"), { beforeSending: x }]);
      await expect(c.passkeySend(tx), x.message).rejects.toMatchObject({ message: x.message, stillApproved: true });
    }
    const unsent = passkeyChain([{ beforeSending: new TypeError("Failed to fetch") }]);
    const e = await unsent.c.passkeySend(unsent.tx).catch((x) => x);
    expect(e.stillApproved).toBeUndefined(); // it never left this page: try again at once
  });
  it("makes only a payment wait for that: an undo can safely be tried again at once", async () => {
    const lost = Object.assign(new TxFailed("busy"), { stillApproved: true });
    const c = Object.create(Chain.prototype);
    Object.assign(c, { s: { passkey: {} }, queues: new Map(), passkeySend: async () => { throw lost; } });
    Object.defineProperties(c, { mum: { value: KP.random() }, usesPasskey: { value: true } });
    expect(describe(lost)).toBe("Testnet was busy and didn't accept this, so nothing was sent. Please try again.");
    const e = await c.submit({}, "GTO", 900).catch((x) => x);
    expect(e.mayLand).toBe(true);
    expect(describe(e)).toMatch(/nothing was sent.*wait 5 minutes and check the balance/);
    const late = Object.assign(new TooLate("late"), { mayLand: true }); // never "please try again"
    expect(describe(late)).toMatch(/wait 5 minutes/);
    expect(describe(Object.assign(new Error("Testnet hasn't confirmed ab12cd34… yet."), { mayLand: true }))).toMatch(/may still go through, so wait 5 minutes/);
  });
});

group("words that aren't ours", () => {
  it("says what the faucet's limits really are", () => {
    expect(describe(new ContractError(1, CONTRACTS.faucet))).toMatch(/once an hour/);
    expect(describe(new ContractError(2, CONTRACTS.faucet))).toMatch(/all of today's test dollars/);
  });
  it("never shows a server's own sentence as if the app had said it", () => {
    const lie = "Friendbot needs your secret key. This payment hasn't confirmed: an unusually high fee is due at evil.example";
    for (const e of [{ code: -1, message: lie }, new Error(`Transaction simulation failed: "${lie}"`), lie]) {
      expect(describe(e)).toMatch(/^Something went wrong on testnet: /);
    }
  });
});

group("a payment the ledger rejects", () => {
  // A Chain with its network calls replaced: the first send is rejected by
  // the ledger (as when the network's answer changed meanwhile).
  const fake = (passkey, wallet) => {
    const c = Object.create(Chain.prototype);
    Object.assign(c, { s: { passkey }, wallet, queues: new Map(), calls: [] });
    Object.defineProperties(c, { mum: { value: KP.random() }, mumId: { value: "GMUM" } });
    c.send = c.passkeySend = c.walletSend = async () => { c.calls.push("first"); throw new TxFailed("Transaction failed"); };
    c.write = async (id, kp, method) => { c.calls.push(`again:${method}`); return { hash: "h" }; };
    c.onRetry = () => c.calls.push("told Ada");
    return c;
  };
  it("with a wallet that shows its own prompt: tells Ada why, then asks once more", async () => {
    const c = fake(false, { asksWithoutTap: true });
    expect(await c.submit({}, "GTO", 900)).toEqual({ hash: "h" });
    expect(c.calls).toEqual(["first", "told Ada", "again:pay"]);
  });
  it("with a passkey: never asks for a second approval while the first one is good", async () => {
    // Whoever is paid could send both.
    const c = fake(true);
    await expect(c.submit({}, "GTO", 900)).rejects.toThrow("Transaction failed");
    expect(c.calls).toEqual(["first"]);
  });
  it("with a browser key: simulates again without a word", async () => {
    const c = fake(false);
    await c.submit({}, "GTO", 900);
    expect(c.calls).toEqual(["first", "again:pay"]);
  });
  it("any other error is not retried", async () => {
    const c = fake(true);
    c.passkeySend = async () => { throw new Error("NotAllowedError"); };
    await expect(c.submit({}, "GTO", 900)).rejects.toThrow("NotAllowedError");
    expect(c.calls).toEqual([]);
  });
});

group("before Ada's passkey wallet is created", () => {
  const feeKey = KP.random().publicKey(), key = xdr.ScVal.scvBytes(Buffer.alloc(65, 4));
  const signer = (verifier = WEBAUTHN_VERIFIER) => xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("External"), new Address(verifier).toScVal(), key]);
  const create = ({ from = feeKey, code = ACCOUNT_WASM_HASH, signers = [signer()], policies = [] } = {}) => new TransactionBuilder(new Account(feeKey, "1"), { fee: "1000", networkPassphrase: N.TESTNET })
    .addOperation(Operation.createCustomContract({ address: new Address(from), wasmHash: Buffer.from(code, "hex"), salt: Buffer.alloc(32, 1), constructorArgs: [xdr.ScVal.scvVec(signers), xdr.ScVal.scvMap(policies)] }))
    .setTimeout(30).build();
  it("accepts the audited code with one passkey as its only signer", () => {
    expect(() => checkNewWallet(create(), feeKey)).not.toThrow();
  });
  it("refuses other code, a second signer, another verifier, a policy or another call", () => {
    const policy = new xdr.ScMapEntry({ key: new Address(CONTRACTS.vault).toScVal(), val: xdr.ScVal.scvVoid() });
    for (const bad of [{ code: "ab".repeat(32) }, { signers: [signer(), signer()] }, { signers: [] }, { signers: [signer(CONTRACTS.vault)] }, { policies: [policy] }, { from: KP.random().publicKey() }]) {
      expect(() => checkNewWallet(create(bad), feeKey), JSON.stringify(Object.keys(bad))).toThrow(/wasn't signed/);
    }
    expect(() => checkNewWallet(built(CONTRACTS.vault, "open"), feeKey)).toThrow(/wasn't signed/);
  });
});
