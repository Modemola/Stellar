// Measures the Pause prototype's scam scenario at each graphics level.
// Usage: node prototype/perf/measure.mjs [url] [levels=1,2,3]
// Runs on a 4x-throttled CPU (a mid-range phone) on a desktop and a phone viewport.
import { createRequire } from "module";
const { chromium } = createRequire(import.meta.url)("playwright"); // set NODE_PATH=$(npm root -g) to use a global install

const url = process.argv[2] || "http://127.0.0.1:8765/index.html";
const levels = (process.argv[3] || "1,2,3").split(",");
const RUNS = +(process.env.RUNS || 3), THROTTLE = 4;
const devices = {
  desktop: { viewport: { width: 1280, height: 800 } },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 },
};

const probe = () => {
  window.__m = { frames: [], long: [], taps: [], cls: 0, rec: false };
  let last = 0;
  const loop = t => { if (window.__m.rec && last) { window.__m.frames.push(t - last); if (t - last > 25) (window.__m.slow ||= []).push([Math.round(t), Math.round(t - last), window.__m.step]); } last = t; requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  new PerformanceObserver(l => { for (const e of l.getEntries()) if (window.__m.rec) window.__m.long.push(e.duration); }).observe({ type: "longtask", buffered: true });
  new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__m.cls += e.value; }).observe({ type: "layout-shift", buffered: true });
  // Tap-to-paint: from the input event's timestamp to the frame after the handler's DOM update has painted.
  addEventListener("pointerdown", e => {
    const t0 = e.timeStamp;
    requestAnimationFrame(() => requestAnimationFrame(t => window.__m.taps.push(t - t0)));
  }, true);
};

const pct = (a, p) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p / 100 * s.length))]; };
const med = a => pct(a, 50);

async function run(browser, dev, level) {
  const ctx = await browser.newContext(devices[dev]);
  const page = await ctx.newPage();
  await page.addInitScript(probe);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });
  await page.goto(`${url}#g${level}`, { waitUntil: "load" });
  await page.waitForTimeout(800);
  await page.evaluate(() => { window.__m.rec = true; });
  const tap = async sel => { await page.evaluate(s => { window.__m.step = s; }, sel); await page.locator(sel).click(); await page.waitForTimeout(350); };
  await tap("#call-answer"); await page.waitForTimeout(5400); await tap("#call-end");
  await tap("#pay-scam"); await tap("#amt-900"); await tap("#btn-send");
  await page.waitForTimeout(1200);
  if (dev === "phone") await tap("#tab-g");
  await tap("#g-block");
  await page.waitForTimeout(1500);
  if (dev === "phone") await tap("#tab-o");
  await page.waitForTimeout(400);
  const m = await page.evaluate(() => { window.__m.rec = false; return window.__m; });
  const ok = await page.locator("#ofeed").innerText();
  await ctx.close();
  const f = m.frames;
  return {
    frameP50: med(f), frameP95: pct(f, 95), frameMax: Math.max(...f),
    dropped: f.filter(x => x > 1000 / 60 * 1.5).length / f.length * 100,
    longMax: m.long.length ? Math.max(...m.long) : 0, longCount: m.long.length,
    tapP50: med(m.taps), tapMax: Math.max(...m.taps), cls: m.cls,
    scenarioOk: /Blocked by Tolu/.test(ok) && await Promise.resolve(true), slow: JSON.stringify(m.slow || []),
  };
}

const browser = await chromium.launch();
const out = {};
for (const dev of (process.env.DEVICES || "desktop,phone").split(",")) for (const level of levels) {
  const rs = [];
  for (let i = 0; i < RUNS; i++) rs.push(await run(browser, dev, level));
  const agg = {};
  for (const k of Object.keys(rs[0])) agg[k] = k === "slow" ? rs.map(r => r.slow).join(" ") : typeof rs[0][k] === "boolean" ? rs.every(r => r[k]) : +med(rs.map(r => r[k])).toFixed(2);
  out[`${dev} g${level}`] = agg;
}
await browser.close();
console.table(out);
console.log(JSON.stringify(out));
