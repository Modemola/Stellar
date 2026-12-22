// Ask the Pause firewall about a recipient before paying them. Made for AI
// agents and scripts: read-only, no keys, no fees, one line of JSON out, and
// the exit code is the decision.
//
//   npm run -s check-recipient -- <G… or C… address> [dollars; 100 if left out]
//
// (`-s` keeps npm's own lines out of the output.) Give the real amount: under
// $50 a brand-new account isn't questioned.
//
//   exit 0  pay        (clear)
//   exit 2  ask_human  (caution, or the answer couldn't be read)
//   exit 3  refuse     (danger)
//   exit 1  error      (bad input, or testnet unreachable: don't pay)
//
// The firewall's code is checked against the hash pinned in
// deployments/testnet.json before its answer is trusted.
import { StrKey, contract, rpc } from "@stellar/stellar-sdk";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { PASSPHRASE, RPC_URL } from "./lib.mjs";
import { agentDecision, writersOf, EXIT } from "../apps/family/src/agent.js";

const dep = JSON.parse(readFileSync(new URL("../deployments/testnet.json", import.meta.url), "utf8"));
const out = (o) => console.log(JSON.stringify(o));

function fail(error) {
  // An agent that can't get an answer must not pay: say so in the output too.
  out({ decision: "error", pay: false, error });
  process.exit(EXIT.error);
}

const [recipient, amountArg = "100"] = process.argv.slice(2);
if (!recipient || !(StrKey.isValidEd25519PublicKey(recipient) || StrKey.isValidContract(recipient))) {
  fail("Give a Stellar address (G… or C…, 56 characters), then an amount in dollars, e.g. 120.");
}
const amount = Number(amountArg);
if (!Number.isFinite(amount) || amount <= 0 || amount > 1e12) fail("The amount must be a positive number of dollars.");

try {
  const firewall = dep.contracts.firewall;
  const wasm = await new rpc.Server(RPC_URL).getContractWasmByContractId(firewall);
  if (createHash("sha256").update(wasm).digest("hex") !== dep.wasmHashes.firewall) {
    fail("The firewall code on testnet doesn't match the pinned version. Not trusting its answer.");
  }
  const fw = await contract.Client.fromWasm(wasm, {
    contractId: firewall,
    networkPassphrase: PASSPHRASE,
    rpcUrl: RPC_URL, // no account needed: a read is a simulation, nothing is signed
  });
  const tx = await fw.check({ recipient, amount: BigInt(Math.round(amount * 1e7)), typical: 0n, balance: 0n });
  // Which registered wallets the blocks came from (names are extra; the
  // decision never depends on them).
  const names = Object.fromEntries([[dep.contracts.vault, "Pause"], [dep.contracts.pocket, "Pocket"]].filter(([id]) => id));
  let wallets = [];
  try { wallets = writersOf((await fw.recipient({ recipient })).result.blocks, names, Date.now() / 1000); } catch { /* names only */ }
  const d = agentDecision(tx.result, wallets);
  out({ recipient, amount, ...d, pay: d.decision === "pay", firewall, network: "testnet" });
  process.exit(d.exit);
} catch (e) {
  fail(`Couldn't ask the firewall: ${String(e?.message ?? e).slice(0, 200)}`);
}
