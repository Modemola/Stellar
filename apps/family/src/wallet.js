// Ada signs with the visitor's own Stellar wallet instead of a key this
// browser made. The wallet's account owns her vault and approves each of her
// payments; the app never sees its secret. Two kinds are supported:
//   extension  Freighter, in a desktop browser (its official 10 KB library)
//   web        Albedo, a page in its own tab, so it works on phones too
// This file only talks to wallets. What gets signed is checked in chain.js,
// before the wallet is asked and again on what it hands back.
//
// Everything is on testnet. A Stellar signature covers the network's name, so
// one made here is worthless on mainnet, even for the same account.
const PASS = "Test SDF Network ; September 2015";
const WEB = "https://albedo.link";
export const KINDS = {
  extension: { name: "Freighter", note: "Browser extension, on a computer" },
  web: { name: "Albedo", note: "Opens in its own tab. Works on phones" },
};
const isAddress = (a) => typeof a === "string" && /^G[A-Z2-7]{55}$/.test(a);

/** A wallet said no, isn't there or is set up wrong. `message` is written for
 * the visitor: nothing was sent whenever this is thrown. */
export class WalletError extends Error {}
const declined = () => new WalletError("You said no in your wallet, so nothing was sent.");

/** The wallet for a session: `kind` and, once connected, its `address`. */
export function makeWallet({ kind, address } = {}) {
  if (kind === "extension") return new ExtensionWallet(address);
  if (kind === "web") return new WebWallet(address);
  throw new WalletError("This app doesn't know that wallet.");
}

class ExtensionWallet {
  constructor(address) { this.address = address; }
  /** Can the app ask again by itself, without a new tap? */
  asksWithoutTap = true;
  arm() {}
  disarm() {}
  api() { return import("@stellar/freighter-api").then((m) => m.default ?? m); }

  async connect() {
    const api = await this.api();
    if (!(await api.isConnected()).isConnected) {
      throw new WalletError("Freighter isn't in this browser. Install it from freighter.app and reload this page, or choose another way to sign.");
    }
    const { address, error } = await api.requestAccess();
    if (error || !isAddress(address)) throw new WalletError("Freighter didn't share an account. Unlock it and try again.");
    await this.onTestnet(api);
    return (this.address = address);
  }
  async onTestnet(api) {
    const { networkPassphrase, error } = await api.getNetworkDetails();
    if (error || !networkPassphrase) throw new WalletError("Freighter didn't answer. Unlock it and try again.");
    if (networkPassphrase !== PASS) throw new WalletError("Freighter is on another network. Switch it to Test Net, then try again. Pause only uses test money.");
  }
  /** Have the wallet sign one transaction (base64 XDR in and out). */
  async sign(xdr) {
    const api = await this.api();
    await this.onTestnet(api);
    const r = await api.signTransaction(xdr, { networkPassphrase: PASS, address: this.address });
    if (r.error) {
      if (r.error.code === -4 || /reject|declin/i.test(String(r.error.message))) throw declined();
      throw new WalletError(`Freighter couldn't sign: ${String(r.error.message || "no reason given").slice(0, 120)} Nothing was sent.`);
    }
    if (r.signerAddress && r.signerAddress !== this.address) {
      throw new WalletError(`Freighter signed with a different account. Switch back to ${short(this.address)} and try again. Nothing was sent.`);
    }
    return r.signedTxXdr;
  }
}

/** Albedo has no extension: its page opens in a new tab and the two talk with
 * postMessage. This is the small part of its protocol (version 3) the app
 * needs. Unlike the published library it only listens to Albedo's own page,
 * and notices when that page is closed. */
class WebWallet {
  constructor(address) { this.address = address; }
  asksWithoutTap = false; // browsers only open a tab straight after a tap

  /** Open the wallet's page. Call it directly in a tap's handler: the
   * transaction is prepared while the page loads. */
  arm() {
    this.disarm();
    const win = window.open(`${WEB}/confirm`, "_blank", "popup,width=480,height=640");
    if (!win) return;
    const page = (this.page = { win });
    page.loaded = new Promise((ok) => {
      page.listen = (e) => {
        if (e.origin !== WEB || e.source !== win) return;
        if (e.data?.albedo) ok();
        page.answer?.(e.data?.albedoIntentResult);
      };
    });
    window.addEventListener("message", page.listen);
  }
  /** Close the page again, e.g. when there turned out to be nothing to sign. */
  disarm() {
    const page = this.page;
    this.page = null;
    if (!page) return;
    window.removeEventListener("message", page.listen);
    try { page.win.close(); } catch { /* already gone */ }
  }
  async ask(request) {
    if (!this.page) this.arm();
    const page = this.page;
    if (!page) throw new WalletError("Your browser didn't let the wallet open. Allow pop-ups for this page and try again. Nothing was sent.");
    const id = crypto.randomUUID();
    let watch, slow;
    try {
      const gone = new Promise((_, no) => { watch = setInterval(() => { if (page.win.closed) no(new WalletError("The wallet was closed before it signed, so nothing was sent.")); }, 400); });
      const late = new Promise((_, no) => { slow = setTimeout(() => no(new WalletError("The wallet's page didn't load. Check your connection and try again. Nothing was sent.")), 30_000); });
      await Promise.race([page.loaded, gone, late]);
      clearTimeout(slow);
      const answer = new Promise((ok) => { page.answer = (r) => { if (r?.__reqid === id) ok(r); }; });
      page.win.postMessage({ __reqid: id, __albedo_intent_version: 3, ...request }, WEB);
      const r = await Promise.race([answer, gone]);
      if (r.error) {
        if (r.error.code === -4) throw declined();
        throw new WalletError(`Albedo couldn't do that: ${String(r.error.message || r.error).slice(0, 120)} Nothing was sent.`);
      }
      return r;
    } finally {
      clearInterval(watch); clearTimeout(slow);
      this.disarm();
    }
  }
  async connect() {
    const r = await this.ask({ intent: "public_key", token: crypto.randomUUID() });
    if (!isAddress(r.pubkey)) throw new WalletError("Albedo didn't share an account. Please try again.");
    return (this.address = r.pubkey);
  }
  async sign(xdr) {
    const r = await this.ask({ intent: "tx", xdr, pubkey: this.address, network: "testnet" });
    return r.signed_envelope_xdr;
  }
}
export const short = (a) => `${a.slice(0, 4)}…${a.slice(-4)}`;
