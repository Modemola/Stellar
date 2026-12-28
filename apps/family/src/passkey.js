// Ada signs with a passkey (Face ID, fingerprint or a security key) instead
// of a browser key. Her vault is then owned by a passkey smart account: a
// contract whose only signer is the passkey on her device. Loaded only when
// someone chooses it, so the default demo never downloads this code.
//
// The smart account is OpenZeppelin's stellar-accounts contract (an earlier
// version was audited, this one wasn't: docs/proof.md), deployed through smart-account-kit 0.11.1 (the route proven in
// docs/history/spike.md, every transaction in deployments/testnet-passkey.json).
// Fees are paid by Ada's throwaway testnet key, which never signs for her
// money: only the passkey can.
import { rpc } from "@stellar/stellar-sdk";
import { SmartAccountKit, LocalStorageAdapter } from "smart-account-kit";
// (The kit's own signAndSubmit re-simulates without a resource margin, so
// about half of the payments failed on the ledger with "resource limit
// exceeded". The app does that last step itself, as for key-signed calls.)
import { ACCOUNT_WASM_HASH, PASS, RPC, Server, WEBAUTHN_VERIFIER, setAside, sleep, within } from "./chain.js";

// The kit makes its own RPC client inside the SDK while it builds a wallet, so
// a fee too big to assemble (see fees.js) has to be set aside there as well.
const { simulateTransaction } = rpc.Server.prototype;
rpc.Server.prototype.simulateTransaction = async function (...args) { return setAside(await simulateTransaction.apply(this, args)); };
rpc.Server.prototype.getAccountEntry = Server.prototype.getAccountEntry; // a blip there isn't "no such account" either

/** Ledgers an approval stays good for: about 5 minutes, enough to find the
 * phone or key and to send it a few times. The kit's own default is an hour,
 * in which anyone who saw a rejected payment could still send it. */
const GOOD_FOR = 60;

/** Is there any way to use a passkey in this browser? */
export const passkeysPossible = () => typeof window !== "undefined" && !!window.PublicKeyCredential && window.isSecureContext;

export class Passkey {
  /** `feeKey`: Ada's funded testnet keypair, which pays fees and deploys the
   * wallet. `saved`: { credentialId, contractId } from an earlier visit. */
  constructor(feeKey, saved) {
    this.storage = new LocalStorageAdapter();
    this.kit = new SmartAccountKit({
      rpcUrl: RPC,
      networkPassphrase: PASS,
      accountWasmHash: ACCOUNT_WASM_HASH,
      webauthnVerifierAddress: WEBAUTHN_VERIFIER,
      deployerSecret: feeKey.secret(),
      storage: this.storage,
      indexerUrl: false,
      horizonUrl: false,
      rpName: "Pause demo",
      signatureExpirationLedgers: GOOD_FOR,
    });
    this.saved = saved;
    this.ready = null;
  }

  /** Make Ada's passkey (one prompt) and her wallet, which `send` puts on
   * testnet. Then connect, which checks the wallet on the ledger. */
  async create(send) {
    const w = await this.kit.createWallet("Pause demo", "Ada", { autoSubmit: false });
    if (!w?.contractId || !w?.credentialId || !w?.signedTransaction) throw new Error("The passkey wallet wasn't created. Please try again.");
    const { hash, ledger } = await send(w.signedTransaction);
    // The kit only trusts a wallet whose creation it can look up and check.
    await this.storage.update(w.credentialId, { creationTransactionHash: hash, creationLedger: ledger, deploymentStatus: "deployed" });
    this.saved = { credentialId: w.credentialId, contractId: w.contractId };
    // A testnet node can be a ledger behind and not know the wallet yet.
    for (let i = 0; ; i++) {
      try { await this.connect(); return this.saved; } catch (e) { if (i >= 5) throw e; await sleep(1000); }
    }
  }

  /** After a reload: reconnect to the wallet made earlier in this browser. */
  connect() {
    if (!this.ready) {
      const { credentialId, contractId } = this.saved || {};
      this.ready = within(this.kit.connectWallet({ credentialId, contractId })).then(() => {});
      this.ready.catch(() => { this.ready = null; }); // a blip must not stick
    }
    return this.ready;
  }

  /** Sign the call's authorisation entries with the passkey (one prompt).
   * Only those entries: re-simulating, fees and submitting stay with the
   * app (chain.js), which checks the result again before the fee key signs.
   * Returns the signed authorisation entries. */
  async signAuth(tx) {
    await this.connect();
    try {
      await this.kit.sign(tx);
    } catch (e) {
      const msg = String(e?.message ?? e);
      const cancelled = /NotAllowed|cancel|abort/i.test(`${e?.name} ${msg}`);
      const err = new Error(cancelled ? "The passkey request was cancelled. Nothing was sent." : msg);
      err.cancelled = cancelled;
      throw err;
    }
    return tx.built.operations[0].auth;
  }
}
