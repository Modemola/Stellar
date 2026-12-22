// A second wallet writes to the same firewall, on testnet.
//
// Pocket (contracts/pocket) stands in for another wallet company: a
// separately written, one-person wallet that uses only the firewall's public
// interface. This script:
//   1. deploys Pocket from a fresh key (Pocket has no admin, so the key is
//      worthless afterwards and is not kept);
//   2. has the firewall's 2-of-3 council register it, the same way a real
//      partner wallet would be added (it counts after the public delay);
//   3. plays Bola's story in Pocket: her $900 to the scam account is paused
//      because of blocks made in the Pause app; she reports it, and the
//      firewall now lists blocks from two different wallets;
//   4. shows Pocket can't smear the demo pharmacy: a large payment to it is
//      paused for Bola's sake, but her report warns nobody.
// Writes deployments/testnet-pocket.json and adds Pocket to testnet.json.
//
//   stellar contract build && cd scripts && npm run pocket      (~2 minutes)
import {
  Address, Asset, BASE_FEE, Keypair, Operation, StrKey, TransactionBuilder, contract, nativeToScVal, xdr,
} from "@stellar/stellar-sdk";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { client, dollars, fundedKey, invoke, read, submitOps, EXPLORER, PASSPHRASE, RPC_URL } from "./lib.mjs";
import { renew, sharedEntries } from "./renew.mjs";

const DEP = "../deployments/testnet.json";
const dep = JSON.parse(readFileSync(DEP, "utf8"));
const tb = { TransactionBuilder, BASE_FEE };
const { firewall, faucet, token } = dep.contracts;
const SCAM = dep.payees.scam.address;
const PHARMACY = dep.payees.pharmacy.address;
const steps = [];
const step = (what, hash, note = "") => {
  steps.push({ what, tx: hash, ...(note ? { note } : {}) });
  console.log(`OK  ${what}${note ? ` (${note})` : ""}\n    ${EXPLORER}/tx/${hash}`);
};
const must = (ok, msg) => { if (!ok) throw new Error(msg); };
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));

// Testnet clocks, like the vault's; realistic values are in the contract tests.
const CONFIG = {
  hold_long: 600n, hold_short: 120n, max_reports: 3, min_age: 10n, min_payments: 1,
  min_stake: dollars(100), signal_window: 30n * 24n * 3600n,
};

// 1. Deploy.
const deployer = await fundedKey();
const wasm = readFileSync("../target/wasm32v1-none/release/pocket.wasm");
const wasmHash = createHash("sha256").update(wasm).digest();
step("Pocket's code uploaded", (await submitOps(deployer, [Operation.uploadContractWasm({ wasm })], tb)).hash);
const u32 = (v) => nativeToScVal(v, { type: "u32" }), u64 = (v) => nativeToScVal(v, { type: "u64" }), i128 = (v) => nativeToScVal(v, { type: "i128" });
const cfg = xdr.ScVal.scvMap(Object.entries({
  hold_long: u64(CONFIG.hold_long), hold_short: u64(CONFIG.hold_short), max_reports: u32(CONFIG.max_reports),
  min_age: u64(CONFIG.min_age), min_payments: u32(CONFIG.min_payments), min_stake: i128(CONFIG.min_stake),
  signal_window: u64(CONFIG.signal_window),
}).map(([k, val]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val })));
const created = await submitOps(deployer, [Operation.createCustomContract({
  address: new Address(deployer.publicKey()),
  wasmHash,
  constructorArgs: [new Address(firewall).toScVal(), new Address(token).toScVal(), cfg],
  salt: createHash("sha256").update("pocket" + Date.now()).digest(),
})], tb);
const pocket = StrKey.encodeContract(Address.fromScVal(created.got.returnValue).toBuffer());
step(`Pocket deployed: ${pocket}`, created.hash);

// 2. The council registers it: two of its three members sign.
const members = [1, 2].map((n) => JSON.parse(readFileSync(`../.stellar/council-${n}.json`, "utf8")));
const councilId = members[0].account;
must(councilId === dep.admin.firewall, "council files don't match the deployment");
const fwCouncil = await contract.Client.from({
  contractId: firewall, networkPassphrase: PASSPHRASE, rpcUrl: RPC_URL, publicKey: councilId,
  signTransaction: async (txXdr) => {
    const tx = TransactionBuilder.fromXDR(txXdr, PASSPHRASE);
    tx.sign(...members.map((m) => Keypair.fromSecret(m.secret)));
    return { signedTxXdr: tx.toXDR() };
  },
});
const reg = await invoke(fwCouncil, "set_vault", { vault: pocket, allowed: true });
step("the council (2 of 3 signatures) registers Pocket with the firewall", reg.hash);
const fw = await client(firewall, deployer); // reads only
process.stdout.write(`    (waiting ${dep.params.firewallRoleDelaySecs}s: a new wallet counts only after a public delay)`);
while (!(await read(fw, "is_vault", { vault: pocket }))) await sleep(5);
console.log(" active");

