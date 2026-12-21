// Ada signs with a passkey (Face ID, fingerprint or a security key) instead
// of a browser key. Her vault is then owned by a passkey smart account: a
// contract whose only signer is the passkey on her device. Loaded only when
// someone chooses it, so the default demo never downloads this code.
//
// The smart account is OpenZeppelin's audited stellar-accounts contract,
// deployed through smart-account-kit 0.11.1 (the route proven in
// docs/spike.md, every transaction in deployments/testnet-passkey.json).
// Fees are paid by Ada's throwaway testnet key, which never signs for her
// money: only the passkey can.
import { SmartAccountKit, LocalStorageAdapter } from "smart-account-kit";
import { PASS, RPC } from "./chain.js";

// The smart-account code and WebAuthn verifier on testnet that the kit
// deploys and checks against (the kit refuses wallets running other code).
const ACCOUNT_WASM_HASH = "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1";
const WEBAUTHN_VERIFIER = "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F";

/** Is there any way to use a passkey in this browser? */
export const passkeysPossible = () => typeof window !== "undefined" && !!window.PublicKeyCredential && window.isSecureContext;

export class Passkey {
  /** `feeKey`: Ada's funded testnet keypair, which pays fees and deploys the
   * wallet. `saved`: { credentialId, contractId } from an earlier visit. */
  constructor(feeKey, saved) {
    this.kit = new SmartAccountKit({
      rpcUrl: RPC,
      networkPassphrase: PASS,
      accountWasmHash: ACCOUNT_WASM_HASH,
      webauthnVerifierAddress: WEBAUTHN_VERIFIER,
      deployerSecret: feeKey.secret(),
      storage: new LocalStorageAdapter(),
      indexerUrl: false,
      horizonUrl: false,
      rpName: "Pause demo",
    });
    this.saved = saved;
    this.ready = null;
  }

  /** Make Ada's passkey and deploy her wallet (one passkey prompt). */
  async create() {
    const w = await this.kit.createWallet("Pause demo", "Ada", { autoSubmit: true, forceMethod: "rpc" });
    if (!w?.contractId || !w?.credentialId) throw new Error("The passkey wallet wasn't created. Please try again.");
    this.saved = { credentialId: w.credentialId, contractId: w.contractId };
    this.ready = Promise.resolve();
    return this.saved;
  }

  /** After a reload: reconnect to the wallet made earlier in this browser. */
  connect() {
    if (!this.ready) {
      const { credentialId, contractId } = this.saved || {};
      this.ready = this.kit.connectWallet({ credentialId, contractId }).then(() => {});
      this.ready.catch(() => { this.ready = null; }); // a blip must not stick
    }
    return this.ready;
  }

  /** Sign the call's authorisation with the passkey (one prompt), then
   * submit with the fee key. The caller has already checked the call. */
  async signAndSubmit(tx) {
    await this.connect();
    const r = await this.kit.signAndSubmit(tx, { forceMethod: "rpc" });
    if (!r?.success) {
      const msg = String(r?.error?.message ?? r?.error ?? "The passkey payment didn't go through");
      const err = new Error(/NotAllowed|cancel|abort/i.test(msg) ? "The passkey request was cancelled. Nothing was sent." : msg);
      err.cancelled = /NotAllowed|cancel|abort/i.test(msg);
      throw err;
    }
    return r.hash;
  }
}
