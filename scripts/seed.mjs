// Gives the demo pharmacy, and any spares (new-pharmacy.mjs --spare), their
// good standing on testnet, the same way any recipient earns it: three established families, each with its own
// guardian, pay it $60 (over the firewall's $50 minimum) through the vault.
// Writes every transaction hash to ../deployments/testnet-seed.json.
//
//   cd scripts && npm install && npm run seed
//
// Pharmacies that already have it are skipped.
// The scam account gets no seed: its flags only come from real blocks by
// families using the app (and the e2e tests, which are such families).
import { writeFileSync, readFileSync } from "node:fs";
import { client, dollars, fundedKey, invoke, read, untilKnown, EXPLORER } from "./lib.mjs";
import { renew, sharedEntries } from "./renew.mjs";

const dep = JSON.parse(readFileSync("../deployments/testnet.json", "utf8"));
const { vault, faucet, firewall } = dep.contracts;
const pharmacy = dep.payees.pharmacy.address;
const spares = (dep.sparePharmacies || []).map((p) => p.address);
const OUT = "../deployments/testnet-seed.json";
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

// Only the ones still new to the network.
const reader = await client(firewall, await fundedKey());
const standing = async (a) => {
  const [rec, v] = await Promise.all([read(reader, "recipient", { recipient: a }), read(reader, "check", { recipient: a, amount: dollars(30), typical: 0n, balance: 0n })]);
  return { vouches: rec?.vouches?.length ?? 0, isNew: v.new_to_network };
};
const todo = [];
for (const a of [pharmacy, ...spares]) if ((await standing(a)).isNew) todo.push(a);
if (!todo.length) { console.log("Every demo pharmacy already has its standing. Nothing to do."); process.exit(0); }
const nameOf = (a) => (a === pharmacy ? "the pharmacy" : `spare pharmacy ${spares.indexOf(a) + 1}`);

const fams = [];
for (let n = 1; n <= 3; n++) fams.push(await family(n));
await new Promise((r) => setTimeout(r, 12_000));
// While the pharmacy is still new to the network, each $60 payment waits the
// short pause (testnet: 2 minutes); then anyone can release it.
const held = [];
for (const to of todo) for (const [i, f] of fams.entries()) {
  const r = await invoke(f.vm, "pay", { owner: f.me, to, amount: dollars(60) });
  if (r.result.sent || r.result.verdict.level !== 1) throw new Error("a new recipient should get a short pause");
  step(`family ${i + 1}: established, pays ${nameOf(to)} $60 (short pause: new to the network)`, r.hash);
  held.push({ f, i, to, id: r.result.hold_id });
}
console.log(`    (waiting ${dep.params.vault.hold_short + 5}s for the pauses to end)`);
await new Promise((r) => setTimeout(r, (dep.params.vault.hold_short + 5) * 1000));
for (const { f, i, to, id } of held) {
  step(`family ${i + 1}: pause over, payment to ${nameOf(to)} released (vouches)`, (await invoke(f.vm, "release", { hold_id: id })).hash);
}

const vouches = {};
for (const a of todo) await untilKnown(reader, a, dep.params.firewallRoleDelaySecs);
for (const a of todo) {
  const st = await standing(a);
  vouches[a] = st.vouches;
  console.log(`${nameOf(a)}: ${st.vouches} vouches, new to network: ${st.isNew}`);
  if (st.isNew) throw new Error(`${nameOf(a)} should now be known`);
}
// Seeding only spares adds to the record of the main pharmacy's own seeding.
const run = { ranAt: new Date().toISOString(), vouches, steps };
let old = {};
try { old = JSON.parse(readFileSync(OUT, "utf8")); } catch { /* first run */ }
const main = todo.includes(pharmacy)
  ? { ranAt: run.ranAt, purpose: "Three established families with distinct guardians pay the demo pharmacy $60 each, so it is known to the network.", pharmacy, vouches: vouches[pharmacy], steps }
  : old;
// Earlier runs for spares that are still in use stay on record, latest first.
const runs = [todo.some((a) => a !== pharmacy) ? run : [], old.spares ?? []].flat().filter((r) => spares.some((a) => a in r.vouches));
writeFileSync(OUT, JSON.stringify({ ...main, spares: runs.length ? runs : undefined }, null, 2) + "\n");
console.log("\nStorage rent, prepaid to the network's maximum:");
await renew(sharedEntries(dep), await fundedKey());
console.log("\nSeed done.");
