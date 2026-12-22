// Shared helpers for the testnet scripts.
import * as sdk from "@stellar/stellar-sdk";
import { readFileSync } from "node:fs";
import { bigFees, feeOf, friendbot, needsPayer } from "../apps/family/src/fees.js";

const { Keypair, Networks, contract, rpc } = sdk;

export const RPC_URL = process.env.RPC_URL ?? "https://soroban-testnet.stellar.org";
export const PASSPHRASE = Networks.TESTNET;
// Rent can push a fee past what an ordinary transaction holds; see fees.js.
const { Purse, Server, bidFor, paidBy } = bigFees(sdk, PASSPHRASE);
export const server = new Server(RPC_URL);
export const EXPLORER = "https://stellar.expert/explorer/testnet";

/** A fresh testnet account funded by Friendbot. */
export async function fundedKey() {
  const kp = Keypair.random();
  await friendbot(kp.publicKey());
  return kp;
}

/** A typed client for a deployed contract, signing as `kp`. */
export async function client(contractId, kp) {
  const c = await contract.Client.from({
    contractId,
    networkPassphrase: PASSPHRASE,
    rpcUrl: RPC_URL,
    server,
    publicKey: kp.publicKey(),
    ...contract.basicNodeSigner(kp, PASSPHRASE),
  });
  signers.set(c, kp);
  return c;
}
const signers = new WeakMap(), purses = new Map();

/** Sign, submit and wait. A fee too big for the transaction itself is paid by
 * the same account through a fee-bump. */
async function land(kp, tx) {
  tx.sign(kp);
  if (!needsPayer(tx)) return submit(tx);
  const id = kp.publicKey();
  if (!purses.has(id)) purses.set(id, new Purse({ key: kp, server, fund: friendbot, submit }));
  const paid = await purses.get(id).reserve(feeOf(tx));
  try { return await submit(paidBy(kp, tx)); } finally { paid(); }
}
async function submit(tx) {
  let sent = await server.sendTransaction(tx);
  // "Try again later" means testnet didn't take it: the same signed
  // transaction can safely be sent again.
  for (let i = 0; sent.status === "TRY_AGAIN_LATER" && i < 5; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    sent = await server.sendTransaction(tx);
  }
  if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") throw new Error(`send failed: ${sent.status} ${JSON.stringify(sent.errorResult ?? "")}`);
  for (let i = 0; i < 40; i++) {
    // One look that fails says nothing about the transaction: look again.
    const got = await server.getTransaction(sent.hash).catch(() => ({}));
    if (got.status === "SUCCESS") return { hash: sent.hash, got };
    if (got.status === "FAILED") throw rejected(sent.hash);
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`tx ${sent.hash} timed out`);
}

/** The ledger refused it, so nothing changed and it can't land later. */
const rejected = (hash) => Object.assign(new Error(`tx ${hash} failed: ${EXPLORER}/tx/${hash}`), { rejected: true });

/** Call a contract method that changes state; returns { result, hash }.
 * A transaction pays for exactly what it was about to do. When someone else's
 * block or payment lands in between, that can be too little, and the ledger
 * refuses it. Then ask again with what is true now, and send a new one. */
export async function invoke(c, method, args) {
  for (let tries = 1; ; tries++) {
    try { return await attempt(c, method, args); } catch (e) {
      if (!e.rejected || tries >= 3) throw e;
      console.log(`    (${method}: something changed on the network meanwhile; trying again)`);
    }
  }
}
async function attempt(c, method, args) {
  const tx = await c[method](args);
  let hash, result;
  if (tx.simulation?.bigFee) {
    const done = await land(signers.get(c), bidFor(tx, tx.built));
    hash = done.hash;
    result = tx.options.parseResultXdr(done.got.returnValue);
  } else {
    const sent = await tx.signAndSend();
    hash = sent.sendTransactionResponse?.hash ?? sent.getTransactionResponse?.txHash;
    if (sent.getTransactionResponse?.status === "FAILED") throw rejected(hash);
    result = sent.result;
  }
  if (result && typeof result.isOk === "function") {
    if (result.isErr()) throw new Error(`${method} failed: ${JSON.stringify(result.unwrapErr())}`);
    result = result.unwrap();
  }
  return { result, hash };
}

/** Read-only call (simulation only). */
export async function read(c, method, args) {
  const tx = await c[method](args);
  let r = tx.result;
  if (r && typeof r.isOk === "function") r = r.unwrap();
  return r;
}

/** Build, prepare, sign and submit raw operations; returns the final response.
 * `data`: the footprint, for the operations that need one up front. */
export async function submitOps(kp, ops, { TransactionBuilder, BASE_FEE }, { classic = false, data } = {}) {
  const acct = await server.getAccount(kp.publicKey());
  let b = new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: PASSPHRASE }).setTimeout(60);
  for (const op of ops) b = b.addOperation(op);
  if (data) b = b.setSorobanData(data);
  let tx = b.build();
  // Contract operations need simulation for footprint and fees; classic ones can't be simulated.
  if (!classic) {
    const simulation = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(simulation)) throw new Error(simulation.error);
    tx = bidFor({ simulation }, rpc.assembleTransaction(tx, simulation).build());
  }
  return land(kp, tx);
}

/** Trust has to age: a vouch counts only after the firewall's public delay.
 * Wait for it, and return whether the recipient is known then. */
export async function untilKnown(fw, recipient, delaySecs) {
  console.log(`    (waiting up to ${delaySecs + 30}s: vouches count after a public delay)`);
  for (const end = Date.now() + (delaySecs + 30) * 1000; Date.now() < end; await new Promise((r) => setTimeout(r, 5000))) {
    if (!(await read(fw, "check", { recipient, amount: dollars(30), typical: 0n, balance: 0n })).new_to_network) return true;
  }
  return false;
}

/** A contract as built here by `stellar contract build`. */
export function built(name) {
  try { return readFileSync(new URL(`../target/wasm32v1-none/release/${name}.wasm`, import.meta.url)); } catch {
    throw new Error(`${name}.wasm isn't built yet. Run \`stellar contract build\` in the repo root first.`);
  }
}

export const dollars = (n) => BigInt(Math.round(n * 1e7));
export const fromUnits = (v) => Number(v) / 1e7;
