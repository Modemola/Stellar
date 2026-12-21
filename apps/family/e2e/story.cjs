// End-to-end: a first-time visitor plays the whole story on real testnet.
//   npm run build && npm run preview   (in another terminal)
//   node e2e/story.cjs [url] [width] [height]
//   PERF=1 ...  also throttles the CPU 4x (phone speed) and reports frame
//               cost, long tasks, layout shift and tap-to-paint latency.
const { chromium, devices } = require("playwright");
const url = process.argv[2] || "http://localhost:5201/";
// DEVICE="Pixel 7" uses that phone's screen, pixel density, touch and mobile
// browser mode (on Chromium; only Chromium is installed here).
const dev = process.env.DEVICE ? (({ defaultBrowserType, ...d }) => d)(devices[process.env.DEVICE]) : null;
const W = dev ? dev.viewport.width : +(process.argv[3] || 1280), H = dev ? dev.viewport.height : +(process.argv[4] || 900);
const shots = process.env.SHOTS || "";

(async () => {
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } : undefined;
  const browser = await chromium.launch({ proxy });
  const page = await (await browser.newContext({ ...(dev || { viewport: { width: W, height: H }, deviceScaleFactor: Number(process.env.DSF) || 1 }), colorScheme: process.env.SCHEME || "light" })).newPage();
  const errors = [];
  const perf = !!process.env.PERF;
  if (perf) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await page.addInitScript(() => {
      const P = (window.__perf = { frames: [], longtasks: [], cls: 0, taps: [], slow: [], ev: [] });
      let last = 0;
      const loop = (t) => { if (last) { P.frames.push(t - last); if (t - last > 33.4) P.slow.push([Math.round(t), Math.round(t - last)]); } last = t; requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
      P.lt = []; P.shifts = [];
      new PerformanceObserver((l) => l.getEntries().forEach((e) => { P.longtasks.push(Math.round(e.duration)); P.lt.push([Math.round(e.startTime), Math.round(e.duration)]); })).observe({ type: "longtask", buffered: true });
      new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (!e.hadRecentInput) { P.cls += e.value; P.shifts.push([Math.round(e.startTime), +e.value.toFixed(3), (e.sources || []).map((x) => { const n = x.node; return n ? (n.id || n.className || n.nodeName) : "?"; }).join(",")]); } })).observe({ type: "layout-shift", buffered: true });
      P.oslot = [];
      addEventListener("DOMContentLoaded", () => {
        const el = document.getElementById("oslot");
        if (el) new ResizeObserver(() => P.oslot.push(Math.round(el.getBoundingClientRect().height))).observe(el);
        const g = document.getElementById("galert"); P.galert = [];
        if (g) new ResizeObserver(() => P.galert.push(Math.round(g.getBoundingClientRect().height))).observe(g);
      });
      addEventListener("pointerdown", (e) => P.lt.push([Math.round(e.timeStamp), "tap:" + (e.target.closest("button")?.id || "?")]), true);
      addEventListener("pointerdown", (e) => {
        const id = e.target.closest("button")?.id || "?", t0 = e.timeStamp;
        requestAnimationFrame(() => requestAnimationFrame((t) => P.taps.push([id, Math.round(t - t0)])));
      }, true);
    });
  }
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
  const click = async (sel) => { await page.evaluate((x) => window.__perf?.ev.push([Math.round(performance.now()), x]), sel); if (dev?.hasTouch) await page.locator(sel).tap(); else await page.locator(sel).click(); };
  const tab = async (t) => { if (narrow) await click(t === "g" ? "#tab-g" : "#tab-o"); };

  // CSS="..." adds a style rule (used to switch effects off when hunting jank).
  if (process.env.CSS) await page.addInitScript((css) => addEventListener("DOMContentLoaded", () => { const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st); }), process.env.CSS);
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
  await shot("2talk");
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
  if (perf) {
    const P = await page.evaluate(() => window.__perf);
    const f = P.frames.filter((d) => d < 1000); // ignore background-tab gaps
    const pct = (a, q) => [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) * q)];
    const boot = await page.evaluate(() => { const n = performance.getEntriesByType("navigation")[0]; return Math.round(n.domContentLoadedEventEnd); });
    console.log(`PERF (4x CPU, ${W}x${H}): DOMContentLoaded ${boot} ms`);
    console.log(`  frames ${f.length}, over 33 ms: ${f.filter((d) => d > 33.4).length} (${(100 * f.filter((d) => d > 33.4).length / f.length).toFixed(2)}%), p95 ${pct(f, 0.95).toFixed(1)} ms, worst ${Math.max(...f).toFixed(1)} ms`);
    console.log(`  long tasks: ${P.longtasks.length} (${P.longtasks.sort((a, b) => b - a).slice(0, 6).join(", ")} ms) · CLS ${P.cls.toFixed(3)}`);
    if (P.oslot.length) console.log(`  status area heights: ${[...new Set(P.oslot)].join(", ")} px; Tolu alert heights: ${[...new Set(P.galert)].join(", ")} px`);
    if (process.env.DETAIL) { console.log("  slow frames [t, ms]:", JSON.stringify(P.slow)); console.log("  clicks [t, sel]:", JSON.stringify(P.ev)); console.log("  timeline:", JSON.stringify(P.lt)); console.log("  shifts:", JSON.stringify(P.shifts)); }
    console.log(`  tap-to-paint: ${P.taps.map(([id, ms]) => `${id} ${ms}`).join(" · ")}`);
  }
  console.log(errors.length ? "PAGE ERRORS:\n" + errors.join("\n") : "no page errors");
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})().catch(async (e) => {
  console.error("FAILED:", e.message.split("\n")[0]);
  process.exit(1);
});
