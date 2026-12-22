// Checks the testnet deployment against the claims in the README, straight
// from the chain:
//   1. each deployed contract runs exactly the wasm built from this repo;
//   2. the firewall admin is a 2-of-3 multisig account;
//   3. the token issuer is locked (no signer can mint outside the faucet);
//   4. the vault (and Pocket, the second wallet, if deployed) is registered
//      with the firewall;
//   5. storage rent is prepaid, so an idle spell can't make a visitor pay it
//      (`npm run renew` tops it up).
//
//   stellar contract build && cd scripts && npm install && npm run verify
import { Address, Keypair, xdr } from "@stellar/stellar-sdk";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { client, read, server } from "./lib.mjs";
import { LOW_DAYS, daysLeft, sharedEntries } from "./renew.mjs";

const dep = JSON.parse(readFileSync("../deployments/testnet.json", "utf8"));
let failed = 0;
// Ledger entries as plain JSON (this SDK version serialises XDR that way).
const plain = (v) => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? String(x) : x)));
const check = (ok, what) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}`);
  if (!ok) failed++;
};

// 1. On-chain wasm hash of each contract instance vs. the local build.
for (const name of ["firewall", "vault", "faucet", "pocket"].filter((n) => dep.contracts[n])) {
  const key = xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
    contract: new Address(dep.contracts[name]).toScAddress(),
    key: xdr.ScVal.scvLedgerKeyContractInstance(),
    durability: xdr.ContractDataDurability.persistent,
  }));
  const entry = (await server.getLedgerEntries(key)).entries[0];
  const onChain = plain(entry.val).contract_data.val.contract_instance.executable.wasm;
  let local = "(not built)";
  try {
    local = createHash("sha256").update(readFileSync(`../target/wasm32v1-none/release/${name}.wasm`)).digest("hex");
  } catch {}
  check(onChain === local, `${name} on-chain code ${onChain.slice(0, 12)}… = local build ${local.slice(0, 12)}…`);
}

async function account(pub) {
  const key = xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: Keypair.fromPublicKey(pub).xdrAccountId() }));
  const e = plain((await server.getLedgerEntries(key)).entries[0].val).account;
  console.log("      account", pub.slice(0, 8), JSON.stringify({ thresholds: e.thresholds, signers: e.signers }));
  const th = Buffer.from(e.thresholds, "hex");
  return { master: th[0], low: th[1], med: th[2], high: th[3], signers: e.signers.map((s) => Number(s.weight)) };
}

// 2. Firewall admin = multisig.
// Reads are simulations; any existing account works as the source (nothing is signed).
const fw = await client(dep.contracts.firewall, Keypair.fromPublicKey(dep.admin.firewall));
const admin = await read(fw, "admin_id");
const a = await account(admin);
check(admin === dep.admin.firewall, `firewall admin is the council account ${admin.slice(0, 8)}…`);
check(a.master === 0 && a.signers.length === 3 && a.signers.every((w) => w === 1) && a.med === 2 && a.high === 2,
  `council needs 2 of 3 signers (master ${a.master}, signers ${a.signers}, med/high ${a.med}/${a.high})`);

// 3. Issuer locked.
const iss = await account(dep.token.issuer);
check(iss.master === 0 && iss.signers.length === 0, `token issuer locked (master weight ${iss.master}, ${iss.signers.length} signers)`);

// 4. Vault registered.
check(await read(fw, "is_vault", { vault: dep.contracts.vault }), "vault is an active firewall vault");
if (dep.contracts.pocket) check(await read(fw, "is_vault", { vault: dep.contracts.pocket }), "Pocket (the second wallet) is an active firewall writer");

// 5. Rent prepaid.
const left = await daysLeft(sharedEntries(dep));
const [lowest, days] = left.reduce((a, b) => ((b[1] ?? -1) < (a[1] ?? -1) ? b : a));
check(days !== null && days > LOW_DAYS, `storage rent is prepaid: all ${left.length} shared entries have at least ${Math.floor(days ?? 0)} days left (lowest: ${lowest})`);

console.log(failed ? `\n${failed} check(s) failed` : "\nAll checks passed.");
process.exit(failed ? 1 : 0);
