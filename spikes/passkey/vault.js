// Passkey wallet x Pause vault, end to end on testnet.
// Every owner action (open, deposit, invite guardian, pay, withdraw) is
// signed by a passkey smart-account wallet. The guardian is a plain key.
import { SmartAccountKit, MemoryStorage } from "smart-account-kit";
import { Keypair, contract, Networks } from "@stellar/stellar-sdk";
import dep from "../../deployments/testnet.json";

const RPC = "https://soroban-testnet.stellar.org";
const PASS = Networks.TESTNET;
const { vault, faucet, firewall } = dep.contracts;
const $ = (n) => BigInt(Math.round(n * 1e7));
const out = (window.__result = { stage: "start", steps: [] });
const log = (...a) => {
  document.getElementById("log").textContent += a.join(" ") + "\n";
  console.log(...a);
};

async function funded() {
  const kp = Keypair.random();
  const r = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`);
  if (!r.ok) throw new Error(`friendbot ${r.status}`);
  return kp;
}

const clientFor = (id, kp) =>
  contract.Client.from({
    contractId: id,
    networkPassphrase: PASS,
    rpcUrl: RPC,
    publicKey: kp.publicKey(),
    ...contract.basicNodeSigner(kp, PASS),
  });

const unwrap = (v) => (v && typeof v.isOk === "function" ? v.unwrap() : v);

(async () => {
  try {
    const [fee, guardian, scammer] = await Promise.all([funded(), funded(), funded()]);
    const kit = new SmartAccountKit({
      rpcUrl: RPC,
      networkPassphrase: PASS,
      accountWasmHash: "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1",
      webauthnVerifierAddress: "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
      deployerSecret: fee.secret(),
      storage: new MemoryStorage(),
      indexerUrl: false,
      horizonUrl: false,
      rpName: "Pause",
    });

    let t = performance.now();
    const w = await kit.createWallet("Pause", "mum", { autoSubmit: true, forceMethod: "rpc" });
    const me = w.contractId;
    out.wallet = me;
    log("passkey wallet", me, Math.round(performance.now() - t), "ms");

    // Built with the fee key as source; the kit signs the wallet's auth with the passkey.
    const asFee = await clientFor(vault, fee);
    async function passkey(label, method, args) {
      const t0 = performance.now();
      const tx = await asFee[method](args);
      const r = await kit.signAndSubmit(tx, { forceMethod: "rpc" });
      if (!r.success) throw new Error(`${label}: ${JSON.stringify(r).slice(0, 300)}`);
      const ms = Math.round(performance.now() - t0);
      out.steps.push({ label, tx: r.hash, ms, signer: "passkey" });
      log("OK", label, r.hash, ms, "ms");
    }
    async function plain(label, c, method, args) {
      const t0 = performance.now();
      const sent = await (await c[method](args)).signAndSend();
      const hash = sent.sendTransactionResponse?.hash;
      const ms = Math.round(performance.now() - t0);
      out.steps.push({ label, tx: hash, ms, signer: "key" });
      log("OK", label, hash, ms, "ms");
      return unwrap(sent.result);
    }
    const read = async (c, m, a) => unwrap((await c[m](a)).result);

    // A smart account is a contract address: it can hold the token without a trustline.
    await plain("faucet: $2,000 to the passkey wallet", await clientFor(faucet, fee), "claim", { to: me });
    await passkey("open vault", "open", { owner: me });
    await passkey("deposit $1,240", "deposit", { from: me, owner: me, amount: $(1240) });
    await passkey("invite guardian", "propose", {
      owner: me,
      change: { tag: "Guardian", values: [guardian.publicKey()] },
    });
    const asGuardian = await clientFor(vault, guardian);
    await plain("guardian accepts", asGuardian, "accept_guardian", { guardian: guardian.publicKey(), owner: me });

    await passkey("pay $900 to a stranger", "pay", { owner: me, to: scammer.publicKey(), amount: $(900) });
    const holds = await read(asFee, "holds_of", { owner: me });
    if (holds.length !== 1) throw new Error("expected the payment to be held");
    log("   held: level", holds[0].level, "hold", String(holds[0].id));
    await plain("guardian blocks it", asGuardian, "block", { guardian: guardian.publicKey(), hold_id: holds[0].id });

    await passkey("withdraw $100 (small: instant)", "withdraw", { owner: me, amount: $(100) });

    const acct = await read(asFee, "account", { owner: me });
    out.balance = Number(acct.balance) / 1e7;
    out.held = Number(acct.held) / 1e7;
    out.guardian = acct.guardian;
    const fw = await clientFor(firewall, fee);
    out.scammerFlags = await read(fw, "flags", { recipient: scammer.publicKey() });
    log("vault balance", out.balance, "held", out.held, "scammer flags", out.scammerFlags);
    if (out.balance !== 1140 || out.held !== 0) throw new Error("unexpected balance");
    out.stage = "done";
  } catch (e) {
    log("ERROR", e?.message || e);
    out.error = String(e?.message || e);
    out.stage += "-error";
  }
})();
