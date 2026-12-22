// What would Pause cost on Stellar mainnet? Asks mainnet itself: it simulates
// uploading this repo's exact contract code and reads the live rent settings.
// Read-only: the source account is random and unfunded, and nothing is signed
// or sent.
//
//   stellar contract build && cd scripts && npm ci && npm run mainnet-cost
//   MAINNET_RPC_URL=https://… npm run mainnet-cost   # another RPC provider
import { Account, Asset, BASE_FEE, Contract, Keypair, Networks, Operation, TransactionBuilder, rpc, xdr } from "@stellar/stellar-sdk";
import { readFileSync } from "node:fs";

const URL_ = process.env.MAINNET_RPC_URL ?? "https://mainnet.sorobanrpc.com";
const PASS = Networks.PUBLIC;
const USDC = new Asset("USDC", "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN");
const DAY_LEDGERS = 17_280;
const server = new rpc.Server(URL_);
const source = Keypair.random().publicKey();

const plain = (v) => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? String(x) : x)));
const xlm = (n) => `${n.toFixed(1).padStart(6)} XLM`;

async function simulate(op) {
  const r = await server.simulateTransaction(
    new TransactionBuilder(new Account(source, "0"), { fee: BASE_FEE, networkPassphrase: PASS }).addOperation(op).setTimeout(60).build(),
  );
  if (r.error) throw new Error(r.error);
  return r;
}
async function setting(name) {
  const id = xdr.ConfigSettingId[name];
  const key = xdr.LedgerKey.configSetting(new xdr.LedgerKeyConfigSetting({ configSettingId: typeof id === "function" ? id() : id }));
  return plain((await server.getLedgerEntries(key)).entries[0].val).config_setting;
}

const net = await server.getNetwork();
if (net.passphrase !== PASS) throw new Error(`${URL_} is not mainnet: ${net.passphrase}`);

const { state_archival: ttl } = await setting("configSettingStateArchival");
const minDays = ttl.min_persistent_ttl / DAY_LEDGERS;
console.log(`Mainnet, protocol ${net.protocolVersion}. New contract code is paid up for ${minDays} days.\n`);

console.log("Contract     Upload (incl. rent)   Rent per year after that");
let once = 0, yearly = 0;
for (const name of ["firewall", "vault"]) {
  const wasm = readFileSync(new URL(`../target/wasm32v1-none/release/${name}.wasm`, import.meta.url));
  const quote = Number((await simulate(Operation.uploadContractWasm({ wasm }))).minResourceFee) / 1e7;
  // Nearly all of an upload's fee is rent for its first `minDays`.
  const year = (quote * 365) / minDays;
  once += quote; yearly += year;
  console.log(`${name.padEnd(12)} ${xlm(quote)}            ${xlm(year)}`);
}
console.log(`${"together".padEnd(12)} ${xlm(once)}            ${xlm(yearly)}`);
console.log("These are the network's quotes, which include a safety margin: it charges less.\n");

const usdc = new Contract(USDC.contractId(PASS));
const decimals = plain((await simulate(usdc.call("decimals"))).result.retval).u32;
const key = xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: Keypair.fromPublicKey(USDC.getIssuer()).xdrAccountId() }));
const issuer = plain((await server.getLedgerEntries(key)).entries[0].val).account;
const flags = Number(issuer.flags);
console.log(`USDC on mainnet: ${USDC.contractId(PASS)}`);
console.log(`  issuer domain ${issuer.home_domain}, ${decimals} decimals (the same as our test dollar)`);
console.log(`  issuer can freeze a balance: ${flags & 2 ? "yes" : "no"}; can claw one back: ${flags & 8 ? "yes" : "no"}`);