// 3. Bola uses Pocket.
const bola = await fundedKey();
const me = bola.publicKey();
await submitOps(bola, [Operation.changeTrust({ asset: new Asset(dep.token.code, dep.token.issuer) })], tb, { classic: true });
step("Bola claims $2,000 test dollars", (await invoke(await client(faucet, bola), "claim", { to: me })).hash);
const pk = await client(pocket, bola);
step("Bola opens a Pocket", (await invoke(pk, "open", { owner: me })).hash);
step("Bola puts $2,000 in it", (await invoke(pk, "deposit", { owner: me, amount: dollars(2000) })).hash);
let r = await invoke(pk, "pay", { owner: me, to: PHARMACY, amount: dollars(30) });
must(r.result.sent, "the pharmacy should be paid at once");
step("Bola pays the pharmacy $30: sent at once (Pocket reads the same firewall)", r.hash);

const writers = async () => {
  const rec = await read(fw, "recipient", { recipient: SCAM });
  return { flags: rec.blocks.length, wallets: new Set(rec.blocks.map((b) => b.vault)) };
};
const before = await writers();
must(!before.wallets.has(pocket), "Pocket can't have written yet");
r = await invoke(pk, "pay", { owner: me, to: SCAM, amount: dollars(900) });
must(!r.result.sent && r.result.verdict.level === 2, "the scam payment should be paused as danger");
step(`Bola sends $900 to "Bank Security Team": paused as danger, because of ${r.result.verdict.flags} blocks made in the Pause app`, r.hash);
const scamHold = r.result.hold;

await sleep(Number(CONFIG.min_age) + 2); // Bola's report counts once her Pocket is established
const rep = await invoke(pk, "report", { owner: me, hold: scamHold });
must(rep.result > 0, "Bola's report should warn the network");
const after = await writers();
must(after.wallets.has(pocket) && after.wallets.has(dep.contracts.vault), "the firewall should list both wallets");
step(`Bola reports it: money back, and the firewall now holds blocks from ${after.wallets.size} wallets`, rep.hash, `${after.flags} families`);

// 4. Pocket can't smear the pharmacy.
r = await invoke(pk, "pay", { owner: me, to: PHARMACY, amount: dollars(1500) });
must(!r.result.sent && r.result.verdict.flags === 0 && !r.result.verdict.new_to_network, "a large payment is paused for Bola's sake only");
step("Bola sends the pharmacy $1,500: paused, but only because it is most of her money", r.hash);
const rep2 = await invoke(pk, "report", { owner: me, hold: r.result.hold });
must(rep2.result === 0, "a report on a clean known shop must warn nobody");
const pharm = await read(fw, "check", { recipient: PHARMACY, amount: dollars(30), typical: 0n, balance: 0n });
must(pharm.level === 0 && pharm.flags === 0, "the pharmacy must stay clear");
step("Bola reports it anyway: money back, nobody warned, the pharmacy is still clear", rep2.hash);

// Record it.
writeFileSync("../deployments/testnet-pocket.json", JSON.stringify({
  ranAt: new Date().toISOString(),
  purpose: "A second, separately written wallet (contracts/pocket) registered by the firewall council: it reads the warnings Pause families wrote, and its own report is added to the same record.",
  pocket, wasmHash: wasmHash.toString("hex"), config: Object.fromEntries(Object.entries(CONFIG).map(([k, v]) => [k, Number(v)])),
  scam: SCAM, flagsBefore: before.flags, flagsAfter: after.flags, wallets: [...after.wallets], steps,
}, null, 2) + "\n");
dep.contracts.pocket = pocket;
dep.wasmHashes.pocket = wasmHash.toString("hex");
dep.txs.pocket_deploy = created.hash;
dep.txs.pocket_register = reg.hash;
writeFileSync(DEP, JSON.stringify(dep, null, 2) + "\n");
console.log("\nStorage rent, prepaid to the network's maximum:");
await renew(sharedEntries(dep), await fundedKey());
console.log("\nTwo wallets, one firewall.");
