// Deploys Pause to Stellar testnet from scratch and writes every contract ID
// and transaction hash to ../deployments/testnet.json.
//
//   cd scripts && npm install && npm run deploy
//   (first: `stellar contract build` in the repo root)
//
// A throwaway deployer key is made with Friendbot each run. Its secret is
// written only to ../.stellar/deployer.json (git-ignored) so admin actions
// (e.g. registering an attester) can be repeated later.
import {
  Keypair, contract,
  Address, Asset, BASE_FEE, Operation, StrKey, TransactionBuilder, nativeToScVal, xdr,
} from "@stellar/stellar-sdk";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { client, dollars, fundedKey, invoke, read, submitOps, EXPLORER, PASSPHRASE, RPC_URL } from "./lib.mjs";

const WASM = "../target/wasm32v1-none/release";
const tb = { TransactionBuilder, BASE_FEE };

// Every rule is on; only the clocks are scaled down so a judge can watch
// the whole story in minutes. Realistic values (as in the contract tests):
// 1h / 24h holds, 24h settings delay, a family's block counts only after
// 2 payments + 7 days with $200 kept in the vault, and a new vault or
// attester waits 7 days.
const VAULT_CONFIG = {
  hold_short: 120n,
  hold_long: 600n,
  settings_delay: 600n,
  min_payments: 1,
  min_age: 30n,
  min_stake: dollars(100),
};
const ROLE_DELAY = 60n;
const MIN_FLAG = dollars(50); // smallest blocked payment that can flag
const FAUCET = { amount: dollars(2000), cooldown: 3600n, cap: dollars(100_000_000) };

const out = { network: "testnet", rpc: RPC_URL, deployedAt: new Date().toISOString(), txs: {} };
const log = (k, hash) => {
  out.txs[k] = hash;
  console.log(`${k.padEnd(22)} ${EXPLORER}/tx/${hash}`);
};

const admin = await fundedKey();
console.log("deployer", admin.publicKey());
mkdirSync("../.stellar", { recursive: true });
writeFileSync("../.stellar/deployer.json", JSON.stringify({ secret: admin.secret() }));

// 1. The test dollar: a classic asset issued by the deployer, with its
// Stellar Asset Contract.
const asset = new Asset("USDP", admin.publicKey());
const sac = await submitOps(admin, [Operation.createStellarAssetContract({ asset })], tb);
const tokenId = asset.contractId(PASSPHRASE);
log("token_sac", sac.hash);

// 2. Upload and deploy each contract.
async function deploy(name, args) {
  const wasm = readFileSync(`${WASM}/${name}.wasm`);
  const up = await submitOps(admin, [Operation.uploadContractWasm({ wasm })], tb);
  log(`${name}_upload`, up.hash);
  const wasmHash = createHash("sha256").update(wasm).digest();
  const dep = await submitOps(admin, [
    Operation.createCustomContract({
      address: new Address(admin.publicKey()),
      wasmHash,
      constructorArgs: args,
      salt: Buffer.from(createHash("sha256").update(name + Date.now()).digest()),
    }),
  ], tb);
  log(`${name}_deploy`, dep.hash);
  const id = StrKey.encodeContract(Address.fromScVal(dep.got.returnValue).toBuffer());
  return { id, wasmHash: wasmHash.toString("hex") };
}

const addr = (a) => new Address(a).toScVal();
const i128 = (v) => nativeToScVal(v, { type: "i128" });
const u64 = (v) => nativeToScVal(v, { type: "u64" });

const firewall = await deploy("firewall", [addr(admin.publicKey()), i128(MIN_FLAG), u64(ROLE_DELAY)]);
const configVal = xdr.ScVal.scvMap([
  // Map keys must be sorted.
  new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("hold_long"), val: u64(VAULT_CONFIG.hold_long) }),
  new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("hold_short"), val: u64(VAULT_CONFIG.hold_short) }),
  new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("min_age"), val: u64(VAULT_CONFIG.min_age) }),
  new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("min_payments"), val: nativeToScVal(VAULT_CONFIG.min_payments, { type: "u32" }) }),
  new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("min_stake"), val: i128(VAULT_CONFIG.min_stake) }),
  new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("settings_delay"), val: u64(VAULT_CONFIG.settings_delay) }),
]);
const vault = await deploy("vault", [addr(firewall.id), addr(tokenId), configVal]);
const faucet = await deploy("faucet", [addr(tokenId), addr(vault.id), i128(FAUCET.amount), u64(FAUCET.cooldown), i128(FAUCET.cap)]);

