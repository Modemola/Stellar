// Makes testnet look far more expensive than it is, on every page a test
// opens, so that fees take the paths meant for a rent spike (src/fees.js).
// Only the quoted price is changed, on its way to the browser: the app is the
// real build, it offers the big fee to the real testnet, and testnet charges
// what the call really costs. Use it with any other test:
//   node -r ./e2e/bigfee.cjs e2e/story.cjs [url]
//   FEE=6000 node -r ./e2e/bigfee.cjs e2e/story.cjs [url]
// FEE is the price of each call in test XLM (default 600: too big for an
// ordinary transaction; from about 5,000 the payer has to top itself up).
const playwright = require("playwright");
const FEE = BigInt(Math.round((process.env.FEE || 600) * 1e7));
const launch = playwright.chromium.launch.bind(playwright.chromium);
playwright.chromium.launch = async (o) => {
  const browser = await launch(o), newContext = browser.newContext.bind(browser);
  let priced = 0, bumped = 0, refills = 0;
  browser.newContext = async (c) => {
    const ctx = await newContext(c);
    await ctx.route(/soroban-testnet\.stellar\.org/, async (r) => {
      const ask = r.request().postDataJSON();
      if (ask?.method === "sendTransaction") {
        const { TransactionBuilder, Networks } = await import("@stellar/stellar-sdk");
        const tx = TransactionBuilder.fromXDR(ask.params.transaction, Networks.TESTNET);
        if (tx.innerTransaction) bumped++; else if (tx.operations[0].type === "accountMerge") refills++;
      }
      if (ask?.method !== "simulateTransaction") return r.continue();
      const res = await r.fetch().catch(() => null);
      if (!res) return r.abort().catch(() => {});
      const body = await res.json().catch(() => null);
      // Reads cost nothing and stay that way; calls that change something don't.
      if (body?.result?.minResourceFee && body.result.stateChanges?.length) { body.result.minResourceFee = String(FEE); priced++; }
      await r.fulfill({ response: res, json: body ?? {} }).catch(() => {});
    });
    return ctx;
  };
  process.on("exit", (code) => {
    console.log(`(${priced} calls priced at ${FEE / 10_000_000n} XLM; ${bumped} sent by fee-bump, ${refills} top-ups)`);
    if (!code && !bumped) { console.log("FAIL: nothing was sent by fee-bump"); process.exitCode = 1; }
  });
  return browser;
};
