// Replaces the demo's "Lagos Pharmacy" with a fresh testnet account, set up
// exactly as deploy.mjs sets up payees (a funded account that adds the
// test-dollar trustline, its key then thrown away). Run `npm run seed`
// afterwards to give it good standing the honest way.
//
//   cd scripts && npm run new-pharmacy -- "why it is being replaced"
//
// Or add a spare, which the app falls back to by itself if the main one is
// under a warning (a visitor pair can cause that just by trying things):
//
//   cd scripts && npm run new-pharmacy -- --spare
//
// Why this exists: a block flags a recipient on the shared firewall for 30
// days, by design, and the contract has no "unflag" (no one can wipe a
// warning). If the demo pharmacy gets blocked, every visitor's step 1 stops
// being instant. The old account stays on the record in testnet.json.
import { Asset, BASE_FEE, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { readFileSync, writeFileSync } from "node:fs";
import { fundedKey, submitOps, EXPLORER } from "./lib.mjs";

const args = process.argv.slice(2), spare = args.includes("--spare");
const reason = args.filter((a) => a !== "--spare").join(" ").trim();
if (!reason && !spare) { console.error('Say why, e.g. npm run new-pharmacy -- "flagged by a test run"'); process.exit(1); }

const path = new URL("../deployments/testnet.json", import.meta.url);
const dep = JSON.parse(readFileSync(path, "utf8"));
const asset = new Asset(dep.token.code, dep.token.issuer);
const kp = await fundedKey();
const r = await submitOps(kp, [Operation.changeTrust({ asset })], { TransactionBuilder, BASE_FEE }, { classic: true });

const old = dep.payees.pharmacy;
if (spare) {
  dep.sparePharmacies = [...(dep.sparePharmacies || []), { address: kp.publicKey(), label: old.label, setupTx: r.hash }];
  writeFileSync(path, JSON.stringify(dep, null, 2) + "\n");
  console.log(`spare pharmacy ${kp.publicKey()}\n  set up: ${EXPLORER}/tx/${r.hash}\nNext: npm run seed`);
  process.exit(0);
}
dep.retiredPayees = [...(dep.retiredPayees || []), { ...old, setupTx: dep.txs.payee_pharmacy, retiredAt: new Date().toISOString(), reason }];
dep.payees.pharmacy = { address: kp.publicKey(), label: old.label };
dep.txs.payee_pharmacy = r.hash;
writeFileSync(path, JSON.stringify(dep, null, 2) + "\n");
console.log(`new pharmacy ${kp.publicKey()}\n  set up: ${EXPLORER}/tx/${r.hash}\n  retired ${old.address}\nNext: npm run seed`);
