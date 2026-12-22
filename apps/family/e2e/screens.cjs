// Every screen and state, on every size, checked and photographed. One story
// on real testnet; at each stop the window takes each size in turn, and each
// screen is checked for: sideways scrolling, text cut off, buttons smaller
// than 44 px, and controls hidden behind something else.
//   npm run build && npm run preview   (in another terminal)
//   node e2e/screens.cjs [url] [folder for the pictures]
const { chromium } = require("playwright");
const fs = require("node:fs");
const url = process.argv[2] || "http://localhost:5201/";
const dir = process.argv[3] || "";
if (dir) fs.mkdirSync(dir, { recursive: true });
const PHONES = [[320, 568], [360, 640], [390, 844], [568, 320]], WIDE = [[844, 390], [768, 1024], [1024, 768], [1280, 900], [1920, 1080]];
// To go faster, run it in pieces side by side: ONLY=partner|warn|setup|story, SET=phones|wide.
const SIZES = process.env.SET === "phones" ? PHONES : process.env.SET === "wide" ? WIDE : [...PHONES, ...WIDE];
let bad = 0, taken = 0;

/** What is wrong with the layout right now. Runs in the page. */
function inspect() {
  const out = [], seen = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && +s.opacity > 0.05 && !e.closest("[hidden],[inert]"); };
  const name = (e) => `${e.tagName.toLowerCase()}${e.id ? "#" + e.id : e.className ? "." + String(e.className).split(" ")[0] : ""} "${(e.innerText || e.value || "").trim().replace(/\s+/g, " ").slice(0, 40)}"`;
  const over = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  if (over > 0) {
    const wide = [...document.querySelectorAll("body *")].filter((e) => seen(e) && e.getBoundingClientRect().right > document.documentElement.clientWidth + 1 && !e.closest("svg,.net,.coin")).slice(0, 3).map(name);
    out.push(`scrolls sideways by ${over}px: ${wide.join(", ")}`);
  }
  // Text cut off: a box that hides its overflow and holds more than it shows.
  for (const e of document.querySelectorAll("body *")) {
    if (!seen(e) || e.closest(".sr,.net,svg,input,textarea,pre")) continue;
    const s = getComputedStyle(e), own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (own && /hidden|clip/.test(s.overflowX + s.overflowY) && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 2)) out.push(`cut off: ${name(e)}`);
    if (own && parseFloat(s.fontSize) < 11) out.push(`tiny text ${s.fontSize}: ${name(e)}`);
  }
  // Two pieces of text printed over each other.
  const texts = [];
  for (const e of document.querySelectorAll("body *")) {
    if (!seen(e) || e.closest(".sr,.net,svg,.toast,.coin,.tabs,[aria-hidden=true]")) continue;
    for (const n of e.childNodes) if (n.nodeType === 3 && n.textContent.trim()) {
      const g = document.createRange(); g.selectNodeContents(n);
      for (const q of g.getClientRects()) if (q.width > 2) { const c = [q.left + q.width / 2, q.top + q.height / 2]; texts.push([q, e, document.elementsFromPoint(...c).includes(e)]); }
    }
  }
  for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
    const [a, x, u] = texts[i], [b, y, v] = texts[j];
    if (x === y || !u || !v || x.contains(y) || y.contains(x)) continue;
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (w > 3 && h > 5) out.push(`text over text: ${name(x)} and ${name(y)}`);
  }
  for (const e of document.querySelectorAll("button,a,input,[role=button]")) {
    if (!seen(e)) continue;
    const r = e.getBoundingClientRect();
    // A link inside a sentence may be narrower than 44 px (as in WCAG), and a feed row's arrow is 26 px wide.
    const inline = e.tagName === "A" && getComputedStyle(e).display === "inline";
    if (r.height < 43.5 || r.width < (inline ? 24 : 43.5)) out.push(`small target ${Math.round(r.width)}x${Math.round(r.height)}: ${name(e)}`);
  }
  return [...new Set(out)];
}
/** Controls that can't be reached because something covers them. */
async function covered(page) {
  return page.evaluate(async () => {
    const out = [], y = scrollY, inner = [...document.querySelectorAll("body *")].filter((e) => e.scrollTop || /auto|hidden|scroll/.test(getComputedStyle(e).overflowY)).map((e) => [e, e.scrollTop]);
    for (const e of document.querySelectorAll("button,a,input")) {
      const s = getComputedStyle(e);
      if (!e.getClientRects().length || s.visibility === "hidden" || e.closest("[hidden],[inert],.sr")) continue;
      e.scrollIntoView({ block: "center", behavior: "instant" });
      const r = e.getClientRects()[0], x = r.left + r.width / 2, yy = r.top + r.height / 2;
      const top = document.elementFromPoint(x, yy);
      if (top && !e.contains(top) && !top.contains(e)) out.push(`"${(e.innerText || e.id).trim().slice(0, 30)}" is behind ${top.tagName.toLowerCase()}.${String(top.className).split(" ")[0]}#${top.id}`);
    }
    for (const [e, t] of inner) e.scrollTop = t; // the phones scroll inside, too
    scrollTo({ top: y, behavior: "instant" });
    return out;
  });
}

