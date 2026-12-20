// End-to-end: a first-time visitor plays the whole story on real testnet.
//   npm run build && npm run preview   (in another terminal)
//   node e2e/story.cjs [url] [width] [height]
const { chromium } = require("playwright");
const url = process.argv[2] || "http://localhost:5201/";
const W = +(process.argv[3] || 1280), H = +(process.argv[4] || 900);
const shots = process.env.SHOTS || "";

(async () => {
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } : undefined;
  const browser = await chromium.launch({ proxy });
  const page = await (await browser.newContext({ viewport: { width: W, height: H } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const warnings = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 600)); else if (m.type() === "warning") warnings.push(m.text().slice(0, 300)); });
  // Show what the user was told when something fails.
  const toasts = [];
  await page.exposeFunction("__toast", (t) => toasts.push(t));
  await page.addInitScript(() => {
    new MutationObserver((ms) => ms.forEach((m) => m.target.classList?.contains("toast") && window.__toast(m.target.textContent)))
      .observe(document, { subtree: true, characterData: true, childList: true });
  });
  process.on("exit", () => { if (toasts.length) console.log("toasts:", [...new Set(toasts)].join(" | ")); if (errors.length) console.log("errors:", errors.join("\n")); if (warnings.length) console.log("warnings:", warnings.join(" | ")); });
  const t0 = Date.now();
  const mark = (s) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s  ${s}`);
  const narrow = W < 760;
  const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${W}-${n}.png` }); };
  const click = async (sel) => { await page.locator(sel).click(); };
  const tab = async (t) => { if (narrow) await click(t === "g" ? "#tab-g" : "#tab-o"); };

  await page.goto(url);
  mark("page loaded");
  await shot("0setup");
  await page.waitForFunction(() => document.getElementById("setup").hidden, null, { timeout: 120000 });
  mark("set-up done: " + (await page.locator("#bal").textContent()));
  await shot("1ready");

  await click("#pay-pharm"); await click("#amt-30");
  await page.waitForFunction(() => /now$/.test(document.getElementById("btn-send").textContent), null, { timeout: 20000 });
  mark("verdict for pharmacy: " + (await page.locator("#btn-send").textContent()));
  await click("#btn-send");
  await page.waitForSelector("#ofeed .st-instant", { timeout: 60000 });
  mark("pharmacy paid (instant)");

  await page.waitForSelector("#call-answer", { state: "visible", timeout: 20000 });
  mark("phone rings"); await shot("2ring");
  await click("#call-answer");
  await page.waitForSelector("#call-end", { state: "visible", timeout: 20000 });
  await page.waitForFunction(() => getComputedStyle(document.getElementById("call-end")).visibility === "visible", null, { timeout: 20000 });
  await click("#call-end");
  mark("hung up; scam payee prefilled");
  await page.waitForFunction(() => /waits/.test(document.getElementById("btn-send").textContent), null, { timeout: 20000 });
  mark("verdict for scam: " + (await page.locator("#btn-send").textContent()));
  await shot("3warn");
  await click("#btn-send");
  await page.waitForSelector(".hold:not(.done)", { timeout: 30000 });
  mark("hold shown");
  await page.waitForSelector(".hold:not(.done) a.tx", { timeout: 60000 });
  mark("hold confirmed on ledger"); await shot("4paused");

  await tab("g");
  await page.waitForSelector("#g-block", { timeout: 30000 });
  mark("Tolu sees the alert (read from chain)");
  await click("#g-block");
  await page.waitForFunction(() => document.querySelector("#galert.done"), null, { timeout: 60000 });
  const done = (await page.locator("#galert").textContent()).replace(/\s+/g, " ").trim();
  mark("blocked: " + done.slice(0, 160));
  await page.waitForTimeout(1500); await shot("5blocked");
  await tab("o");
  mark("Ada balance after: " + (await page.locator("#bal").textContent()));
  const radar = (await page.locator("#rrows").textContent()).replace(/\s+/g, " ").trim();
  mark("radar: " + radar.slice(0, 160));
  console.log(errors.length ? "PAGE ERRORS:\n" + errors.join("\n") : "no page errors");
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})().catch(async (e) => {
  console.error("FAILED:", e.message.split("\n")[0]);
  process.exit(1);
});
