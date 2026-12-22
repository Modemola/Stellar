// Checks the testnet deployment against the claims in the README, straight
// from the chain:
//   1. each deployed contract runs the code pinned in testnet.json (what the
//      app trusts), and that is the code built from this repo;
//   2. the firewall admin is a 2-of-3 multisig account;
//   3. the token issuer is locked (no signer can mint outside the faucet);
//   4. the vault (and Pocket, the second wallet, if deployed) is registered
//      with the firewall;
//   5. storage rent is prepaid, so an idle spell can't make a visitor pay it
//      (`npm run renew` tops it up).
//
//   stellar contract build && cd scripts && npm install && npm run verify
//
// Without Rust everything but the comparison with your own build still runs.
import { Address, Keypair, xdr } from "@stellar/stellar-sdk";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { built, client, read, server } from "./lib.mjs";
import { LOW_DAYS, daysLeft, sharedEntries } from "./renew.mjs";

const dep = JSON.parse(readFileSync("../deployments/testnet.json", "utf8"));
let failed = 0, skipped = 0;
// Ledger entries as plain JSON (this SDK version serialises XDR that way).
const plain = (v) => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? String(x) : x)));
const check = (ok, what) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}`);
  if (!ok) failed++;
};

/** A contract file without the label where the build tools write their own
 * version numbers. Everything that runs is outside it. */
function withoutLabel(wasm) {
  const number = (at) => { let n = 0, shift = 0, byte; do { byte = wasm[at++]; n |= (byte & 127) << shift; shift += 7; } while (byte & 128); return [n, at]; };
  const parts = [wasm.subarray(0, 8)];
  for (let at = 8, end; at < wasm.length; at = end) {
    const [size, body] = number(at + 1), [length, name] = number(body);
    end = body + size;
    if (wasm[at] !== 0 || wasm.subarray(name, name + length).toString() !== "contractmetav0") parts.push(wasm.subarray(at, end));
  }
  return Buffer.concat(parts);
}

// 1. The code each contract runs vs. the pinned hash and the local build.
for (const name of ["firewall", "vault", "faucet", "pocket"].filter((n) => dep.contracts[n])) {
  const key = xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
    contract: new Address(dep.contracts[name]).toScAddress(),
    key: xdr.ScVal.scvLedgerKeyContractInstance(),
    durability: xdr.ContractDataDurability.persistent,
  }));
  const entry = (await server.getLedgerEntries(key)).entries[0];
  const onChain = plain(entry.val).contract_data.val.contract_instance.executable.wasm;
  check(onChain === dep.wasmHashes[name], `${name} on-chain code ${onChain.slice(0, 12)}… = the hash pinned in deployments/testnet.json`);
  let local;
  try { local = built(name); } catch (e) { skipped++; console.log(`SKIP  ${name} on-chain code = local build: ${e.message}`); continue; }
  const hash = createHash("sha256").update(local).digest("hex");
  if (hash === onChain) check(true, `${name} on-chain code = local build, byte for byte`);
  else if (withoutLabel(local).equals(withoutLabel(Buffer.from(await server.getContractWasmByContractId(dep.contracts[name]))))) {
    check(true, `${name} on-chain code = local build (the same code; your build tools only wrote a different version number in its label)`);
  } else check(false, `${name} on-chain code = local build ${hash.slice(0, 12)}…: different code. Another Rust version gives different code: \`rustc --version\` in the repo root should say what rust-toolchain.toml says`);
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
// A recipient's record begins with their first signal. Until then there is
// nothing to pay for; one that `npm run seed` made must be there.
const SEED = "../deployments/testnet-seed.json", seed = existsSync(SEED) ? JSON.parse(readFileSync(SEED, "utf8")) : {};
const seeded = new Set([seed.pharmacy, ...[seed.spares ?? []].flat().flatMap((run) => Object.keys(run.vouches))]);
const entries = sharedEntries(dep), left = (await daysLeft(entries)).filter(([label, days], i) => {
  const who = entries[i][2];
  if (days !== null || !who || seeded.has(who)) return true;
  console.log(`      ${label}: not there yet, no signal about this account so far`);
  return false;
});
const [lowest, days] = left.reduce((a, b) => ((b[1] ?? -1) < (a[1] ?? -1) ? b : a));
check(days !== null && days > LOW_DAYS, `storage rent is prepaid: all ${left.length} shared entries have at least ${Math.floor(days ?? 0)} days left (lowest: ${lowest})`);

console.log(failed ? `\n${failed} check(s) failed` : skipped ? `\nEverything else passed, but the code wasn't compared with this repo: ${skipped} skipped.` : "\nAll checks passed.");
process.exit(failed ? 1 : 0);
