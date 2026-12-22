// Fees too big for an ordinary transaction.
//
// Storage rent climbs steeply while all of testnet's data is over the
// network's target (7 GB, passed on Dec 22, 2026), and an ordinary
// transaction's fee field stops at 429 XLM. A fee-bump transaction's doesn't,
// so past a threshold the signer signs with a tiny fee of their own and
// another account pays the real one. Below it nothing changes.
import { Networks, TransactionBuilder, rpc } from "@stellar/stellar-sdk";

const PASS = Networks.TESTNET;
/** The most offered for a place in the ledger, in stroops (0.001 XLM). Only the
 * going rate is charged, usually 100; the rest is for a busy minute. */
export const INCLUSION_FEE = "10000";
/** Estimates up to here (150 test XLM) go in the ordinary way: the app
 * doubles them for safety, and the field holds 429. */
export const ORDINARY_MAX = 1_500_000_000n;

const sorobanData = (envelope) => (envelope.v1?.tx.ext.type === "sorobanData" ? envelope.v1.tx.ext.sorobanData : null);
/** What the signer's own transaction offers when someone else pays. */
const OWN_FEE = "100";
/** What a transaction offers to pay: its fee, or, when that is only the token
 * one, the resource fee declared inside. */
export function feeOf(tx) {
  if (tx.fee !== OWN_FEE) return BigInt(tx.fee); // every ordinary call: no parsing
  return sorobanData(tx.toEnvelope())?.resourceFee ?? BigInt(tx.fee);
}
/** The same call with a tiny fee of its own and `resourceFee` declared. It is
 * only valid inside a fee-bump. */
export function withResourceFee(tx, resourceFee) {
  const envelope = tx.toEnvelope(), data = sorobanData(envelope);
  if (!data) throw new Error("not a contract call");
  envelope.v1.tx.fee = +OWN_FEE;
  data.resourceFee = BigInt(resourceFee);
  return TransactionBuilder.fromXDR(envelope.toXDR("base64"), PASS);
}
/** Does this signed transaction need someone else to carry its fee? */
export const needsPayer = (tx) => feeOf(tx) > BigInt(tx.fee);
/** Wrap a signed transaction so that `payer` pays its fee. */
export function paidBy(payer, tx) {
  const bump = TransactionBuilder.buildFeeBumpTransaction(payer, INCLUSION_FEE, tx, PASS);
  bump.sign(payer);
  return bump;
}

/** The SDK refuses to assemble a transaction whose fee doesn't fit, so a big
 * estimate is set aside as `bigFee` and a small one put in its place. */
export function setAside(sim) {
  if (!rpc.Api.isSimulationSuccess(sim) || BigInt(sim.minResourceFee) <= ORDINARY_MAX) return sim;
  sim.bigFee = BigInt(sim.minResourceFee);
  sim.minResourceFee = OWN_FEE;
  sim.transactionData.setResourceFee(OWN_FEE);
  return sim;
}
export class Server extends rpc.Server {
  async simulateTransaction(...args) { return setAside(await super.simulateTransaction(...args)); }
}