// 3. Wire them up: the vault may report blocks; the faucet becomes the
// token admin (the deployer can no longer mint).
const fw = await client(firewall.id, admin);
log("firewall_set_vault", (await invoke(fw, "set_vault", { vault: vault.id, allowed: true })).hash);
// The registration is public for ROLE_DELAY before it counts.
console.log(`waiting ${ROLE_DELAY}s for the vault registration to become active...`);
while (!(await read(fw, "is_vault", { vault: vault.id }))) {
  await new Promise((r) => setTimeout(r, 5000));
}
const tok = await client(tokenId, admin);
log("token_set_admin", (await invoke(tok, "set_admin", { new_admin: faucet.id })).hash);

// 4. Fixed recipients the app uses: an honest pharmacy and a scam account.
// They only receive money, so their keys are thrown away after adding the
// test-dollar trustline. Everyone using the app pays the same scam account,
// so the flags on it come from many separate families.
const payees = {};
for (const [name, label] of [["pharmacy", "Lagos Pharmacy"], ["scam", "Bank Security Team"]]) {
  const kp = await fundedKey();
  const r = await submitOps(kp, [Operation.changeTrust({ asset })], tb, { classic: true });
  log(`payee_${name}`, r.hash);
  payees[name] = { address: kp.publicKey(), label };
}

// 5. Hand the firewall to a 2-of-3 partner council (a native Stellar
// multisig account: anyone can see its signers and thresholds on the
// explorer). Its keys go to ../.stellar/council.json, never to git.
const council = await fundedKey();
const members = [Keypair.random(), Keypair.random(), Keypair.random()];
const ms = await submitOps(council, [
  ...members.map((m) => Operation.setOptions({ signer: { ed25519PublicKey: m.publicKey(), weight: 1 } })),
  Operation.setOptions({ masterWeight: 0, lowThreshold: 2, medThreshold: 2, highThreshold: 2 }),
], tb, { classic: true });
log("council_multisig", ms.hash);
writeFileSync("../.stellar/council.json", JSON.stringify({ account: council.publicKey(), members: members.map((m) => m.secret()) }));
log("firewall_propose_admin", (await invoke(fw, "propose_admin", { new_admin: council.publicKey() })).hash);
// Two of the three members sign the acceptance.
const fwCouncil = await contract.Client.from({
  contractId: firewall.id, networkPassphrase: PASSPHRASE, rpcUrl: RPC_URL, publicKey: council.publicKey(),
  signTransaction: async (txXdr) => {
    const tx = TransactionBuilder.fromXDR(txXdr, PASSPHRASE);
    tx.sign(members[0], members[1]);
    return { signedTxXdr: tx.toXDR() };
  },
});
log("firewall_accept_admin", (await invoke(fwCouncil, "accept_admin", { new_admin: council.publicKey() })).hash);
if ((await read(fw, "admin_id")) !== council.publicKey()) throw new Error("admin handover failed");

// 6. Lock the deployer, which is also the token's classic issuer: with no
// signer left, nobody can ever mint test dollars outside the faucet's cap.
log("issuer_locked", (await submitOps(admin, [Operation.setOptions({ masterWeight: 0 })], tb, { classic: true })).hash);

Object.assign(out, {
  contracts: { firewall: firewall.id, vault: vault.id, faucet: faucet.id, token: tokenId },
  wasmHashes: { firewall: firewall.wasmHash, vault: vault.wasmHash, faucet: faucet.wasmHash },
  token: { code: "USDP", issuer: admin.publicKey(), decimals: 7 },
  admin: { firewall: council.publicKey(), firewallKind: "2-of-3 multisig account", vault: "none", issuer: "locked (master weight 0)" },
  payees,
  params: {
    vault: Object.fromEntries(Object.entries(VAULT_CONFIG).map(([k, v]) => [k, Number(v)])),
    firewallMinFlagUsd: 50,
    firewallRoleDelaySecs: Number(ROLE_DELAY),
    faucetUsdPerClaim: 2000,
    note: "Every rule is on; testnet clocks and amounts are scaled down so the story fits in minutes. Realistic values (as in the contract tests): 1h/24h holds, 24h settings delay, a family's block counts after 2 payments + 7 days with $200 kept in the vault, 7-day delay for new vaults/attesters. Vault rules are fixed at deploy (no admin, no upgrade).",
  },
});
mkdirSync("../deployments", { recursive: true });
writeFileSync("../deployments/testnet.json", JSON.stringify(out, null, 2) + "\n");
console.log("\ncontracts", out.contracts);
