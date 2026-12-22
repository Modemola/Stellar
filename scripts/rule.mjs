// Proves on testnet that one family can't smear a business families already
// pay: a fresh "shop" becomes known to the network (3 established families
// pay it), one family's guardian blocks a payment to it, and an ordinary
// payment still goes straight through. A second, independent family's block
// then does pause it. Uses its own shop, never the demo pharmacy.
// Writes every transaction hash to ../deployments/testnet-rule.json.
//
//   cd scripts && npm run rule      (~4 minutes: it waits out one short pause)
import { readFileSync, writeFileSync } from "node:fs";
import { Asset, BASE_FEE, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { client, dollars, fundedKey, invoke, read, submitOps, EXPLORER } from "./lib.mjs";

const dep = JSON.parse(readFileSync("../deployments/testnet.json", "utf8"));
const { vault, faucet, firewall } = dep.contracts;
const steps = [];
const step = (what, hash, note = "") => {
  steps.push({ what, tx: hash, ...(note ? { note } : {}) });
  console.log(`OK  ${what}${note ? ` (${note})` : ""}\n    ${EXPLORER}/tx/${hash}`);
};
const must = (ok, msg) => { if (!ok) throw new Error(msg); };

// The shop: a plain account that can hold test dollars (like the demo payees).
const shopKey = await fundedKey();
step("a new shop account adds the test-dollar trustline", (await submitOps(shopKey, [Operation.changeTrust({ asset: new Asset(dep.token.code, dep.token.issuer) })], { TransactionBuilder, BASE_FEE }, { classic: true })).hash);
const shop = shopKey.publicKey();

async function family(n) {
  const [mum, guardian] = await Promise.all([fundedKey(), fundedKey()]);
  const vm = await client(vault, mum), vg = await client(vault, guardian);
  const me = mum.publicKey();
  await invoke(vm, "open", { owner: me });
  await invoke(await client(faucet, guardian), "fund_vault", { owner: me });
  await invoke(vm, "propose", { owner: me, change: { tag: "Guardian", values: [guardian.publicKey()] } });
  await invoke(vg, "accept_guardian", { guardian: guardian.publicKey(), owner: me });
  // History, so the family counts on the network (testnet: 1 payment + 10 s).
  step(`family ${n}: vault opened, guardian set, first payment ($20)`, (await invoke(vm, "pay", { owner: me, to: shop, amount: dollars(20) })).hash);
  return { n, me, vm, vg, g: guardian.publicKey() };
}

const fams = [];
for (let n = 1; n <= 5; n++) fams.push(await family(n));
await new Promise((r) => setTimeout(r, 12_000));

// 1. Families 1-3 pay the shop $60 each: it becomes known to the network.
const held = [];
for (const f of fams.slice(0, 3)) {
  const r = await invoke(f.vm, "pay", { owner: f.me, to: shop, amount: dollars(60) });
  step(`family ${f.n} pays the shop $60`, r.hash, r.result.sent ? "sent" : "short pause: shop still new");
  if (!r.result.sent) held.push({ f, id: r.result.hold_id });
}
if (held.length) {
  console.log(`    (waiting ${dep.params.vault.hold_short + 5}s for the pauses to end)`);
  await new Promise((r) => setTimeout(r, (dep.params.vault.hold_short + 5) * 1000));
  for (const { f, id } of held) step(`family ${f.n}: pause over, payment released (vouches for the shop)`, (await invoke(f.vm, "release", { hold_id: id })).hash);
}
const fw = await client(firewall, shopKey); // read-only
const v = await read(fw, "check", { recipient: shop, amount: dollars(30), typical: 0n, balance: 0n });
must(!v.new_to_network, "the shop should be known to the network now");

// 2. Family 4 sends it an unusual $900; its guardian blocks: one flag.
const blockBy = async (f) => {
  const r = await invoke(f.vm, "pay", { owner: f.me, to: shop, amount: dollars(900) });
  must(!r.result.sent, "an unusual amount should still wait");
  step(`family ${f.n} sends the shop an unusual $900`, r.hash, `paused, level ${r.result.verdict.level}`);
  const b = await invoke(f.vg, "block", { guardian: f.g, hold_id: r.result.hold_id });
  step(`family ${f.n}'s guardian blocks it`, b.hash, `shop flags now ${b.result}`);
  return b.result;
};
must((await blockBy(fams[3])) === 1, "the first block should count once");

// 3. Family 1's ordinary $30 still goes straight through.
let p = await invoke(fams[0].vm, "pay", { owner: fams[0].me, to: shop, amount: dollars(30) });
must(p.result.sent && p.result.verdict.level === 0 && p.result.verdict.flags === 1, "one family's block must not pause a known shop");
step("family 1 pays the shop $30: sent at once (1 flag, known shop, clear)", p.hash);

// 4. A second, independent family's block: now it pauses.
must((await blockBy(fams[4])) === 2, "a second family should add a second flag");
p = await invoke(fams[0].vm, "pay", { owner: fams[0].me, to: shop, amount: dollars(30) });
must(!p.result.sent && p.result.verdict.level === 1, "two families' blocks should pause it");
step("family 1 pays the shop $30 again: paused as caution (2 families blocked it)", p.hash);
step("family 1 undoes it", (await invoke(fams[0].vm, "cancel", { owner: fams[0].me, hold_id: p.result.hold_id })).hash);

writeFileSync("../deployments/testnet-rule.json", JSON.stringify({
  ranAt: new Date().toISOString(),
  purpose: "One family's block can't pause a recipient that is known to the network; a second, independent family's block does. Uses a fresh shop, not the demo pharmacy.",
  shop, steps,
}, null, 2) + "\n");
console.log("\nRule proven on testnet.");
