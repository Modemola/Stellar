// Forces the "fee too big for an ordinary transaction" path (src/fees.js) on
// every page a test opens, by lowering its threshold to 0 in the built code.
// Use it with any other test, on real testnet:
//   node -r ./e2e/bigfee.cjs e2e/story.cjs [url]
const playwright = require("playwright");
const launch = playwright.chromium.launch.bind(playwright.chromium);
playwright.chromium.launch = async (o) => {
  const browser = await launch(o), newContext = browser.newContext.bind(browser);
  let changed = 0;
  browser.newContext = async (c) => {
    const ctx = await newContext(c);
    await ctx.route(/\/assets\/[^/]*\.js$/, async (r) => {
      const res = await r.fetch(), js = await res.text(), low = js.replace(/\b1500000000n\b/, "0n");
      if (low !== js && !changed++) console.log("(every fee is paid by fee-bump)");
      await r.fulfill({ response: res, body: low });
    });
    return ctx;
  };
  process.on("exit", () => { if (!changed) { console.log("FAIL: the threshold wasn't found in the build"); process.exitCode = 1; } });
  return browser;
};
