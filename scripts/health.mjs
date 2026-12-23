// Is the live demo healthy, and will it still be at the deadline? Run daily.
// Everything is read from testnet and the live site; only one Friendbot
// account is made, nothing else is sent.
//
//   cd scripts && npm ci && npm run health
//   LIVE_URL=http://localhost:5201/ npm run health   # another copy of the app
//   NODE_USE_ENV_PROXY=1 npm run health              # behind a proxy (HTTPS_PROXY)
//
// `npm run verify` checks the contracts themselves.
import { Keypair, xdr } from "@stellar/stellar-sdk";
import { readFileSync } from "node:fs";
import { client, dollars, fundedKey, read, server } from "./lib.mjs";
import { MAX_FEE } from "../apps/family/src/fees.js";

// The main address, then its backup.
const SITES = process.env.LIVE_URL ? [process.env.LIVE_URL] : ["https://stellar-pause.vercel.app/", "https://modemola.github.io/Stellar/"];
const DEADLINE = Date.parse(process.env.DEADLINE ?? "2026-12-29T23:59:00Z");
const dep = JSON.parse(readFileSync(new URL("../deployments/testnet.json", import.meta.url), "utf8"));
const plain = (v) => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? String(x) : x)));
const n = (x, digits = 0) => x.toLocaleString("en", { maximumFractionDigits: digits });
let failed = 0;
const report = (level, what) => { console.log(`${level.padEnd(4)}  ${what}`); if (level === "FAIL") failed++; };
const check = async (what, run) => { try { await run(); } catch (e) { report("FAIL", `${what}: ${e?.message ?? e}`); } };

async function settings(...names) {
  const keys = names.map((name) => xdr.LedgerKey.configSetting(new xdr.LedgerKeyConfigSetting({ configSettingId: xdr.ConfigSettingId[name] })));
  const { entries } = await server.getLedgerEntries(...keys);
  return Object.assign({}, ...entries.map((e) => plain(e.val).config_setting));
}

await Promise.all([
  check("live site", async () => {
    // Every file's name carries a hash of what is in it: same names, same app.
    const sites = await Promise.all(SITES.map(async (site, i) => {
      const what = i ? "backup" : "live site";
      try {
        const page = await fetch(site), html = await page.text();
        const files = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map((m) => m[1]);
        const ok = await Promise.all(files.map(async (f) => (await fetch(new URL(f, site))).ok));
        report(page.ok && files.length && ok.every(Boolean) ? "OK" : "FAIL", `${what} answers ${page.status}, ${ok.filter(Boolean).length} of ${files.length} files load: ${site}`);
        return files.sort().join();
      } catch (e) { report("FAIL", `${what} ${site}: ${e?.cause?.message ?? e?.message ?? e}`); return ""; }
    }));
    if (sites.length > 1 && sites.every(Boolean)) report(sites[0] === sites[1] ? "OK" : "WARN", sites[0] === sites[1] ? "both sites serve the same files" : "the two sites serve different files: one may still be publishing the last merge");
  }),
  check("demo accounts", async () => {
    const fw = await client(dep.contracts.firewall, Keypair.fromPublicKey(dep.admin.firewall));
    const level = async ({ address }) => Number((await read(fw, "check", { recipient: address, amount: dollars(30), typical: 0n, balance: 0n })).level);
    const shops = await Promise.all([dep.payees.pharmacy, ...(dep.sparePharmacies ?? [])].map(level));
    const clear = shops.filter((l) => l === 0).length;
    report(clear > 1 ? "OK" : clear ? "WARN" : "FAIL", `${clear} of ${shops.length} demo pharmacies are clear (make another: npm run new-pharmacy -- --spare)`);
    const scam = await level(dep.payees.scam);
    report(scam > 0 ? "OK" : "FAIL", `the demo scam account is ${scam > 0 ? "flagged" : "NOT flagged"} (level ${scam})`);
  }),
  check("test faucet", async () => {
    const faucet = await client(dep.contracts.faucet, Keypair.fromPublicKey(dep.admin.firewall));
    const used = Number(await read(faucet, "minted_today")) / 1e7 / dep.params.faucetUsdPerDay;
    report(used < 0.5 ? "OK" : used < 0.95 ? "WARN" : "FAIL", `the test faucet has given out ${n(used * 100, 2)}% of today's limit (at 100% no new visitor can finish set-up; it starts again 24 hours after the day's first claim)`);
  }),
  check("fees", async () => {
    const [kp, s] = await Promise.all([fundedKey(), settings("configSettingLiveSorobanStateSizeWindow", "configSettingContractLedgerCostV0")]);
    report("OK", "Friendbot gives out test XLM");
    const vault = await client(dep.contracts.vault, kp);
    const sim = (await vault.open({ owner: kp.publicKey() })).simulation;
    const price = Number(sim.bigFee ?? BigInt(sim.minResourceFee)) / 1e7;
    const most = Number(MAX_FEE) / 1.5e7; // the app offers half as much again
    report(price < most / 4 ? "OK" : price < most ? "WARN" : "FAIL", `opening a vault costs about ${n(price, 2)} test XLM now; the app copes up to ${n(most)}`);

    // Rent follows the average size of everything stored on testnet, which
    // the network samples every 64 ledgers.
    const w = s.live_soroban_state_size_window.map(Number), cost = s.contract_ledger_cost_v0;
    const target = +cost.soroban_state_target_size_bytes, low = +cost.rent_fee1_kb_soroban_state_size_low, high = +cost.rent_fee1_kb_soroban_state_size_high;
    const rate = (size) => (size < target ? low + ((high - low) * size) / target : high + ((high - low) * cost.soroban_state_rent_fee_growth_factor * (size - target)) / target);
    const avg = w.reduce((a, b) => a + b) / w.length;
    const perDay = ((w.at(-1) - w[0]) / ((w.length - 1) * 64 * 5)) * 86_400;
    const days = Math.max(0, (DEADLINE - Date.now()) / 864e5);
    const then = (price * Math.max(rate(avg + perDay * days), 1000)) / Math.max(rate(avg), 1000);
    console.log(`      testnet stores ${n(avg / 1e9, 3)} GB on average (target ${n(target / 1e9, 1)}), growing ${n(perDay / 1e6)} MB a day`);
    report(then < most / 2 ? "OK" : then < most ? "WARN" : "FAIL", `at this pace it costs about ${n(then)} test XLM at the deadline, ${n(days, 1)} days from now`);
  }),
]);
console.log(failed ? `\n${failed} problem(s) found` : "\nThe demo is healthy.");
process.exit(failed ? 1 : 0);
