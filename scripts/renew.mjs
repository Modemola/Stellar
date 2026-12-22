// Prepays storage rent, so that a quiet week never lands on the next visitor.
//
// Every contract here tops up its own storage when it is called, and the
// caller pays for the days since the last top-up. For contract code that is a
// few XLM a day at testnet's current rate: after two idle days, opening a
// vault would cost more than the 5 XLM the app agrees to sign for. Extending
// everything shared to the network's maximum (about 180 days) means no
// visitor pays that top-up for about 120 days.
//
// Anyone can run this for any contract: it needs no permission, only fees.
//   npm run renew
import { Address, BASE_FEE, Operation, SorobanDataBuilder, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { PASSPHRASE, fundedKey, server } from "./lib.mjs";

const DAY_LEDGERS = 17_280;
/** The network's limit is 3,110,400 ledgers including the current one. */
const MAX_TTL = 3_110_399;
/** Contracts top themselves up below 59 days; warn well before that. */
export const LOW_DAYS = 75;
/** Close enough to the maximum that renewing again isn't worth a transaction. */
const FULL_DAYS = 175;

const data = (id, key) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
  contract: new Address(id).toScAddress(), key, durability: xdr.ContractDataDurability.persistent,
}));
const record = (name, who) => xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), new Address(who).toScVal()]);

/** Everything visitors share: [label, ledger key] for each instance, each
 *  contract's code, the wallets' roles and the demo accounts' records. */
export function sharedEntries(dep) {
  const out = [];
  for (const [name, id] of Object.entries(dep.contracts)) {
    out.push([`${name} instance`, data(id, xdr.ScVal.scvLedgerKeyContractInstance())]);
    const hash = dep.wasmHashes[name];
    if (hash) out.push([`${name} code`, xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(hash, "hex") }))]);
  }
  const { firewall, vault, pocket } = dep.contracts;
  for (const [name, id] of Object.entries({ vault, pocket })) {
    if (id) out.push([`${name} role`, data(firewall, record("Vault", id))]);
  }
  const spares = Object.fromEntries((dep.sparePharmacies ?? []).map((p, i) => [`spare ${i + 1}`, p]));
  for (const [name, { address: who }] of Object.entries({ ...dep.payees, ...spares })) {
    out.push([`${name} record`, data(firewall, record("Recipient", who))]);
  }
  return out;
}

/** Days each entry has left; null if the ledger doesn't hold it. */
export async function daysLeft(entries) {
  const { entries: found, latestLedger } = await server.getLedgerEntries(...entries.map(([, k]) => k));
  const live = new Map(found.map((e) => [e.key.toXDR("base64"), e.liveUntilLedgerSeq]));
  return entries.map(([label, k]) => {
    const until = live.get(k.toXDR("base64"));
    return [label, until === undefined ? null : (until - latestLedger) / DAY_LEDGERS];
  });
}

/** Extend each entry that isn't already near the maximum, one transaction
 *  each (the fee field can't hold the rent of several pieces of code). */
export async function renew(entries, kp) {
  let paid = 0;
  const left = new Map(await daysLeft(entries));
  for (const [label, key] of entries) {
    if (left.get(label) === null) throw new Error(`${label} isn't on the ledger`);
    if (left.get(label) > FULL_DAYS) continue;
    const tx = await server.prepareTransaction(
      new TransactionBuilder(await server.getAccount(kp.publicKey()), { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
        .addOperation(Operation.extendFootprintTtl({ extendTo: MAX_TTL }))
        .setSorobanData(new SorobanDataBuilder().setReadOnly([key]).build())
        .setTimeout(60).build(),
    );
    tx.sign(kp);
    const sent = await server.sendTransaction(tx);
    if (sent.status === "ERROR") throw new Error(`${label}: ${JSON.stringify(sent.errorResult)}`);
    const got = await server.pollTransaction(sent.hash, { attempts: 40 });
    if (got.status !== "SUCCESS") throw new Error(`${label}: ${got.status} ${sent.hash}`);
    const fee = Number(got.resultXdr.feeCharged) / 1e7;
    paid += fee;
    console.log(`${label.padEnd(18)} ${fee.toFixed(3).padStart(9)} XLM  ${sent.hash}`);
  }
  return paid;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dep = JSON.parse(readFileSync(new URL("../deployments/testnet.json", import.meta.url), "utf8"));
  const entries = sharedEntries(dep);
  const show = async (title) => {
    console.log(title);
    for (const [label, d] of await daysLeft(entries)) console.log(`  ${label.padEnd(18)} ${d === null ? "missing" : d.toFixed(1) + " days"}`);
  };
  await show("Before:");
  const paid = await renew(entries, await fundedKey());
  if (!paid) console.log("Already prepaid: nothing to do.");
  else {
    await show("After:");
    console.log(`Paid ${paid.toFixed(2)} test XLM.`);
  }
}
