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
//
//   cd scripts && npm run pocket      (~2 minutes)
//
// The deployment in this repo already has its Pocket, so here this replays
// steps 3 and 4 and writes no files: anyone can, it needs no keys of ours.
// Without one (your own `npm run deploy`), or with `npm run pocket -- --new`,
// it does all four. That needs the contracts built (`stellar contract build`)
// and two of the council's keys, which only whoever ran the deploy has. It
// then adds Pocket to testnet.json and writes deployments/testnet-pocket.json.
import {
  Address, Asset, BASE_FEE, Keypair, Operation, StrKey, TransactionBuilder, contract, nativeToScVal, xdr,
} from "@stellar/stellar-sdk";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { built, client, dollars, fundedKey, invoke, read, submitOps, EXPLORER, PASSPHRASE, RPC_URL } from "./lib.mjs";
import { renew, sharedEntries } from "./renew.mjs";

const DEP = "../deployments/testnet.json", RECORD = "../deployments/testnet-pocket.json";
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

const PARTS = [
  ["pocket_upload", () => "Pocket's code uploaded"],
  ["pocket_deploy", (id) => `Pocket deployed: ${id}`],
  ["pocket_register", () => "the council (2 of 3 signatures) registers Pocket with the firewall"],
];
const isNew = process.argv.includes("--new") || !dep.contracts.pocket;
const pocket = isNew ? await addPocket() : dep.contracts.pocket;
// A run that stopped after step 2 is picked up here, and recorded in full.
const onRecord = existsSync(RECORD) && JSON.parse(readFileSync(RECORD, "utf8")).pocket === pocket;
if (!isNew && !onRecord) steps.push(...PARTS.map(([key, what]) => ({ what: what(pocket), tx: dep.txs[key] })));

// Steps 1 and 2. What can be missing is looked for before anything is sent.
async function addPocket() {
  const wasm = built("pocket");
  const council = dep.admin.firewall;
  // deploy.mjs renames the keys of an earlier deployment after their account.
  const members = [1, 2].map((n) => [`../.stellar/council-${n}.json`, `../.stellar/council-${council.slice(0, 8)}-${n}.json`]
    .filter((file) => existsSync(file)).map((file) => JSON.parse(readFileSync(file, "utf8"))).find((key) => key.account === council));
  must(members.every(Boolean), "Adding a wallet needs two of the firewall council's keys, and they aren't in ../.stellar. Only whoever ran `npm run deploy` for this deployment has them: run your own first.");

  // 1. Deploy.
  const deployer = await fundedKey();
  const wasmHash = createHash("sha256").update(wasm).digest();
  const [uploaded, deployed, registered] = PARTS.map(([, what]) => what);
  const upload = await submitOps(deployer, [Operation.uploadContractWasm({ wasm })], tb);
  step(uploaded(), upload.hash);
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
  step(deployed(pocket), created.hash);

  // 2. The council registers it: two of its three members sign.
  const fwCouncil = await contract.Client.from({
    contractId: firewall, networkPassphrase: PASSPHRASE, rpcUrl: RPC_URL, publicKey: council,
    signTransaction: async (txXdr) => {
      const tx = TransactionBuilder.fromXDR(txXdr, PASSPHRASE);
      tx.sign(...members.map((m) => Keypair.fromSecret(m.secret)));
      return { signedTxXdr: tx.toXDR() };
    },
  });
  const reg = await invoke(fwCouncil, "set_vault", { vault: pocket, allowed: true });
  step(registered(), reg.hash);
  // On record at once: a registered wallet must never be missing from testnet.json.
  dep.contracts.pocket = pocket;
  dep.wasmHashes.pocket = wasmHash.toString("hex");
  dep.txs.pocket_upload = upload.hash;
  dep.txs.pocket_deploy = created.hash;
  dep.txs.pocket_register = reg.hash;
  writeFileSync(DEP, JSON.stringify(dep, null, 2) + "\n");
  return pocket;
}

// 3. Bola uses Pocket.
const bola = await fundedKey();
const me = bola.publicKey();
const fw = await client(firewall, bola); // reads only
const active = () => read(fw, "is_vault", { vault: pocket });
if (!(await active())) {
  process.stdout.write(`    (waiting up to ${dep.params.firewallRoleDelaySecs}s: a new wallet counts only after a public delay)`);
  do await sleep(5); while (!(await active()));
  console.log(" active");
}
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
must(!isNew || !before.wallets.has(pocket), "a new Pocket can't have written yet");
r = await invoke(pk, "pay", { owner: me, to: SCAM, amount: dollars(900) });
// On a brand-new deployment nobody has blocked the scam account yet.
const { level, flags } = r.result.verdict;
must(!r.result.sent && (level === 2 || flags < 3), "the scam payment should be paused");
step(`Bola sends $900 to "Bank Security Team": paused as ${level === 2 ? "danger" : "caution"}, because ${flags ? `of ${flags} families' blocks already on the firewall` : "it is new to the network"}`, r.hash);
const scamHold = r.result.hold;

await sleep(Number(CONFIG.min_age) + 2); // Bola's report counts once her Pocket is established
const rep = await invoke(pk, "report", { owner: me, hold: scamHold });
must(rep.result > 0, "Bola's report should warn the network");
const after = await writers();
must(after.wallets.has(pocket), "the firewall should list Pocket's block");
step(`Bola reports it: money back, and the firewall now holds blocks from ${after.wallets.size} wallet${after.wallets.size > 1 ? "s" : ""}`, rep.hash, `families: ${after.flags}`);

// 4. Pocket can't smear the pharmacy.
r = await invoke(pk, "pay", { owner: me, to: PHARMACY, amount: dollars(1500) });
must(!r.result.sent && r.result.verdict.flags === 0 && !r.result.verdict.new_to_network, "a large payment is paused for Bola's sake only");
step("Bola sends the pharmacy $1,500: paused, but only because it is most of her money", r.hash);
const rep2 = await invoke(pk, "report", { owner: me, hold: r.result.hold });
must(rep2.result === 0, "a report on a clean known shop must warn nobody");
const pharm = await read(fw, "check", { recipient: PHARMACY, amount: dollars(30), typical: 0n, balance: 0n });
must(pharm.level === 0 && pharm.flags === 0, "the pharmacy must stay clear");
step("Bola reports it anyway: money back, nobody warned, the pharmacy is still clear", rep2.hash);

if (!onRecord) {
  writeFileSync(RECORD, JSON.stringify({
    ranAt: new Date().toISOString(),
    purpose: "A second, separately written wallet (contracts/pocket) registered by the firewall council: it reads the warnings Pause families wrote, and its own report is added to the same record.",
    pocket, wasmHash: dep.wasmHashes.pocket, config: Object.fromEntries(Object.entries(CONFIG).map(([k, v]) => [k, Number(v)])),
    scam: SCAM, flagsBefore: before.flags, flagsAfter: after.flags, wallets: [...after.wallets], steps,
  }, null, 2) + "\n");
  console.log("\nStorage rent, prepaid to the network's maximum:");
  await renew(sharedEntries(dep), await fundedKey());
}
console.log("\nTwo wallets, one firewall.");