(async () => {
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } : undefined;
  const browser = await chromium.launch({ proxy });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce", colorScheme: process.env.SCHEME || "light" });
  const errors = [];
  const open = async (path, before) => {
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(`${path}: ${e.message}`));
    if (before) await before(page);
    await page.goto(new URL(path, url).href);
    return page;
  };
  /** One state on every size. `tabs`: which phones to show on narrow screens. */
  async function state(page, id, { tabs = ["o"], sizes = SIZES } = {}) {
    const found = new Map();
    for (const [w, h] of sizes) {
      await page.setViewportSize({ width: w, height: h });
      for (const t of w <= 760 ? tabs : [tabs[0]]) {
        if (t && w <= 760) await page.evaluate((x) => document.getElementById("tab-" + x)?.click(), t);
        await page.waitForTimeout(120);
        const issues = [...(await page.evaluate(inspect)), ...(await covered(page))];
        for (const i of issues) found.set(i, [...(found.get(i) || []), `${w}x${h}`]);
        if (dir) await page.screenshot({ path: `${dir}/${id}${tabs.length > 1 && w <= 760 ? "-" + t : ""}-${w}x${h}.png`, fullPage: true });
        taken++;
      }
    }
    console.log(`${found.size ? "FAIL" : "PASS"}  ${id}`);
    for (const [i, where] of found) { bad++; console.log(`        ${i}   [${where.join(" ")}]`); }
  }
  // After the tour of sizes: back to Ada, on an ordinary phone, to go on.
  const back = async (page) => { await page.setViewportSize({ width: 390, height: 844 }); await page.evaluate(() => document.getElementById("tab-o").click()); await page.waitForTimeout(200); };
  const sel = (page, s, o) => page.waitForSelector(s, { timeout: 90_000, ...o });
  const quiet = async (page) => { await page.route(/soroban-testnet|friendbot/, (r) => r.abort()); };
  const only = process.env.ONLY ? new RegExp(process.env.ONLY) : /./;

  // The other two pages, and the states that need no story.
  const side = (async () => {
    const p = only.test("partner") && await open("partner.html");
    if (p) {
      await sel(p, "#verdict.l2"); await sel(p, "#rrows .rrow"); await p.click("#agent-run"); await sel(p, "#atasks li:nth-child(3).l2"); await state(p, "partner-danger", { tabs: [""] });
      await p.click("[data-ex=pharm]"); await sel(p, "#verdict.l0"); await state(p, "partner-clear", { tabs: [""], sizes: PHONES });
      await p.fill("#addr", "GABC"); await p.click("#check"); await p.waitForTimeout(300); await state(p, "partner-invalid", { tabs: [""], sizes: PHONES });
      await quiet(p); await p.click("[data-ex=scam]"); await sel(p, "#verdict .vmsg"); await p.waitForTimeout(500); await state(p, "partner-offline", { tabs: [""], sizes: PHONES });
      await p.close();
    }
    if (only.test("warn")) {
      const scam = JSON.parse(fs.readFileSync(require("node:path").join(__dirname, "../../../deployments/testnet.json"), "utf8")).payees;
      for (const [id, q, wait] of [["warn-danger", `?a=${scam.scam.address}&tx=${"ab".repeat(32)}`, "#wverdict.lv2"], ["warn-clear", `?a=${scam.pharmacy.address}`, "#wverdict.lv0"], ["warn-broken", "?a=GABC", "#wverdict.none"], ["warn-none", "", "#wverdict.none"]]) {
        const w = await open("warn.html" + q); await sel(w, wait); await state(w, id, { tabs: [""], sizes: id === "warn-danger" ? SIZES : PHONES }); await w.close();
      }
      const w = await open(`warn.html?a=${scam.scam.address}`, quiet); await sel(w, "#wretry:not([hidden])"); await state(w, "warn-offline", { tabs: [""], sizes: PHONES }); await w.close();
    }
    if (only.test("setup")) {
      const other = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce", colorScheme: process.env.SCHEME || "light" });
      const e = await other.newPage(); await quiet(e); await e.goto(url); await sel(e, "#setup-retry:not([hidden])"); await state(e, "setup-error");
      await e.click("#use-wallet"); await sel(e, "#w-web"); await state(e, "wallet-chooser"); await other.close();
    }
  })();

  const story = only.test("story") && (async () => {
    const p = await open("./"), S = (fn, a) => p.evaluate(fn, a);
    await sel(p, "#steps li"); await state(p, "1-setup", { tabs: ["o", "g"] });
    await p.waitForFunction(() => document.getElementById("setup").hidden, null, { timeout: 120_000 });
    await p.waitForFunction(() => /now$/.test(document.getElementById("btn-send").textContent), null, { timeout: 30_000 });
    await state(p, "2-ready", { tabs: ["o", "g"] });
    await back(p); await p.click("#btn-send"); await p.waitForTimeout(150); await state(p, "3-sending", { sizes: SIZES.slice(0, 3) });
    await back(p); await sel(p, "#call-answer"); await state(p, "4-ringing");
    await back(p); await p.click("#call-decline"); await sel(p, "#call-back"); await state(p, "5-missed", { sizes: PHONES });
    await back(p); await p.click("#call-back"); await p.click("#call-answer");
    await p.waitForFunction(() => document.getElementById("call-end")?.style.visibility === "visible"); await state(p, "6-talking");
    await back(p); await p.click("#call-end"); await p.waitForFunction(() => /waits/.test(document.getElementById("btn-send").textContent), null, { timeout: 30_000 });
    await state(p, "7-scam-warned");
    await back(p); await p.click("#btn-send"); await sel(p, ".hold:not(.done) a.tx"); await state(p, "8-paused", { tabs: ["o", "g"] });
    await S(() => document.getElementById("g-block").click()); await sel(p, "#galert.done", { state: "attached" }); await p.waitForTimeout(4200);
    await state(p, "9-blocked", { tabs: ["g", "o"] });
    await S(() => { document.getElementById("tab-g").click(); document.getElementById("g-share").click(); }); await sel(p, "#sharebox:not([hidden]) img"); await state(p, "10-share", { tabs: ["g"] });
    // An ordinary caution payment, then two at once, then undone.
    await p.setViewportSize({ width: 1280, height: 900 });
    await p.click("#pay-scam"); await p.click("#amt-120"); await p.waitForFunction(() => /waits/.test(document.getElementById("btn-send").textContent), null, { timeout: 30_000 });
    await p.click("#btn-send"); await sel(p, ".hold:not(.done) a.tx");
    await p.click("#pay-scam"); await p.click("#amt-30"); await p.waitForFunction(() => /waits/.test(document.getElementById("btn-send").textContent), null, { timeout: 30_000 });
    await p.click("#btn-send"); await sel(p, ".hold .more"); await p.waitForTimeout(8000); await state(p, "11-two-paused", { tabs: ["o", "g"] });
    for (let i = 0; i < 2; i++) { await p.setViewportSize({ width: 1280, height: 900 }); await p.click("#btn-undo"); await p.waitForFunction((n) => window.__pause.S.holds.size === n, 1 - i, { timeout: 60_000 }); }
    await state(p, "12-undone", { tabs: ["o", "g"] });
    // Extremes: a huge balance, and nothing at all.
    await S(() => { const { S } = window.__pause; for (const r of S.receipts.values()) r.show = false; S.gdone = null; S.bal = S.shown = 987654321.09; window.__pause.render(); document.getElementById("bal").innerHTML = '$987,654,321<span class="c">.09</span>'; });
    await state(p, "13-huge-balance", { tabs: ["o", "g"], sizes: PHONES });
    await ctx.setOffline(true); await p.waitForTimeout(500); await state(p, "14-offline", { tabs: ["o"], sizes: SIZES }); await ctx.setOffline(false);
  })();
  await side; await story;
  await browser.close();
  console.log(`${taken} screens checked${dir ? ", pictures in " + dir : ""}`);
  if (errors.length) console.log("PAGE ERRORS:\n" + errors.join("\n"));
  console.log(bad || errors.length ? `FAIL: ${bad} problem(s)` : "PASS: nothing overflows, is cut off, too small or covered");
  process.exit(bad || errors.length ? 1 : 0);
})().catch((e) => { console.error("FAILED:", e.message.split("\n").slice(0, 3).join(" ")); process.exit(1); });
