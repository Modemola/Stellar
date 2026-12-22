// The story signed by the real Albedo web wallet (https://albedo.link), not a
// stand-in: makes a throwaway account in its own page, connects it, then sets
// up the vault, pays the pharmacy, sends the scam payment, blocks it.
//   npm run build && npm run preview   (in another terminal)
//   node e2e/wallet-real.cjs [url] [screenshot folder]
// It clicks through another project's page, so a redesign there can break it;
// e2e/wallet.cjs covers the same path (and more) without that.
const { chromium, devices } = require("playwright");
const url = process.argv[2] || "http://localhost:5201/", shots = process.argv[3];

(async () => {
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } : undefined;
  const browser = await chromium.launch({ proxy });
  const ctx = await browser.newContext(devices["Pixel 7"]);
  const t0 = Date.now(), errors = [];
  const mark = (s) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s  ${s}`);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  const password = "Throwaway-" + Math.random().toString(36).slice(2) + "A1!";

  /** Tap `sel` in Pause, then do what a person does in the wallet's tab. */
  async function inWallet(sel, act) {
    const [tab] = await Promise.all([ctx.waitForEvent("page", { timeout: 60000 }), page.click(sel)]);
    await act(tab);
    if (!tab.isClosed()) await tab.waitForEvent("close", { timeout: 60000 });
  }
  let n = 0;
  async function approve(tab) {
    const go = tab.locator("button:not(.disabled):not([disabled])", { hasText: /^\s*Confirm using/ });
    await go.waitFor({ timeout: 60000 });
    if (shots) await tab.screenshot({ path: `${shots}/wallet-${++n}.png` });
    await go.click();
    const pw = tab.locator("input[type=password]");
    if (await pw.waitFor({ timeout: 5000 }).then(() => true, () => false)) {
      await pw.fill(password);
      await tab.locator("button", { hasText: /^\s*Confirm\s*$/ }).click();
    }
  }

  await page.goto(url);
  await page.click("#use-wallet");
  await inWallet("#w-web", async (tab) => {
    await tab.click("text=Create new Albedo account");
    await tab.click("text=Proceed");
    for (const i of await tab.locator("input[type=password]").all()) await i.fill(password);
    await tab.click("button:has-text('Create account')");
    await tab.click("text=I saved recovery phrase");
    await approve(tab);
  });
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("pause.session.v1"))?.wallet);
  const { address } = await page.evaluate(() => JSON.parse(localStorage.getItem("pause.session.v1")).wallet);
  mark("connected the real wallet's account " + address);

  for (const label of ["Open the vault", "Invite Tolu"]) {
    await page.waitForFunction((l) => { const b = document.getElementById("pk-go"); return !b.hidden && b.textContent.startsWith(l); }, label, { timeout: 90000 });
    await inWallet("#pk-go", approve);
    mark(label + ": approved in the wallet");
  }
  await page.waitForFunction(() => document.getElementById("setup").hidden, null, { timeout: 90000 });
  mark(`set-up done; vault: "${await page.locator("#vfoot-txt").innerText()}"`);

  await page.waitForFunction(() => /now$/.test(document.getElementById("btn-send").textContent), null, { timeout: 30000 });
  await inWallet("#btn-send", approve);
  await page.waitForSelector("#ofeed .st-instant", { timeout: 90000, state: "attached" });
  mark("pharmacy paid: " + await page.locator("#ofeed a.tx").first().getAttribute("href"));

  await page.click("#call-answer", { timeout: 30000 });
  await page.waitForFunction(() => getComputedStyle(document.getElementById("call-end")).visibility === "visible", null, { timeout: 20000 });
  await page.click("#call-end");
  await page.waitForFunction(() => /waits/.test(document.getElementById("btn-send").textContent), null, { timeout: 20000 });
  await inWallet("#btn-send", approve);
  await page.waitForSelector(".hold:not(.done) a.tx", { timeout: 90000 });
  mark("$900 to the scam account paused: " + await page.locator(".hold:not(.done) a.tx").first().getAttribute("href"));
  await page.click("#tab-g");
  await page.click("#g-block", { timeout: 30000 });
  await page.waitForFunction(() => document.querySelector("#galert.done"), null, { timeout: 60000 });
  mark("Tolu blocked it: " + (await page.locator("#galert").innerText()).replace(/\s+/g, " ").slice(0, 70));
  console.log(errors.length ? "ERRORS: " + errors.join(" | ") : "no page errors");
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error("FAIL", e.message.slice(0, 700)); process.exit(1); });
