// Accessibility, on testnet: plays the whole story with the keyboard only,
// scans every state with axe-core (WCAG 2.2 A and AA, plus its best practice
// rules), and checks that focus is never lost and never lands on something
// hidden behind another screen.
//   npm run build && npm run preview   (in another terminal)
//   node e2e/a11y.cjs [url] [width] [height] [light|dark]
const { chromium } = require("playwright");
const { source } = require("axe-core");
const [url = "http://localhost:5201/", w = 390, h = 844, scheme = "light"] = process.argv.slice(2);
const SCAM = require("../../../deployments/testnet.json").payees.scam.address;

(async () => {
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } : undefined;
  const browser = await chromium.launch({ proxy });
  // bypassCSP: the pages' policy rightly refuses the injected scanner.
  const ctx = await browser.newContext({ viewport: { width: +w, height: +h }, colorScheme: scheme, reducedMotion: "reduce", bypassCSP: true, hasTouch: +w <= 760 });
  await ctx.addInitScript(source);
  const page = await ctx.newPage(), problems = new Set(), narrow = +w <= 760;
  process.on("exit", (code) => { if (code && problems.size) console.log("  " + [...problems].join("\n  ")); });
  page.on("pageerror", (e) => problems.add("page error: " + e.message));
  let scans = 0;
  const scan = async (label, p = page) => {
    scans++;
    const found = await p.evaluate(async () => (await window.axe.run(document, { resultTypes: ["violations"] })).violations.flatMap((v) => v.nodes.map((n) => `${v.id} ${n.target.join(" ")}: ${(n.any[0] || n.all[0] || n.none[0])?.message.slice(0, 160)}`)));
    for (const f of found) problems.add(`[${label}] ${f}`);
  };
  const focus = (p = page) => p.evaluate(() => {
    const e = document.activeElement;
    if (!e || e === document.body) return "";
    const r = e.getBoundingClientRect(), at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    const on = r.y >= 0 && r.y + r.height / 2 < innerHeight;
    return (e.id || e.textContent.trim().slice(0, 40)) + (on && at && !e.contains(at) && !at.contains(e) ? ` (behind ${at.id || at.className})` : "");
  });
  /** After `moment`, focus must be on something matching `re`. */
  const expectFocus = async (moment, re, p = page) => {
    const until = Date.now() + 3000; let f;
    do { f = await focus(p); if (re.test(f) && !/behind/.test(f)) { console.log(`ok  ${moment}: focus on "${f}"`); return; } await p.waitForTimeout(100); } while (Date.now() < until);
    problems.add(`focus after ${moment}: "${f}", expected ${re}`);
  };
  /** Tab through the page: nothing reached may sit behind another screen. */
  const tabThrough = async (label) => {
    const seen = [];
    for (let i = 0; i < 22; i++) { await page.keyboard.press("Tab"); const f = await focus(); if (f) seen.push(f); if (/behind/.test(f)) problems.add(`[${label}] Tab reaches ${f}`); }
    return seen;
  };
  const press = async (sel, k = "Enter") => { await page.focus(sel); await page.keyboard.press(k); };

  await page.goto(url); await page.waitForTimeout(1200);
  await scan("set-up"); await tabThrough("set-up");
  await press("#use-wallet"); await expectFocus("opening the wallet chooser", /^wallets-h$/);
  await scan("wallet chooser"); const inChooser = await tabThrough("wallet chooser");
  if (!inChooser.includes("wallets-back")) problems.add("Tab never reaches the chooser's own buttons");
  await page.focus("#w-web"); await page.keyboard.press("Escape"); await expectFocus("Escape in the chooser", /^use-wallet$/);
  await page.focus("#use-passkey").catch(() => {});
  await page.waitForFunction(() => document.getElementById("setup").hidden, null, { timeout: 90000 });
  await expectFocus("set-up", /^btn-send$/); await scan("ready");
  await page.waitForFunction(() => /now$/.test(document.getElementById("btn-send").textContent), null, { timeout: 30000 });
  await press("#btn-send"); await expectFocus("Send", /^btn-send$/);
  await page.waitForSelector("#call-answer", { timeout: 90000 }); await expectFocus("the phone ringing", /^call-answer$/);
  await scan("ringing"); await tabThrough("ringing");
  await press("#call-answer"); await expectFocus("Answer", /^cname$/); await scan("on the call");
  await page.waitForFunction(() => getComputedStyle(document.getElementById("call-end")).visibility === "visible", null, { timeout: 20000 });
  await expectFocus("the caller finishing", /^call-end$/);
  await page.keyboard.press("Enter"); await expectFocus("Hang up", /^btn-send$/);
  await page.waitForFunction(() => /waits/.test(document.getElementById("btn-send").textContent), null, { timeout: 30000 });
  await scan("scam warning");
  await page.keyboard.press("Enter"); await expectFocus("sending the $900", /^btn-send$/);
  const said = await page.waitForFunction(() => /Paused: \$900/.test(document.getElementById("say").textContent), null, { timeout: 5000 }).then(() => true, () => false);
  if (!said) problems.add("the pause isn't announced to screen readers");
  await page.waitForSelector(".hold:not(.done) a.tx", { timeout: 90000 }); await scan("paused");
  if (narrow) {
    const name = await page.locator("#tab-g").textContent();
    if (!/alert/.test(name)) problems.add(`Tolu's tab doesn't say there is an alert: "${name}"`);
    await press("#see-tolu"); await expectFocus("Go to Tolu's phone", /Mum is paying/);
  }
  await scan("Tolu's alert"); await press("#g-block");
  await page.waitForSelector("#galert.done", { timeout: 60000 }); await expectFocus("Block", /You stopped/);
  await scan("blocked"); await page.waitForTimeout(3000);
  await press("#g-share"); await expectFocus("Share", /^share-copy$/); await scan("share panel");
  if (narrow) await press("#tab-o");
  await press("#pay-scam"); await press("#amt-120");
  await page.waitForFunction(() => /waits/.test(document.getElementById("btn-send").textContent), null, { timeout: 30000 });
  await press("#btn-send"); await page.waitForSelector(".hold:not(.done) a.tx", { timeout: 90000 });
  await press("#btn-undo"); await page.waitForSelector(".hold.done", { timeout: 90000 }); await expectFocus("Undo", /to Bank Security Team/);
  await scan("undone");
  console.log(`story done, keyboard only`);

  const other = await ctx.newPage();
  await other.goto(new URL("partner.html", url).href); await other.waitForSelector(".verdict.on ul", { timeout: 30000 }); await other.waitForSelector(".rrow", { timeout: 30000 });
  await scan("partner page", other);
  await other.focus("#check"); await other.keyboard.press("Enter"); await other.waitForTimeout(300); await expectFocus("Check", /^check$/, other);
  // A row keeps focus when a new count redraws the list.
  await other.focus(".rrow"); await other.waitForTimeout(11000); await expectFocus("the radar refreshing", /famil/, other);
  await other.focus("#agent-run"); await other.keyboard.press("Enter"); await other.waitForFunction(() => /again/.test(document.getElementById("agent-run").textContent), null, { timeout: 40000 });
  await expectFocus("the agent finishing", /^agent-run$/, other); await scan("agent", other);
  for (const [label, q] of [["warning", "?a=" + SCAM], ["warning link without an account", ""], ["broken warning link", "?a=hello"]]) {
    await other.goto(new URL("warn.html" + q, url).href); await other.waitForSelector("#wverdict:not([aria-hidden])", { timeout: 30000 }); await scan(label, other);
  }
  await browser.close();
  console.log(`${scans} states scanned (${w}x${h}, ${scheme})`);
  if (problems.size) { console.log("FAIL"); process.exit(1); }
  console.log("PASS: no accessibility violations, focus never lost");
})().catch((e) => { console.error("FAIL", e.message.slice(0, 600)); process.exit(1); });
