// Gives the demo pharmacy its good standing on testnet, the same way any
// recipient earns it: three established families, each with its own
// guardian, pay it $60 (over the firewall's $50 minimum) through the vault.
// Writes every transaction hash to ../deployments/testnet-seed.json.
//
//   cd scripts && npm install && npm run seed
//
// The scam account gets no seed: its flags only come from real blocks by
// families using the app (and the e2e tests, which are such families).
import { writeFileSync, readFileSync } from "node:fs";
import { client, dollars, fundedKey, invoke, read, EXPLORER } from "./lib.mjs";

const dep = JSON.parse(readFileSync("../deployments/testnet.json", "utf8"));
const { vault, faucet, firewall } = dep.contracts;
const pharmacy = dep.payees.pharmacy.address;
const steps = [];
const step = (what, hash) => {
  steps.push({ what, tx: hash });
  console.log(`OK  ${what}\n    ${EXPLORER}/tx/${hash}`);
};

async function family(n) {
  const [mum, guardian] = await Promise.all([fundedKey(), fundedKey()]);
  const vm = await client(vault, mum);
  const me = mum.publicKey();
  step(`family ${n}: opens a vault`, (await invoke(vm, "open", { owner: me })).hash);
  step(`family ${n}: $2,000 from the test faucet`, (await invoke(await client(faucet, guardian), "fund_vault", { owner: me })).hash);
  await invoke(vm, "propose", { owner: me, change: { tag: "Guardian", values: [guardian.publicKey()] } });
  step(`family ${n}: guardian accepts`, (await invoke(await client(vault, guardian), "accept_guardian", { guardian: guardian.publicKey(), owner: me })).hash);
  // A first payment, so the family has history (testnet: 1 payment + 10 s).
  step(`family ${n}: first payment, $20`, (await invoke(vm, "pay", { owner: me, to: pharmacy, amount: dollars(20) })).hash);
  return { mum, vm, me };
}

const fams = [];
for (let n = 1; n <= 3; n++) fams.push(await family(n));
await new Promise((r) => setTimeout(r, 12_000));
// While the pharmacy is still new to the network, each $60 payment waits the
// short pause (testnet: 2 minutes); then anyone can release it.
const held = [];
for (const [i, f] of fams.entries()) {
  const r = await invoke(f.vm, "pay", { owner: f.me, to: pharmacy, amount: dollars(60) });
  if (r.result.sent || r.result.verdict.level !== 1) throw new Error("a new recipient should get a short pause");
  step(`family ${i + 1}: established, pays the pharmacy $60 (short pause: new to the network)`, r.hash);
  held.push({ f, i, id: r.result.hold_id });
}
console.log(`    (waiting ${dep.params.vault.hold_short + 5}s for the pauses to end)`);
await new Promise((r) => setTimeout(r, (dep.params.vault.hold_short + 5) * 1000));
for (const { f, i, id } of held) {
  step(`family ${i + 1}: pause over, payment released (vouches)`, (await invoke(f.vm, "release", { hold_id: id })).hash);
}

const fw = await client(firewall, fams[0].mum);
const rec = await read(fw, "recipient", { recipient: pharmacy });
const v = await read(fw, "check", { recipient: pharmacy, amount: dollars(30), typical: 0n, balance: 0n });
console.log(`pharmacy: ${rec.vouches.length} vouches, new to network: ${v.new_to_network}`);
if (v.new_to_network) throw new Error("the pharmacy should now be known");
writeFileSync("../deployments/testnet-seed.json", JSON.stringify({
  ranAt: new Date().toISOString(),
  purpose: "Three established families with distinct guardians pay the demo pharmacy $60 each, so it is known to the network.",
  pharmacy, vouches: rec.vouches.length, steps,
}, null, 2) + "\n");
console.log("\nSeed done.");
