// Soak test: bots use every screen at random on real testnet for several
// minutes, and fail on page errors, broken text, stuck buttons, unescaped
// input or memory that keeps growing.
//   npm run build && npm run preview   (in another terminal)
//   node e2e/soak.cjs [url] [minutes] [seed]
// Three bots run at once:
//   phone    Pixel 7, CPU throttled 4x, taps and double-taps anything
//   desktop  1280 wide, also resizes, goes offline, reloads, starts over
//   partner  the partner page, with good, bad and hostile input
// Each bot's first 60% is "steady" (no reloads), so memory can be compared
// from start to end of that stretch with the garbage collector forced.
const { chromium, devices } = require("playwright");
const url = process.argv[2] || "http://localhost:5201/";
const MIN = +(process.argv[3] || process.env.MIN || 8);
const SEED = +(process.argv[4] || Date.now() % 100000);
const END = Date.now() + MIN * 60e3;
const STEADY = Date.now() + MIN * 60e3 * 0.6;

// Small seeded random, so a failing run can be replayed with the same seed.
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = () => `${((Date.now() - T0) / 1000).toFixed(0).padStart(4)}s`;
const T0 = Date.now();

const HOSTILE = [
  "", " ", "G", "GABC", "not an address", "C" + "A".repeat(55), "G" + "A".repeat(55),
  '<img src=x onerror="window.__xss=1">', '"><svg onload="window.__xss=1">', "javascript:window.__xss=1",
  "G".padEnd(56, "7"), "\u202eGAAAA", "💸".repeat(30), "GA".repeat(200),
];
const AMOUNTS = ["20", "", "0", "-5", "1e30", "0.0000001", "abc", "999999999999", "35.5"];

