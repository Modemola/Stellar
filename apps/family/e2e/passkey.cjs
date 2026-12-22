// End-to-end: Ada signs with a passkey, on real testnet, in a real Chromium
// with a virtual authenticator (no human needed to approve each prompt).
//   npm run build && npm run preview   (in another terminal)
//   node e2e/passkey.cjs [url]
// Covers: choosing a passkey, set-up (each passkey step waits for a tap),
// an instant payment, the scam pause and Tolu's block, then a reload (the
// wallet must reconnect) and an undo, all signed by the passkey.
const { chromium } = require("playwright");
const url = process.argv[2] || "http://localhost:5201/";

(async () => {
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } : undefined;
  const browser = await chromium.launch({ proxy });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  const signs = async () => (await cdp.send("WebAuthn.getCredentials", { authenticatorId })).credentials.map((c) => c.signCount);
  const errors = [], toasts = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !m.location().url.includes("friendbot")) errors.push(m.text().slice(0, 400)); });
  page.on("dialog", (d) => d.accept());
  await page.exposeFunction("__toast", (t) => toasts.push(t));
  await page.addInitScript(() => {
    new MutationObserver((ms) => ms.forEach((m) => m.target.classList?.contains("toast") && window.__toast(m.target.textContent)))
      .observe(document, { subtree: true, characterData: true, childList: true });
  });
  process.on("exit", () => { if (toasts.length) console.log("toasts:", [...new Set(toasts)].join(" | ")); });
  const t0 = Date.now();
  const mark = (s) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s  ${s}`);
  const fail = (s) => { throw new Error(s); };

  await page.goto(url);
  await page.waitForSelector("#use-passkey", { state: "visible", timeout: 20000 });
  mark("offered: " + (await page.locator("#use-passkey").textContent()));
  await Promise.all([page.waitForNavigation(), page.click("#use-passkey")]);

  // Set-up: tap each "confirm with your passkey" button as it appears.
  const taps = [];
  const deadline = Date.now() + 240000;
  while (!(await page.evaluate(() => document.getElementById("setup").hidden))) {
    if (Date.now() > deadline) fail("set-up didn't finish: " + (await page.locator("#setup").innerText()).replace(/\s+/g, " "));
    const err = await page.evaluate(() => !document.getElementById("setup-err").hidden && document.getElementById("setup-err").textContent);
    if (err) fail("set-up error: " + err);
    const go = page.locator("#pk-go");
    if (await go.isVisible()) { taps.push(await go.textContent()); await go.click(); mark("tapped: " + taps.at(-1)); }
    await page.waitForTimeout(300);
  }
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("pause.session.v1")).passkey);
  if (!/^C[A-Z2-7]{55}$/.test(saved?.contractId || "")) fail("no passkey wallet saved");
  mark(`set-up done with the passkey wallet ${saved.contractId.slice(0, 8)}…; balance ${await page.locator("#bal").textContent()}; vault says "${await page.locator("#vfoot-txt").textContent()}"`);
  if (taps.length !== 3) fail(`expected 3 passkey taps in set-up, got ${taps.length}`);

  await page.click("#pay-pharm"); await page.click("#amt-30");
  await page.waitForFunction(() => /now$/.test(document.getElementById("btn-send").textContent), null, { timeout: 20000 });
  await page.click("#btn-send");
  await page.waitForSelector("#ofeed .st-instant", { timeout: 90000 });
  mark("pharmacy paid at once (passkey)");

  await page.waitForSelector("#call-answer", { state: "visible", timeout: 20000 });
  await page.click("#call-answer");
  await page.waitForFunction(() => getComputedStyle(document.getElementById("call-end")).visibility === "visible", null, { timeout: 20000 });
  await page.click("#call-end");
  await page.waitForFunction(() => /waits/.test(document.getElementById("btn-send").textContent), null, { timeout: 20000 });
  await page.click("#btn-send");
  await page.waitForSelector(".hold:not(.done) a.tx", { timeout: 90000 });
  mark("$900 to the scam account paused (passkey)");
  await page.waitForSelector("#g-block", { timeout: 30000 });
  await page.click("#g-block");
  await page.waitForFunction(() => document.querySelector("#galert.done"), null, { timeout: 60000 });
  mark("Tolu blocked it: " + (await page.locator("#galert").innerText()).replace(/\s+/g, " ").slice(0, 90));

  // Reload: the passkey wallet must reconnect from this browser's storage.
  await page.reload();
  await page.waitForFunction(() => document.getElementById("setup").hidden && /^\$[1-9]/.test(document.getElementById("bal").textContent.trim()), null, { timeout: 60000 });
  mark("reloaded; balance " + (await page.locator("#bal").textContent()));
  await page.click("#pay-scam"); await page.click("#amt-120");
  await page.waitForFunction(() => /waits/.test(document.getElementById("btn-send").textContent), null, { timeout: 20000 })
    .catch(async () => fail("send button says: " + (await page.locator("#btn-send").textContent())));
  await page.click("#btn-send");
  await page.waitForSelector(".hold:not(.done) a.tx", { timeout: 90000 });
  mark("$120 paused after the reload (passkey)");
  await page.click("#btn-undo");
  await page.waitForFunction(() => /Undone/.test(document.getElementById("oslot").textContent), null, { timeout: 90000 });
  mark("undone (passkey): balance " + (await page.locator("#bal").textContent()));

  const count = await signs();
  mark(`authenticator: ${count.length} passkey, sign count ${count.join(",")}`);
  if (count[0] < 6) fail("expected at least 6 passkey signatures (create, open, invite, pay, pay, pay, undo)");
  console.log(errors.length ? "PAGE ERRORS:\n" + errors.join("\n") : "no page errors");
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
