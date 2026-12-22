// Replays the Pause story on testnet against the contracts in
// ../deployments/testnet.json, with fresh Friendbot accounts, and writes the
// transaction hashes to ../deployments/testnet-smoke.json.
//
//   cd scripts && npm install && npm run smoke
import { Asset, BASE_FEE, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { readFileSync, writeFileSync } from "node:fs";
import { client, dollars, fromUnits, fundedKey, invoke, read, submitOps, EXPLORER } from "./lib.mjs";

const dep = JSON.parse(readFileSync("../deployments/testnet.json", "utf8"));
const { firewall, vault, faucet } = dep.contracts;
const usdp = new Asset(dep.token.code, dep.token.issuer);
const tb = { TransactionBuilder, BASE_FEE };
const steps = [];
const step = (what, hash, extra = "") => {
  steps.push({ what, tx: hash });
  console.log(`OK  ${what}${extra ? ` (${extra})` : ""}\n    ${EXPLORER}/tx/${hash}`);
};

// People. Classic accounts need a trustline to hold the test dollar.
let r;
const [mum, tolu, shop, scammer, partner, sock, accomplice] = await Promise.all(
  Array.from({ length: 7 }, () => fundedKey()),
);
for (const kp of [mum, shop, sock]) {
  await submitOps(kp, [Operation.changeTrust({ asset: usdp })], tb, { classic: true });
}

const vm = await client(vault, mum);
const vt = await client(vault, tolu);
const me = mum.publicKey();

step("Mum claims $2,000 test dollars", (await invoke(await client(faucet, mum), "claim", { to: me })).hash);
step("Mum opens a Pause vault", (await invoke(vm, "open", { owner: me })).hash);
step("Mum deposits $1,240", (await invoke(vm, "deposit", { from: me, owner: me, amount: dollars(1240) })).hash);
const deposited = Date.now();
step("Mum invites Tolu as guardian",
  (await invoke(vm, "propose", { owner: me, change: { tag: "Guardian", values: [tolu.publicKey()] } })).hash);
step("Tolu accepts", (await invoke(vt, "accept_guardian", { guardian: tolu.publicKey(), owner: me })).hash);

// Phishing defences, on chain. "Send it now to this new account" waits, and
// a guardian of a few seconds can't wave it through.
r = await invoke(vm, "pay", { owner: me, to: accomplice.publicKey(), amount: dollars(300) });
if (r.result.sent || r.result.verdict.level !== 1 || !r.result.verdict.new_to_network) throw new Error("a real amount to a new account should get a short pause");
step("Mum sends $300 to an account nobody established has paid: PAUSED", r.hash, `level 1 (caution), new to network, hold #${r.result.hold_id}`);
const early = await vt.approve({ guardian: tolu.publicKey(), hold_id: r.result.hold_id });
if (!/Error\(Contract, #16\)/.test(String(early.simulation?.error ?? ""))) throw new Error("a brand-new guardian must not approve early");
console.log("OK  Tolu, guardian for seconds, tries to let it through early: refused by the vault (GuardianTooNew)");
step("Mum undoes it: the $300 is back", (await invoke(vm, "cancel", { owner: me, hold_id: r.result.hold_id })).hash);

r = await invoke(vm, "pay", { owner: me, to: shop.publicKey(), amount: dollars(30) });
if (!r.result.sent) throw new Error("ordinary payment should be instant");
step("Mum pays the pharmacy $30: sent at once", r.hash, `verdict level ${r.result.verdict.level}`);

// A rival makes a brand-new account to smear the pharmacy. Its "guardian"
// blocks a big payment, but a family with no history can't create flags.
const vs = await client(vault, sock);
const va = await client(vault, accomplice);
const sk = sock.publicKey();
await invoke(await client(faucet, sock), "claim", { to: sk });
await invoke(vs, "open", { owner: sk });
await invoke(vs, "deposit", { from: sk, owner: sk, amount: dollars(1000) });
await invoke(vs, "propose", { owner: sk, change: { tag: "Guardian", values: [accomplice.publicKey()] } });
await invoke(va, "accept_guardian", { guardian: accomplice.publicKey(), owner: sk });
r = await invoke(vs, "pay", { owner: sk, to: shop.publicKey(), amount: dollars(900) });
r = await invoke(va, "block", { guardian: accomplice.publicKey(), hold_id: r.result.hold_id });
if (r.result !== 0) throw new Error("a brand-new family must not create flags");
step("A brand-new sock-puppet account tries to flag the pharmacy: ignored", r.hash, `pharmacy flags ${r.result}`);

// Mum's family is established once it has history (testnet: 1 payment, and $100 kept in the vault for 10 s).
const wait = 11_000 - (Date.now() - deposited);
if (wait > 0) {
  console.log(`    (waiting ${Math.ceil(wait / 1000)}s until Mum's stake has been there for 10 s)`);
  await new Promise((res) => setTimeout(res, wait));
}

r = await invoke(vm, "pay", { owner: me, to: scammer.publicKey(), amount: dollars(900) });
if (r.result.sent) throw new Error("scam payment should be held");
const holdId = r.result.hold_id;
const vd = r.result.verdict;
step("Mum sends $900 to 'Bank Security Team': PAUSED", r.hash,
  `level ${vd.level} (2 = danger), new to network ${vd.new_to_network}, unusual ${vd.unusual}, hold #${holdId}`);

r = await invoke(vt, "block", { guardian: tolu.publicKey(), hold_id: holdId });
if (r.result !== 1) throw new Error("an established family's block should flag");
step("Tolu blocks it: money back to Mum, scammer flagged", r.hash, `flags now ${r.result}`);

const acct = await read(vm, "account", { owner: me });
console.log(`    Mum's balance: $${fromUnits(acct.balance)} (held $${fromUnits(acct.held)})`);
if (fromUnits(acct.balance) !== 1210 || fromUnits(acct.held) !== 0) throw new Error("balance should be 1240 - 30");

// Any other wallet, which never saw Mum, asks the shared firewall.
const verdict = await read(await client(firewall, partner), "check", {
  recipient: scammer.publicKey(), amount: dollars(20), typical: 0n, balance: 0n,
});
console.log(`OK  A partner wallet checks the scammer: level ${verdict.level}, flags ${verdict.flags}`);
if (verdict.flags < 1) throw new Error("scammer should be flagged");

writeFileSync("../deployments/testnet-smoke.json", JSON.stringify({
  ranAt: new Date().toISOString(),
  accounts: { mum: me, tolu: tolu.publicKey(), shop: shop.publicKey(), scammer: scammer.publicKey(), sock: sk },
  steps,
  partnerCheck: { recipient: scammer.publicKey(), level: verdict.level, flags: verdict.flags },
  mumAfter: { balance: fromUnits(acct.balance), held: fromUnits(acct.held) },
}, null, 2) + "\n");
console.log("\nAll steps passed.");
