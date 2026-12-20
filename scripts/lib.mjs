// Shared helpers for the testnet scripts.
import { Keypair, Networks, contract, rpc } from "@stellar/stellar-sdk";

export const RPC_URL = process.env.RPC_URL ?? "https://soroban-testnet.stellar.org";
export const PASSPHRASE = Networks.TESTNET;
export const server = new rpc.Server(RPC_URL);
export const EXPLORER = "https://stellar.expert/explorer/testnet";

/** A fresh testnet account funded by Friendbot. */
export async function fundedKey() {
  const kp = Keypair.random();
  const res = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`);
  if (!res.ok) throw new Error(`friendbot ${res.status}: ${await res.text()}`);
  return kp;
}

/** A typed client for a deployed contract, signing as `kp`. */
export function client(contractId, kp) {
  return contract.Client.from({
    contractId,
    networkPassphrase: PASSPHRASE,
    rpcUrl: RPC_URL,
    publicKey: kp.publicKey(),
    ...contract.basicNodeSigner(kp, PASSPHRASE),
  });
}

/** Call a contract method that changes state; returns { result, hash }. */
export async function invoke(c, method, args) {
  const tx = await c[method](args);
  const sent = await tx.signAndSend();
  const hash = sent.sendTransactionResponse?.hash ?? sent.getTransactionResponse?.txHash;
  let result = sent.result;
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

/** Build, prepare, sign and submit raw operations; returns the final response. */
export async function submitOps(kp, ops, { TransactionBuilder, BASE_FEE }, { classic = false } = {}) {
  const acct = await server.getAccount(kp.publicKey());
  let b = new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: PASSPHRASE }).setTimeout(60);
  for (const op of ops) b = b.addOperation(op);
  let tx = b.build();
  // Contract operations need simulation for footprint and fees; classic ones can't be simulated.
  if (!classic) tx = await server.prepareTransaction(tx);
  tx.sign(kp);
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

export const dollars = (n) => BigInt(Math.round(n * 1e7));
export const fromUnits = (v) => Number(v) / 1e7;
