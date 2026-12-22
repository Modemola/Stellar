// Shared helpers for the testnet scripts.
import * as sdk from "@stellar/stellar-sdk";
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
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error(`send failed: ${JSON.stringify(sent.errorResult)}`);
  for (let i = 0; i < 40; i++) {
    const got = await server.getTransaction(sent.hash);
    if (got.status === "SUCCESS") return { hash: sent.hash, got };
    if (got.status === "FAILED") throw new Error(`tx ${sent.hash} failed`);
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`tx ${sent.hash} timed out`);
}

/** Call a contract method that changes state; returns { result, hash }. */
export async function invoke(c, method, args) {
  const tx = await c[method](args);
  let hash, result;
  if (tx.simulation?.bigFee) {
    const done = await land(signers.get(c), bidFor(tx, tx.built));
    hash = done.hash;
    result = tx.options.parseResultXdr(done.got.returnValue);
  } else {
    const sent = await tx.signAndSend();
    hash = sent.sendTransactionResponse?.hash ?? sent.getTransactionResponse?.txHash;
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

export const dollars = (n) => BigInt(Math.round(n * 1e7));
export const fromUnits = (v) => Number(v) / 1e7;