async function bot(browser, name, opts) {
  const R = rng(SEED + name.length * 7919);
  const pick = (a) => a[Math.floor(R() * a.length)];
  const ctx = await browser.newContext(opts.ctx);
  // Bots may block only the story's scam account. A block flags the recipient
  // on the shared firewall for every visitor (for 30 days), so a random block
  // of the demo pharmacy would break step 1 of the story for everyone. This
  // happened on Dec 21; this guard stops every input route (tap, keyboard).
  await ctx.addInitScript(() => addEventListener("click", (e) => {
    const b = e.target.closest?.("#g-block"); if (!b) return;
    const P = window.__pause, h = P && [...P.S.holds.values()].find((x) => String(x.id) === b.dataset.h);
    if (!h || h.to !== P.SCAM) { e.stopImmediatePropagation(); e.preventDefault(); }
  }, true));
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  if (opts.throttle) await cdp.send("Emulation.setCPUThrottlingRate", { rate: opts.throttle });
  await cdp.send("HeapProfiler.enable");
  const log = { name, actions: 0, counts: {}, errors: [], consoleErrors: [], problems: [], mem: [], reloads: 0, offline: false };
  const note = (k) => { log.counts[k] = (log.counts[k] || 0) + 1; log.actions++; };
  page.on("pageerror", (e) => log.errors.push(`${stamp()} ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !log.offline) log.consoleErrors.push(`${stamp()} ${m.text().slice(0, 200)}`); });
  page.on("dialog", (d) => d.dismiss());
  page.on("popup", (p) => p.close().catch(() => {}));
  const problem = (s) => { if (!log.problems.some((p) => p.endsWith(s))) log.problems.push(`${stamp()} ${s}`); console.log(`${stamp()} ${name}: PROBLEM ${s}`); };

  await page.goto(url + (opts.path || ""), { waitUntil: "load" });
  let segment = 0;
  const memory = async (tag) => {
    await cdp.send("HeapProfiler.collectGarbage"); await cdp.send("HeapProfiler.collectGarbage");
    const { usedSize } = await cdp.send("Runtime.getHeapUsage");
    const { nodes, jsEventListeners } = await cdp.send("Memory.getDOMCounters");
    log.mem.push({ t: Math.round((Date.now() - T0) / 1000), segment, tag, heapMB: +(usedSize / 2 ** 20).toFixed(2), nodes, listeners: jsEventListeners });
  };

  // Things that must always be true on screen.
  const busySince = new Map();
  const invariants = async () => {
    const r = await page.evaluate(() => {
      const text = document.body.innerText;
      const bad = text.match(/\b(undefined|NaN|null)\b|\[object \w+\]|Infinity/);
      const busy = [...document.querySelectorAll("button:disabled,button[aria-disabled=true]")].filter((b) => b.offsetParent && !b.closest("[inert]") && /…$/.test(b.textContent.trim())).map((b) => b.id || b.textContent.trim());
      const setup = document.getElementById("setup");
      const bal = document.getElementById("bal")?.textContent || "";
      return { bad: bad && bad[0], busy, setupOpen: !!setup && !setup.hidden && document.getElementById("wallets").hidden, setupErr: !!document.getElementById("setup-err")?.textContent.trim(), bal, xss: !!window.__xss, overflow: document.documentElement.scrollWidth - innerWidth };
    }).catch(() => null);
    if (!r) return;
    if (r.bad) problem(`page shows "${r.bad}"`);
    if (r.xss) problem("input ran as code (XSS)");
    if (r.overflow > 1) problem(`page scrolls sideways by ${r.overflow}px`);
    if (r.bal && !/^\$[\d,]+(\.\d\d)?$|^Loading…$|^Can'tloaditnow$/.test(r.bal.replace(/\s/g, ""))) problem(`balance looks wrong: "${r.bal}"`);
    const now = Date.now();
    for (const id of r.busy) { if (!busySince.has(id)) busySince.set(id, now); else if (now - busySince.get(id) > 120e3) problem(`"${id}" stuck busy for over 2 minutes`); }
    for (const id of busySince.keys()) if (!r.busy.includes(id)) busySince.delete(id);
    if (r.setupOpen && !r.setupErr) { log.setupSince ||= now; if (now - log.setupSince > 180e3) problem("set-up still running after 3 minutes"); } else log.setupSince = 0;
  };

  const clickable = () => page.evaluate((sel) => [...document.querySelectorAll(sel)]
    .filter((b) => b.offsetParent && !b.disabled && b.getAttribute("aria-disabled") !== "true" && !b.closest("[hidden],[inert]"))
    .map((b, i) => { b.dataset.soak = i; return { i, id: b.id, text: b.textContent.trim().slice(0, 30) }; }), opts.buttons || "button").catch(() => []);
  const click = async (c, n = 1) => {
    const el = page.locator(`[data-soak="${c.i}"]`).first();
    try { await el.scrollIntoViewIfNeeded({ timeout: 2000 }); if (n === 1) await el.click({ timeout: 2000 }); else await el.click({ clickCount: 1, timeout: 2000 }).then(() => el.click({ timeout: 300, force: true }).catch(() => {})); } catch {}
  };
  const reload = async () => { segment++; log.reloads++; await page.reload({ waitUntil: "load" }).catch(() => {}); };

  let lastMem = 0, lastCheck = 0;
  await sleep(1500); await memory("start");
  while (Date.now() < END) {
    const chaos = Date.now() > STEADY;
    const roll = R();
    if (opts.partner) {
      if (roll < 0.35) { const c = pick((await clickable()).filter((x) => x.id.startsWith("ex-"))); if (c) { await click(c); note("example"); } }
      else if (roll < 0.75) { await page.fill("#addr", pick(HOSTILE)).catch(() => {}); await page.fill("#amt", pick(AMOUNTS)).catch(() => {}); await page.click("#check", { timeout: 2000 }).catch(() => {}); note("hostile check"); }
      else if (roll < 0.85) { await page.press("#addr", "Enter").catch(() => {}); note("enter"); }
      else if (roll < 0.95) { await page.mouse.wheel(0, (R() - 0.4) * 1200); note("scroll"); }
      else if (chaos) { await reload(); note("reload"); }
    } else {
      const all = await clickable();
      // Opening the wallet chooser pauses set-up, so once is enough per page:
      // the bots are here to use the app behind it. Passkeys need an
      // authenticator this browser lacks (passkey.cjs has one).
      const buttons = all.filter((b) => b.id !== "reset" && b.id !== "use-passkey" && !(b.id === "use-wallet" && log.chooserIn === segment));
      // The story's key buttons count three times, so payments, pauses,
      // blocks and undos happen often, not just chip taps.
      const KEY = /^(btn-send|btn-undo|g-block|g-approve|call-answer|call-end|call-back|setup-retry)$/;
      const weighted = buttons.flatMap((x) => (KEY.test(x.id) ? [x, x, x] : [x]));
      if (roll < 0.55 && buttons.length) { const c = pick(weighted); await click(c); if (c.id === "use-wallet") log.chooserIn = segment; note("tap " + (c.id || c.text)); }
      else if (roll < 0.65 && buttons.length) { const c = pick(buttons); await click(c, 2); note("double-tap " + (c.id || c.text)); }
      else if (roll < 0.72) { await page.mouse.wheel(0, (R() - 0.4) * 1500); note("scroll"); }
      else if (roll < 0.77) { for (let i = 0; i < 1 + R() * 6; i++) await page.keyboard.press("Tab"); await page.keyboard.press(R() < 0.5 ? "Enter" : "Space"); note("keyboard"); }
      else if (roll < 0.80) { await page.emulateMedia({ colorScheme: R() < 0.5 ? "dark" : "light", reducedMotion: R() < 0.3 ? "reduce" : "no-preference" }); note("scheme"); }
      else if (roll < 0.84 && opts.resize) { const [w, h] = pick([[320, 568], [390, 844], [768, 1024], [1280, 900], [1440, 900]]); await page.setViewportSize({ width: w, height: h }); note("resize " + w); }
      else if (roll < 0.87 && chaos) { log.offline = true; await ctx.setOffline(true); await sleep(2000 + R() * 6000); await ctx.setOffline(false); log.offline = false; note("offline blip"); }
      else if (roll < 0.90 && chaos) { await reload(); note("reload"); }
      else if (roll < 0.905 && chaos && opts.reset && (log.counts["start over"] || 0) < 2) { const r = all.find((b) => b.id === "reset"); if (r) { segment++; await click(r); await page.waitForLoadState("load").catch(() => {}); note("start over"); } }
      else { await sleep(1500 + R() * 3000); note("wait"); }
    }
    await sleep(150 + R() * 900);
    // A link can take the bot to another site (e.g. the source on GitHub).
    // That's not the app: come back instead of testing someone else's page.
    const home = new URL(url + (opts.path || "")), here = new URL(page.url());
    if (here.origin !== home.origin) { note("left the app: " + here.host); await page.goto(home.href, { waitUntil: "load" }).catch(() => {}); segment++; continue; }
    if (Date.now() - lastCheck > 2000) { lastCheck = Date.now(); await invariants(); }
    if (Date.now() - lastMem > 30e3) { lastMem = Date.now(); await memory(chaos ? "chaos" : "steady").catch(() => {}); }
  }
  await memory("end").catch(() => {});
  await ctx.close();
  return log;
}

// Memory verdict over the steady stretch (one page, no reloads): after a
// forced GC the heap and DOM must not keep climbing.
function leakCheck(log) {
  const m = log.mem.filter((x) => x.segment === 0 && (x.tag === "steady" || x.tag === "start"));
  if (m.length < 4) return { ok: true, note: "too few steady samples to judge" };
  const half = Math.floor(m.length / 2);
  const avg = (a, k) => a.reduce((s, x) => s + x[k], 0) / a.length;
  const first = m.slice(1, half), last = m.slice(half);   // skip the cold first sample
  const grow = (k) => avg(last, k) - avg(first.length ? first : m.slice(0, 1), k);
  const g = { heapMB: +grow("heapMB").toFixed(2), nodes: Math.round(grow("nodes")), listeners: Math.round(grow("listeners")) };
  const minutes = (m[m.length - 1].t - m[0].t) / 60;
  // Rising in every later sample, by more than noise, is a leak.
  const rising = (k, tol) => last.every((x, i) => i === 0 || x[k] >= last[i - 1][k] - tol) && grow(k) > 0;
  const ok = !(g.heapMB > 3 && rising("heapMB", 0.2)) && !(g.nodes > 500 && rising("nodes", 20)) && !(g.listeners > 50 && rising("listeners", 2));
  return { ok, note: `over ${minutes.toFixed(1)} min: heap ${g.heapMB >= 0 ? "+" : ""}${g.heapMB} MB, DOM nodes ${g.nodes >= 0 ? "+" : ""}${g.nodes}, listeners ${g.listeners >= 0 ? "+" : ""}${g.listeners}` };
}

(async () => {
  console.log(`soak: ${MIN} min, seed ${SEED}, ${url}`);
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } : undefined;
  const browser = await chromium.launch({ proxy });
  const { defaultBrowserType, ...pixel } = devices["Pixel 7"];
  const logs = await Promise.all([
    bot(browser, "phone", { ctx: pixel, throttle: 4, reset: true }),
    bot(browser, "desktop", { ctx: { viewport: { width: 1280, height: 900 } }, resize: true, reset: true }),
    bot(browser, "partner", { ctx: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, path: "partner.html", partner: true, buttons: "button" }),
  ]);
  await browser.close();
  let fail = false;
  for (const l of logs) {
    const leak = leakCheck(l);
    // A bot that never paid anyone hasn't tested the app.
    if (l.name !== "partner" && !Object.keys(l.counts).some((k) => k.endsWith("tap btn-send"))) l.problems.push("the bot never sent a payment");
    const bad = l.errors.length || l.problems.length || !leak.ok;
    fail ||= bad;
    console.log(`\n${bad ? "FAIL" : "PASS"}  ${l.name.padEnd(8)} ${l.actions} actions, ${l.reloads} reloads · memory ${leak.ok ? "steady" : "GROWING"} ${leak.note}`);
    const top = Object.entries(l.counts).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${k}×${v}`).join(", ");
    console.log(`      did: ${top}`);
    for (const e of l.errors) console.log(`      page error: ${e}`);
    for (const p of l.problems) console.log(`      problem: ${p}`);
    const ce = [...new Set(l.consoleErrors.map((x) => x.replace(/^\s*\d+s /, "")))];
    if (ce.length) console.log(`      console errors (${l.consoleErrors.length}, not failing): ${ce.slice(0, 6).join(" | ")}`);
    if (process.env.MEM) console.log(JSON.stringify(l.mem));
  }
  console.log(`\n${fail ? "FAIL" : "PASS"} soak (seed ${SEED})`);
  process.exit(fail ? 1 : 0);
})();
