// The other paths a real first-time user can take, on real testnet.
//   npm run build && npm run preview   (in another terminal)
//   node e2e/paths.cjs [url] [only]      only = undo | approve | reload | offline | release | sizes
// "release" waits for a paused payment to go through on its own (~11 min).
const { chromium } = require("playwright");
const url = process.argv[2] || "http://localhost:5201/";
const only = process.argv[3];
const shots = process.env.SHOTS || "";

const pages = {};
async function open(browser, size = [1280, 900], name = current) {
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] } });
  const page = await ctx.newPage();
  pages[name] = page;
  page.toasts = [];
  await page.exposeFunction("__toast", (t) => page.toasts.push(t));
  await page.addInitScript(() => new MutationObserver((ms) => ms.forEach((m) => m.target.classList?.contains("toast") && window.__toast(m.target.textContent))).observe(document, { subtree: true, characterData: true, childList: true }));
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") page.errors.push(m.text().slice(0, 300)); });
  return { ctx, page };
}
let current = "";
const bal = async (page) => Number((await page.locator("#bal").textContent()).replace(/[$,]/g, ""));
async function settledBal(page, want, timeout = 30000) {
  await page.waitForFunction((w) => Number(document.getElementById("bal").textContent.replace(/[$,]/g, "")) === w, want, { timeout });
}

/** Set-up, pharmacy, call, and a confirmed $900 pause. */
async function toPause(page) {
  await page.goto(url);
  await page.waitForFunction(() => document.getElementById("setup").hidden, null, { timeout: 120000 });
  await page.click("#pay-pharm"); await page.click("#amt-30");
  await page.waitForFunction(() => /now$/.test(document.getElementById("btn-send").textContent), null, { timeout: 20000 });
  await page.click("#btn-send");
  await page.waitForSelector("#ofeed .st-instant", { timeout: 60000 });
  await page.waitForSelector("#call-answer", { state: "visible", timeout: 20000 });
  await page.click("#call-answer");
  await page.waitForFunction(() => getComputedStyle(document.getElementById("call-end")).visibility === "visible", null, { timeout: 20000 });
  await page.click("#call-end");
  await page.waitForFunction(() => /waits/.test(document.getElementById("btn-send").textContent), null, { timeout: 20000 });
  await page.click("#btn-send");
  await page.waitForSelector(".hold:not(.done) a.tx", { timeout: 60000 });
  await settledBal(page, 1070);
}

const scenarios = {
  async undo(browser) {
    const { page } = await open(browser);
    await toPause(page);
    await page.click("#btn-undo");
    await page.waitForSelector(".hold.done", { timeout: 60000 });
    const msg = await page.locator(".hold.done .msg").textContent();
    await settledBal(page, 1970, 60000);
    await page.waitForFunction(() => /undid it herself/.test(document.getElementById("galert").textContent), null, { timeout: 20000 });
    return { page, note: `receipt "${msg}", balance back to $1,970, Tolu told` };
  },
  async approve(browser) {
    const { page } = await open(browser);
    await toPause(page);
    await page.waitForSelector("#g-approve", { timeout: 30000 });
    await page.click("#g-approve");
    await page.waitForFunction(() => /let it through/.test(document.getElementById("galert").textContent), null, { timeout: 60000 });
    await page.waitForTimeout(5000); // let a chain refresh run: the money must stay gone
    const b = await bal(page);
    if (b !== 1070) throw new Error(`balance ${b}, expected 1070`);
    return { page, note: "Tolu let it through; balance stays $1,070 after a chain refresh" };
  },
  async reload(browser) {
    const { page } = await open(browser);
    await toPause(page);
    await page.reload();
    await page.waitForSelector(".hold:not(.done)", { timeout: 30000 });
    await page.waitForSelector("#g-block", { timeout: 30000 });
    if (!(await page.locator("#setup").isHidden())) throw new Error("set-up sheet came back after reload");
    await settledBal(page, 1070);
    await page.click("#g-block");
    await page.waitForFunction(() => document.querySelector("#galert.done"), null, { timeout: 60000 });
    await settledBal(page, 1970, 30000);
    return { page, note: "pause and Tolu's alert came back from the chain after reload; block still works" };
  },
  async offline(browser) {
    const { ctx, page } = await open(browser);
    await page.goto(url);
    await ctx.setOffline(true);
    await page.waitForSelector("#setup-retry", { state: "visible", timeout: 60000 });
    const err = await page.locator("#setup-err").textContent();
    await ctx.setOffline(false);
    await page.click("#setup-retry");
    await page.waitForFunction(() => document.getElementById("setup").hidden, null, { timeout: 120000 });
    page.errors = page.errors.filter((e) => !/Failed to fetch|ERR_INTERNET_DISCONNECTED|NetworkError/i.test(e));
    return { page, note: `offline message: "${err}"; "Try again" finished set-up` };
  },
  async release(browser) {
    const { page } = await open(browser);
    await toPause(page);
    const t0 = Date.now();
    await page.waitForFunction(() => /nobody stopped it/.test(document.querySelector(".hold.done .msg")?.textContent || ""), null, { timeout: 15 * 60000 });
    return { page, note: `went through on its own after ${Math.round((Date.now() - t0) / 1000)} s; balance stays $${await bal(page)}` };
  },
  async sizes(browser) {
    const out = [];
    for (const [w, h] of [[320, 568], [375, 667], [768, 1024], [1440, 900]]) {
      const { page } = await open(browser, [w, h]);
      await page.goto(url);
      await page.waitForFunction(() => document.getElementById("setup").hidden, null, { timeout: 120000 });
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      const small = await page.evaluate(() => [...document.querySelectorAll("button:not([hidden])")].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 44).map((b) => b.id || b.textContent.trim()).slice(0, 5));
      if (shots) await page.screenshot({ path: `${shots}/size-${w}.png`, fullPage: true });
      out.push(`${w}x${h}: horizontal overflow ${over}px, buttons under 44px: ${small.length ? small.join(", ") : "none"}`);
      if (over > 0) throw new Error(`${w}px wide page scrolls sideways by ${over}px`);
      await page.context().close();
    }
    return { page: null, note: out.join(" | ") };
  },
};

(async () => {
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } : undefined;
  const browser = await chromium.launch({ proxy });
  const names = only ? only.split(",") : ["undo", "approve", "reload", "offline", "sizes"];
  let failed = 0;
  // Two at a time: more makes the shared public testnet RPC the bottleneck.
  const run = async (n) => {
    const t0 = Date.now();
    try {
      const { page, note } = await scenarios[n](browser, (current = n));
      const errs = page ? page.errors : [];
      console.log(`${errs.length ? "FAIL" : "PASS"}  ${n.padEnd(8)} ${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s  ${note}${errs.length ? "\n      page errors: " + errs.join(" | ") : ""}`);
      if (errs.length) failed++;
    } catch (e) {
      failed++;
      console.log(`FAIL  ${n.padEnd(8)} ${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s  ${e.message.split("\n")[0]}`);
      const p = pages[n];
      if (p) {
        const seen = await p.evaluate(() => ["setup-err", "galert", "holds", "bal"].map((id) => id + ": " + (document.getElementById(id)?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 200))).catch(() => []);
        console.log("      screen: " + seen.join(" || "));
        console.log("      toasts: " + [...new Set(p.toasts)].join(" | "));
        console.log("      errors: " + p.errors.join(" | ").slice(0, 800));
      }
    }
  };
  for (let i = 0; i < names.length; i += 2) await Promise.all(names.slice(i, i + 2).map(run));
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
