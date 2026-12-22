// Fees too big for an ordinary transaction.
//
// Storage rent climbs steeply while all of testnet's data is over the
// network's target (7 GB, passed on Dec 22, 2026), and an ordinary
// transaction's fee field stops at 429 XLM. A fee-bump transaction's doesn't,
// so past a threshold the signer signs with a tiny fee of their own and a
// throwaway account pays the real one, asking Friendbot for more test XLM
// when it runs short. Below the threshold nothing changes.
//
// The app and the scripts share this file, each with its own copy of the
// Stellar SDK, so the SDK is handed in rather than imported.

/** The most offered for a place in the ledger, in stroops (0.001 XLM). Only the
 * going rate is charged, usually 100; the rest is for a busy minute. */
export const INCLUSION_FEE = "10000";
/** Estimates up to here (150 test XLM) go in the ordinary way: the app
 * doubles them for safety, and the field holds 429. */
export const ORDINARY_MAX = 1_500_000_000n;
/** What the signer's own transaction offers when someone else pays. */
const OWN_FEE = "100";
/** The most the app will offer for one call. Usually a call costs far under
 * 1 test XLM, but rent can climb many thousandfold while all of testnet's
 * storage is over its target. Test XLM is free, and big fees come out of this
 * browser's throwaway account, never the visitor's own wallet, so this only
 * has to stop an absurd one. Mainnet would need a tight limit. */
export const MAX_FEE = 600_000_000_000n; // 60,000 test XLM
/** Friendbot gives each new account 10,000 XLM; a little stays behind. */
const REFILL = 99_990_000_000n;
/** New accounts asked of Friendbot at once, at most: 80,000 test XLM. */
export const MAX_REFILLS = 8;
/** Kept in the payer's account: its reserve, and small fees of its own. */
const KEEP = 50_000_000n;

/** Have Friendbot create a test account with 10,000 test XLM. It can answer
 * "timed out" for an account it did fill, so ask again, and take "it already
 * has its money" (worded in two ways) for a yes. */
export async function friendbot(address, ask = fetch, pause = 1500) {
  const start = Date.now();
  let last, lost = 0;
  for (let i = 1; i <= 4; i++) {
    try {
      const r = await ask(`https://friendbot.stellar.org/?addr=${address}`);
      if (r.ok || /createAccountAlreadyExist|already funded/i.test(await r.text())) return;
      last = new Error(`Stellar's Friendbot, which gives out test money, isn't answering right now (${r.status}). Please try again in a minute.`);
    } catch (e) {
      // A dropped connection gets one more try; long silence is reported now.
      if (lost++ || Date.now() - start > 20_000) throw e;
      last = e;
    }
    if (i < 4) await new Promise((done) => setTimeout(done, i * pause));
  }
  throw last;
}

const sorobanData = (envelope) => (envelope.v1?.tx.ext.type === "sorobanData" ? envelope.v1.tx.ext.sorobanData : null);

/** What a transaction offers to pay: its fee, or, when that is only the token
 * one, the resource fee declared inside. */
export function feeOf(tx) {
  if (tx.fee !== OWN_FEE) return BigInt(tx.fee); // every ordinary call: no parsing
  return sorobanData(tx.toEnvelope())?.resourceFee ?? BigInt(tx.fee);
}
/** Does this signed transaction need someone else to carry its fee? */
export const needsPayer = (tx) => feeOf(tx) > BigInt(tx.fee);

