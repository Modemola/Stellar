import { describe as group, expect, it } from "vitest";
import { Address, Keypair, SorobanDataBuilder, xdr } from "@stellar/stellar-sdk";
import { CONTRACTS, SPARE_PAUSES, pad, sparePauseNumbers } from "./chain.js";

// A paused payment names the record of the pause number its simulation saw.
// If another family pauses first, that number is taken; so the app names the
// next few as well (chain.js, sparePauseNumbers).
const key = (contract, name, val) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
  contract: new Address(contract).toScAddress(), key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), val]), durability: xdr.ContractDataDurability.persistent,
}));
const hold = (n, contract = CONTRACTS.vault) => key(contract, "Hold", xdr.ScVal.scvU64(BigInt(n)));
const account = key(CONTRACTS.vault, "Account", new Address(Keypair.random().publicKey()).toScVal());
const ids = (keys) => keys.map((k) => k.toXdr("base64"));
const padded = (method, rw) => {
  const tx = { options: { method }, simulationData: { transactionData: new SorobanDataBuilder().setReadWrite(rw).setResources(1_000_000, 0, 600).setResourceFee("100000").build() } };
  pad(tx);
  return new SorobanDataBuilder(tx.simulationTransactionData);
};

group("a payment that will be paused", () => {
  it("also names the pause numbers after its own", () => {
    expect(ids(sparePauseNumbers([account, hold(41)]))).toEqual(ids(Array.from({ length: SPARE_PAUSES }, (_, i) => hold(42 + i))));
    expect(ids(padded("pay", [account, hold(41)]).getReadWrite())).toEqual(ids([account, hold(41), ...sparePauseNumbers([hold(41)])]));
  });
  it("budgets for loading them", () => {
    const cpu = (b) => Number(JSON.parse(JSON.stringify(b.build(), (_, v) => (typeof v === "bigint" ? String(v) : v))).resources.instructions);
    expect(cpu(padded("pay", [hold(41)])) - cpu(padded("cancel", [hold(41)]))).toBe(SPARE_PAUSES * 20_000);
  });
  it("is the only call that does", () => {
    expect(padded("cancel", [account, hold(41)]).getReadWrite()).toHaveLength(2); // an existing pause: its number is known
    expect(padded("pay", [account]).getReadWrite()).toHaveLength(1); // sent at once: no pause
    expect(sparePauseNumbers([hold(41, CONTRACTS.firewall)])).toEqual([]);
  });
});
