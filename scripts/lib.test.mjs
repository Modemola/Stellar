// What `invoke` does with the ledger's answer. No network: `npm test`.
import { deepEqual, equal, rejects } from "node:assert/strict";
import { test } from "node:test";
import { invoke } from "./lib.mjs";

/** A contract client whose transactions end as `outcomes` say, one by one. */
function wallet(outcomes) {
  const asked = [];
  return {
    asked,
    report: async (args) => {
      asked.push(args);
      const status = outcomes.shift();
      return {
        signAndSend: async () => ({
          sendTransactionResponse: { hash: `tx${asked.length}` },
          getTransactionResponse: { status },
          // The SDK reads a value the ledger never gave (this crashed `npm run pocket`).
          get result() { if (status === "FAILED") throw new TypeError("Cannot read properties of undefined"); return 7; },
        }),
      };
    },
  };
}

test("another family's block lands first: asks again and sends a new transaction", async () => {
  const w = wallet(["FAILED", "SUCCESS"]);
  deepEqual(await invoke(w, "report", { hold: 1 }), { result: 7, hash: "tx2" });
  deepEqual(w.asked, [{ hold: 1 }, { hold: 1 }]);
});

test("refused three times: says which transaction failed", async () => {
  const w = wallet(["FAILED", "FAILED", "FAILED", "SUCCESS"]);
  await rejects(invoke(w, "report", {}), /tx3 failed/);
  equal(w.asked.length, 3);
});

test("anything else is never sent twice: it may have gone through", async () => {
  let sent = 0;
  const w = { pay: async () => ({ signAndSend: async () => { sent++; throw new Error("timed out"); } }) };
  await rejects(invoke(w, "pay", {}), /timed out/);
  equal(sent, 1);
});