export function bigFees({ TransactionBuilder, Operation, Keypair, rpc, xdr }, passphrase) {
  /** The same call with a tiny fee of its own and `resourceFee` declared. It
   * is only valid inside a fee-bump. */
  function withResourceFee(tx, resourceFee) {
    const envelope = tx.toEnvelope(), data = sorobanData(envelope);
    if (!data) throw new Error("not a contract call");
    envelope.v1.tx.fee = +OWN_FEE;
    data.resourceFee = BigInt(resourceFee);
    return TransactionBuilder.fromXDR(envelope.toXDR("base64"), passphrase);
  }
  /** The transaction to sign: as assembled, or, when the fee was too big to
   * assemble, with the real one written in. Half as much again is offered in
   * case the price rises before it lands; what isn't used comes back. */
  function bidFor({ simulation }, built) {
    return simulation?.bigFee ? withResourceFee(built, (simulation.bigFee * 3n) / 2n + 10_000n) : built;
  }
  /** Wrap a signed transaction so that `payer` pays its fee. */
  function paidBy(payer, tx) {
    const bump = TransactionBuilder.buildFeeBumpTransaction(payer, INCLUSION_FEE, tx, passphrase);
    bump.sign(payer);
    return bump;
  }
  /** The SDK refuses to assemble a transaction whose fee doesn't fit, so a big
   * estimate is set aside as `bigFee` and a small one put in its place. */
  function setAside(sim) {
    if (!rpc.Api.isSimulationSuccess(sim) || BigInt(sim.minResourceFee) <= ORDINARY_MAX) return sim;
    sim.bigFee = BigInt(sim.minResourceFee);
    sim.minResourceFee = OWN_FEE;
    sim.transactionData.setResourceFee(OWN_FEE);
    return sim;
  }
  class Server extends rpc.Server {
    async simulateTransaction(...args) { return setAside(await super.simulateTransaction(...args)); }
    /** The SDK reports every failure here as "Account not found", a dropped
     * connection or a busy server too. Say that only when testnet did answer,
     * and has no such account. */
    async getAccountEntry(address) {
      const { entries } = await this.getLedgerEntries(xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: Keypair.fromPublicKey(address).xdrPublicKey() })));
      if (!entries.length) throw new Error(`Account not found: ${address}`);
      return entries[0].val.value;
    }
  }

  /** The throwaway account that pays big fees.
   *   key: its keypair · server: an RPC server
   *   fund(address): have Friendbot create an account
   *   submit(tx): send a signed transaction and wait until it is in a ledger
   *   behind(): seconds this device's clock is behind the ledger's */
  class Purse {
    constructor({ key, server, fund, submit, behind = () => 0 }) {
      Object.assign(this, { key, server, fund, submit, behind });
      this.promised = 0n; // offered by transactions still on their way
      this.line = Promise.resolve();
    }
    /** Make sure `fee` can be paid. Returns a function to call once the
     * transaction has landed or failed. One at a time: two payments must not
     * count the same money. */
    reserve(fee) {
      const turn = this.line.then(async () => {
        const short = async (want) => want + this.promised + KEEP - (await this.server.getAccountEntry(this.key.publicKey())).balance;
        // A top-up takes about 10 s, so make it last for the next few calls.
        const missing = await short(fee);
        if (missing > 0n) await this.refill(missing, missing + fee);
        this.promised += fee;
        return () => { this.promised -= fee; };
      });
      this.line = turn.catch(() => {});
      return turn;
    }
    /** Friendbot only fills new accounts, so make some and merge them in. */
    async refill(missing, better = missing) {
      const accounts = (x) => Number((x + REFILL - 1n) / REFILL);
      const n = Math.max(accounts(missing), Math.min(accounts(better), MAX_REFILLS));
      if (n > MAX_REFILLS) throw new Error(`Testnet asked for an unusually high fee (about ${Math.round(Number(missing) / 1e7).toLocaleString("en")} test XLM more than this demo has), so nothing was sent.`);
      const extra = Array.from({ length: n }, () => Keypair.random());
      await Promise.all(extra.map((k) => this.fund(k.publicKey())));
      const b = new TransactionBuilder(await this.server.getAccount(extra[0].publicKey()), { fee: INCLUSION_FEE, networkPassphrase: passphrase }).setTimeout(120 + this.behind());
      for (const k of extra) b.addOperation(Operation.accountMerge({ source: k.publicKey(), destination: this.key.publicKey() }));
      const tx = b.build();
      tx.sign(...extra);
      await this.submit(tx);
    }
  }
  return { withResourceFee, bidFor, paidBy, setAside, Server, Purse };
}
