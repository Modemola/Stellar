// End-to-end: Ada signs with the visitor's own Stellar wallet, on real testnet.
//   npm run build && npm run preview   (in another terminal)
//   node e2e/wallet.cjs [extension|web] [url] [width] [height]
//
// Real wallets need a person to press Approve, so this uses a stand-in that
// speaks each wallet's real protocol (the messages Freighter's extension and
// Albedo's page exchange with a site), holds a throwaway testnet key and signs
// the app's real transactions. The key never enters the page, like a real
// wallet's. It checks what the stand-in does and refuses:
//   the wallet says no, is on another network, hands back a changed
//   transaction, or (web) is closed; set-up, an instant payment, the scam
//   pause and block, a reload, an undo; then the same wallet from a "new
//   browser", whose vault still has the old guardian.
const { chromium } = require("playwright");
const path = require("node:path");
const { createRequire } = require("node:module");
const { Keypair, Networks, TransactionBuilder, Operation } = createRequire(path.resolve(__dirname, "../package.json"))("@stellar/stellar-sdk");

const [kind = "extension", url = "http://localhost:5201/", w = "1280", h = "900"] = process.argv.slice(2);
const key = Keypair.random();
let mode = "ok", asked = 0;

/** The wallet: approve, refuse, or misbehave, as `mode` says. */
function sign(xdr) {
  asked++;
  if (mode === "no") return { error: { code: -4, message: "The user rejected this request." } };
  const tx = TransactionBuilder.fromXdr(xdr, Networks.TESTNET);
  if (mode === "tamper") {
    const evil = new TransactionBuilder({ accountId: () => key.publicKey(), sequenceNumber: () => String(BigInt(tx.sequence) - 1n), incrementSequenceNumber() {} }, { fee: "100", networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.bumpSequence({ bumpTo: "0" })).setTimeout(60).build();
    evil.sign(key);
    return { xdr: evil.toXdr() };
  }
  tx.sign(key);
  return { xdr: tx.toXdr() };
}

(async () => {
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } : undefined;
  const browser = await chromium.launch({ proxy });
  const t0 = Date.now();
  const mark = (s) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s  ${s}`);
  const fail = (s) => { throw new Error(s); };
  const errors = [];

  async function newBrowser() {
    const ctx = await browser.newContext({ viewport: { width: +w, height: +h } });
    await ctx.exposeFunction("__sign", sign);
    await ctx.exposeFunction("__key", () => key.publicKey());
    await ctx.exposeFunction("__mode", () => mode);
    if (kind === "extension") {
      // What Freighter's content script answers to its library's messages.
      await ctx.addInitScript(() => addEventListener("message", async (e) => {
        const m = e.data;
        if (e.source !== window || m?.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
        const reply = (r) => postMessage({ source: "FREIGHTER_EXTERNAL_MSG_RESPONSE", messagedId: m.messageId, ...r }, location.origin);
        const now = await window.__mode();
        if (m.type === "REQUEST_CONNECTION_STATUS") return now === "absent" ? undefined : reply({ isConnected: true });
        if (m.type === "REQUEST_ACCESS") return reply({ publicKey: await window.__key() });
        if (m.type === "REQUEST_NETWORK_DETAILS") return reply({ networkDetails: now === "mainnet"
          ? { network: "PUBLIC", networkPassphrase: "Public Global Stellar Network ; September 2015" }
          : { network: "TESTNET", networkPassphrase: "Test SDF Network ; September 2015" } });
        if (m.type === "SUBMIT_TRANSACTION") {
          const r = await window.__sign(m.transactionXdr);
          return reply(r.error ? { apiError: r.error } : { signedTransaction: r.xdr, signerAddress: await window.__key() });
        }
      }));
    } else {
      // Albedo's confirm page: says it is loaded, then answers one request.
      await ctx.route("https://albedo.link/**", (r) => r.fulfill({ contentType: "text/html", body: `<title>Albedo stand-in</title><script>
        addEventListener("message", async (e) => {
          const q = e.data; if (!q || !q.intent) return;
          const now = await __mode();
          if (now === "closed") return close();
          let a = { intent: q.intent };
          if (q.intent === "public_key") a.pubkey = await __key();
          else { const s = await __sign(q.xdr); if (s.error) a.error = s.error; else { a.pubkey = await __key(); a.signed_envelope_xdr = s.xdr; } }
          e.source.postMessage({ albedoIntentResult: { __reqid: q.__reqid, ...a } }, e.origin);
        });
        opener.postMessage({ albedo: { protocol: 3 } }, "*");
      </script>` }));
    }
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error" && !m.location().url.includes("friendbot") && !/You said no|returned something other|another network|was closed|isn't in this browser/.test(m.text())) errors.push(m.text().slice(0, 300)); });
    page.on("dialog", (d) => d.accept());
    return { ctx, page };
  }
  const connect = async (page) => {
    await page.goto(url);
    await page.click("#use-wallet");
    await page.waitForSelector("#wallets", { state: "visible" });
  };
  const text = (page, sel) => page.locator(sel).innerText().then((t) => t.replace(/\s+/g, " "));
  async function setUp(page) {
    const taps = [];
    for (const end = Date.now() + 240000; !(await page.evaluate(() => document.getElementById("setup").hidden));) {
      if (Date.now() > end) fail("set-up didn't finish: " + await text(page, "#setup"));
      const err = await page.evaluate(() => !document.getElementById("setup-err").hidden && document.getElementById("setup-err").textContent);
      if (err) fail("set-up error: " + err);
      const go = page.locator("#pk-go");
      if (await go.isVisible()) { taps.push(await go.textContent()); await go.click(); }
      await page.waitForTimeout(300);
    }
    return taps;
  }
  const toast = (page, re) => page.waitForFunction((s) => new RegExp(s).test(document.getElementById("otoast").textContent), re.source, { timeout: 60000 });

  let { ctx, page } = await newBrowser();
  await connect(page);
  if (kind === "extension") {
    for (const [m, re] of [["absent", /isn't in this browser/], ["mainnet", /Switch it to Test Net/]]) {
      mode = m; await page.click("#w-extension");
      await page.waitForFunction((s) => new RegExp(s).test(document.getElementById("wallets-err").textContent), re.source, { timeout: 15000 });
      mark(`${m}: "${await text(page, "#wallets-err")}"`);
    }
  } else {
    mode = "closed"; await page.click("#w-web");
    await page.waitForFunction(() => /was closed/.test(document.getElementById("wallets-err").textContent), null, { timeout: 15000 });
    mark(`closed: "${await text(page, "#wallets-err")}"`);
  }
  mode = "ok";
  await Promise.all([page.waitForNavigation(), page.click(`#w-${kind}`)]);
  mark(`connected ${key.publicKey()}`);

  // Saying no in set-up is not a dead end.
  mode = "no";
  await page.waitForSelector("#pk-go", { state: "visible", timeout: 60000 });
  await page.click("#pk-go");
  await page.waitForFunction(() => /You said no/.test(document.getElementById("setup-err").textContent), null, { timeout: 30000 });
  mode = "ok"; await page.click("#setup-retry");
  const taps = await setUp(page);
  if (taps.length !== 2) fail("expected 2 approvals in set-up, got: " + taps);
  mark(`set-up done after a "no" and a retry; balance ${await text(page, "#bal")}; vault: "${await text(page, "#vfoot-txt")}"`);

  const pick = async (who, amt, re) => {
    await page.click("#pay-" + who); await page.click("#amt-" + amt);
    await page.waitForFunction((s) => new RegExp(s).test(document.getElementById("btn-send").textContent), re.source, { timeout: 20000 });
  };
  for (const [m, re] of [["no", /You said no/], ["tamper", /returned something other/]]) {
    mode = m; await pick("pharm", 30, /now$/); await page.click("#btn-send"); await toast(page, re);
    const bal = await text(page, "#bal");
    if (!/2,000/.test(bal)) await page.waitForFunction(() => /2,000/.test(document.getElementById("bal").textContent), null, { timeout: 15000 });
    mark(`${m}: "${await text(page, "#otoast")}" balance back to $2,000.00`);
  }
  mode = "ok"; await pick("pharm", 30, /now$/); await page.click("#btn-send");
  await page.waitForSelector("#ofeed .st-instant", { timeout: 90000 });
  mark("pharmacy paid at once: " + await page.locator("#ofeed a.tx").first().getAttribute("href"));

  await page.waitForSelector("#call-answer", { state: "visible", timeout: 20000 });
  await page.click("#call-answer");
  await page.waitForFunction(() => getComputedStyle(document.getElementById("call-end")).visibility === "visible", null, { timeout: 20000 });
  await page.click("#call-end");
  await page.waitForFunction(() => /waits/.test(document.getElementById("btn-send").textContent), null, { timeout: 20000 });
  // A rejected transaction (another family took the pause number) asks again:
  // by itself with the extension, after another tap with the web wallet.
  const sendHeld = async (amount) => {
    for (let i = 0; i < 3; i++) {
      await page.evaluate(() => { document.getElementById("otoast").textContent = ""; }); // don't read the last try's message
      await page.click("#btn-send");
      const got = await Promise.race([
        page.waitForSelector(".hold:not(.done) a.tx", { timeout: 90000 }).then(() => "held"),
        toast(page, /Please try again/).then(() => "busy", () => new Promise(() => {})), // no news isn't busy
      ]);
      if (got === "held") return;
      mark("testnet was busy; sending again"); await pick("scam", amount, /waits/);
    }
    fail("couldn't get the payment onto the ledger");
  };
  await sendHeld(900);
  mark("$900 to the scam account paused");
  if (+w <= 760) await page.click("#tab-g");
  await page.click("#g-block", { timeout: 30000 });
  await page.waitForFunction(() => document.querySelector("#galert.done"), null, { timeout: 60000 });
  mark("Tolu blocked it: " + (await text(page, "#galert")).slice(0, 90));

  await page.reload();
  // Pick a payment at once, before the account has loaded: it must still be checked.
  await page.waitForFunction(() => document.getElementById("setup").hidden, null, { timeout: 60000 });
  await pick("scam", 120, /waits/); await sendHeld(120);
  await page.click("#btn-undo");
  await page.waitForFunction(() => /Undone/.test(document.getElementById("oslot").textContent), null, { timeout: 90000 });
  mark(`reloaded, paused $120 and undid it; balance ${await text(page, "#bal")}`);

  // Start over in this browser: Tolu is remembered, so nothing to sign.
  let before = asked;
  await Promise.all([page.waitForNavigation(), page.click("#reset")]);
  await connect(page);
  await Promise.all([page.waitForNavigation(), page.click(`#w-${kind}`)]);
  let again = await setUp(page);
  if (again.length || asked !== before) fail(`a returning wallet was asked to sign ${asked - before} time(s)`);
  mark("same browser, same wallet again: nothing to sign");
  await ctx.close();

  // Another browser: Tolu's key isn't there, so a new Tolu takes over.
  ({ ctx, page } = await newBrowser());
  await connect(page);
  await Promise.all([page.waitForNavigation(), page.click(`#w-${kind}`)]);
  const seen = page.waitForFunction(() => /already has a guardian/.test(document.getElementById("setup-why").textContent), null, { timeout: 90000 });
  again = await setUp(page); await seen;
  if (again.length !== 1) fail("expected only the new invitation to be signed, got: " + again);
  mark(`another browser: new guardian after the wait; ${await text(page, "#gname")}; balance ${await text(page, "#bal")}`);

  console.log(`${asked} transactions were put to the wallet`);
  console.log(errors.length ? "ERRORS: " + errors.join(" | ") : "no page errors");
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });
