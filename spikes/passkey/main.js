import { SmartAccountKit, MemoryStorage } from "smart-account-kit";
import { Keypair, contract, Networks } from "@stellar/stellar-sdk";
const RPC = "https://soroban-testnet.stellar.org";
const TEST_CONTRACT = "CBTHYEXSAQXK74DG6EH3AOVYOH45MXYJC7Z7KNPUUJNGTRN5PAGAO6EN"; // spike contract from docs/history/spike.md
const NATIVE = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const log = (...a) => { document.getElementById("log").textContent += a.join(" ") + "\n"; console.log(...a); };
window.__result = { stage: "start" };
(async () => {
  try {
    const fee = Keypair.random();
    const fr = await fetch(`https://friendbot.stellar.org/?addr=${fee.publicKey()}`);
    log("friendbot", fr.status); window.__result.stage = "funded";
    const kit = new SmartAccountKit({
      rpcUrl: RPC, networkPassphrase: Networks.TESTNET,
      accountWasmHash: "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1",
      webauthnVerifierAddress: "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
      deployerSecret: fee.secret(), storage: new MemoryStorage(), indexerUrl: false, horizonUrl: false,
      rpName: "Pause",
    });
    const t0 = performance.now();
    const w = await kit.createWallet("Pause", "ada", { autoSubmit: true, forceMethod: "rpc" });
    log("wallet", w.contractId, "deploy", JSON.stringify(w.submitResult ?? w.result ?? {}).slice(0, 300), Math.round(performance.now() - t0), "ms");
    window.__result.stage = "wallet"; window.__result.wallet = w.contractId;
    const client = await contract.Client.from({ contractId: TEST_CONTRACT, networkPassphrase: Networks.TESTNET, rpcUrl: RPC, publicKey: fee.publicKey() });
    const tx = await client.create_circle({ creator: w.contractId, name: "passkey test", token: NATIVE, contribution: 10n, collateral: 0n, max_members: 2, round_secs: 3600n, min_reputation: 0 });
    log("simulated ok; auth entries:", tx.simulationData?.result?.auth?.length);
    const t1 = performance.now();
    const r = await kit.signAndSubmit(tx, { forceMethod: "rpc" });
    log("signAndSubmit", JSON.stringify(r).slice(0, 400), Math.round(performance.now() - t1), "ms");
    window.__result = { ...window.__result, stage: r.success ? "done" : "submit-failed", r };
  } catch (e) { log("ERROR", e?.message || e, e?.stack?.split("\n").slice(0, 4).join(" | ")); window.__result.error = String(e?.message || e); window.__result.stage += "-error"; }
})();
