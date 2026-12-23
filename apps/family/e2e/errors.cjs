// What a visitor sees when things go wrong: no connection, a connection that
// never answers, server errors, a Wi-Fi login page in the way, a wiped
// testnet, a flagged demo pharmacy, odd input, no JavaScript, a weak signal, or
// one of the app's own files refused, lost or late.
//   npm run build && npm run preview   (in another terminal)
//   node e2e/errors.cjs [url] [screenshot folder]
const { chromium } = require("playwright");
const url = process.argv[2] || "http://localhost:5201/", shots = process.argv[3];
const dep = require("../../../deployments/testnet.json");
const SCAM = dep.payees.scam.address, SHOPS = [dep.payees.pharmacy, ...(dep.sparePharmacies ?? [])].map((p) => p.address);

(async () => {
  const { Keypair } = await import("@stellar/stellar-sdk");
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } : undefined;
  const browser = await chromium.launch({ proxy });
  const NET = /soroban-testnet\.stellar\.org|friendbot\.stellar\.org/;
  const BREAK = {
    offline: (r) => r.abort("internetdisconnected"),
    silent: () => {}, // accepted, never answered
    "server error": (r) => r.fulfill({ status: 500, body: "oops" }),
    "wi-fi login page": (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<html>Log in</html>" }),
  };
  let bad = 0;
  const report = (ok, name, text) => { if (!ok) bad++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}: "${text.replace(/\s+/g, " ").trim().slice(0, 190)}"`); };
  /** Wait until `sel` matches `re`; report what it says either way. */
  async function shows(page, name, sel, re, ms = 40000, not) {
    const end = Date.now() + ms; let t = "";
    do { t = (await page.locator(sel).isVisible()) ? await page.locator(sel).innerText() : ""; if (re.test(t)) break; await page.waitForTimeout(250); } while (Date.now() < end);
    report(re.test(t) && !not?.test(t), name, t);
    if (shots) await page.screenshot({ path: `${shots}/${name.replace(/\W+/g, "-")}.png` });
  }
  const open = async (path, { route, session, js = true, rewrite, files } = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, javaScriptEnabled: js });
    if (session) await ctx.addInitScript((s) => { localStorage["pause.session.v1"] ||= s; }, JSON.stringify(session));
    if (route) await ctx.route(NET, route);
    if (rewrite) await ctx.route(/assets\/.*\.js$/, async (r) => { const res = await r.fetch(); r.fulfill({ response: res, body: rewrite(await res.text()) }); });
    if (files) await ctx.route(files[0], files[1]);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => report(false, path || "app", "page error: " + e.message));
    await page.goto(new URL(path, url).href);
    return page;
  };
  const returning = () => ({ vault: dep.contracts.vault, mum: Keypair.random().secret(), tolu: Keypair.random().secret(), stage: "free", log: [], done: ["accounts", "open", "faucet", "invite", "accept"] });
  const TECH = /undefined|status code|\[object|latestLedger|JSON|TypeError/;
  const PLAIN = /Can't reach Stellar testnet|isn't answering/;
  const jobs = [];
  for (const [mode, route] of Object.entries(BREAK)) jobs.push(
    async () => { const p = await open("", { route }); await shows(p, `${mode}, first visit`, "#setup-err", PLAIN, 65000, TECH); report(await p.locator("#setup-retry").isVisible(), `${mode}, first visit, can retry`, await p.locator("#setup-retry").innerText()); },
    async () => { const p = await open("", { route, session: returning() }); await shows(p, `${mode}, returning visitor`, "#holds", /Can't reach Stellar testnet.*isn't lost/s, 45000, TECH); const bal = await p.locator("#bal").innerText(); report(!/\$0/.test(bal), `${mode}, balance isn't shown as $0`, bal); await shows(p, `${mode}, the "Live" sign`, "#live", /No connection/, 2000); },
    async () => { const p = await open("partner.html", { route }); await shows(p, `${mode}, partner page`, "#verdict", PLAIN, 45000, TECH); await shows(p, `${mode}, radar`, "#rrows", /Couldn't load/, 45000); },
    async () => { const p = await open("warn.html?a=" + SCAM, { route }); report(await p.locator("#wverdict").getAttribute("aria-hidden") === "true" || !/danger/i.test(await p.locator("#wverdict").innerText()), `${mode}, no verdict before an answer`, "ok"); await shows(p, `${mode}, warning page`, "#wcard", /didn't answer.*never guesses/s, 45000, TECH); },
  );
  jobs.push(
    // The connection drops after the page has loaded, then comes back.
    async () => {
      let down = false;
      const p = await open("warn.html?a=" + SCAM, { route: (r) => (down ? r.abort("internetdisconnected") : r.continue()) });
      await shows(p, "warning page, connected", "#whead", /Don't pay/); down = true;
      await shows(p, "connection lost: the warning stays", "#wcard", /Last answer.*Don't pay/is, 40000);
    },
    async () => { // testnet was wiped, or this account never existed
      const p = await open("", { session: returning() }); await shows(p, "account wiped from testnet", "#gone", /no longer on testnet.*Start again/s, 40000);
      await p.click("#gone-start"); await p.waitForFunction(() => document.getElementById("setup").hidden, null, { timeout: 90000 }); await shows(p, "and starting again works", "#bal", /\$2,000/);
    },
    async () => { // the first demo pharmacy is flagged: use a spare, still instant
      const p = await open("", { rewrite: (js) => js.split(SHOPS[0]).join(SCAM + "#").split(SCAM + "#").join(SCAM) });
      await p.waitForFunction(() => document.getElementById("setup").hidden, null, { timeout: 90000 }); await shows(p, "pharmacy flagged: a spare is used", "#btn-send", /Send \$30\.00 now/, 20000);
    },
    async () => { // all of them are flagged: it pauses, and the story still goes on
      const p = await open("", { rewrite: (js) => SHOPS.reduce((s, a) => s.split(a).join(SCAM), js) });
      await p.waitForFunction(() => document.getElementById("setup").hidden, null, { timeout: 90000 }); await shows(p, "every pharmacy flagged: it waits", "#btn-send", /waits/, 20000);
      await p.click("#btn-send"); await p.waitForSelector(".hold:not(.done) a.tx", { timeout: 90000 }); await p.click("#btn-undo");
      await shows(p, "after undo the story goes on", "#call", /Answer/, 90000);
    },
    async () => {
      const p = await open("partner.html"); await p.waitForSelector("#verdict ul", { timeout: 40000 });
      const typo = SCAM.slice(0, 55) + "A", secret = Keypair.random().secret();
      for (const [name, a, amt, re] of [["empty address", "", "20", /Paste a Stellar address/], ["mistyped address", typo, "20", /typing mistake/], ["not an address", "hello", "20", /doesn't look like/], ["no amount", SCAM, "", /amount above \$0/], ["negative amount", SCAM, "-5", /amount above \$0/]]) {
        await p.fill("#addr", a); await p.fill("#amt", amt); await p.click("#check"); await shows(p, name, "#verdict", re, 5000);
      }
      await p.fill("#addr", secret); await shows(p, "secret key pasted", "#verdict", /secret key.*cleared/s, 5000);
      report(await p.inputValue("#addr") === "" && !(await p.content()).includes(secret), "and it is gone from the page", "cleared");
    },
    async () => { const p = await open("warn.html"); await shows(p, "warning page without an account", "#wcard", /Which account/); },
    async () => { const p = await open("warn.html?a=" + SCAM.slice(0, 50)); await shows(p, "cut-off warning link", "#wcard", /link is broken/); },
    async () => { for (const f of ["", "partner.html", "warn.html"]) { const p = await open(f, { js: false }); await shows(p, `no JavaScript, ${f || "app"}`, ".nojs", /needs JavaScript/, 3000); } },
  );
  // One of the app's own files is refused, as when a host stops a busy visitor.
  const refused = (r) => r.fulfill({ status: 403, body: "no" }), LIB = /assets\/client-.*\.js/, LEFT = /Part of this page didn't load.*Try again.*Open another copy/s;
  for (const [path, where, head, not] of [["", "app", "#proof-head", /Checking/], ["partner.html", "partner page", ".live", /Live/], ["warn.html?a=" + SCAM, "warning page", "#whead", /Checking|Don't pay/]]) jobs.push(async () => {
    const p = await open(path, { files: [LIB, refused] });
    await shows(p, `a file refused, ${where}`, "#unloaded", LEFT, 15000); await shows(p, `a file refused, ${where}: nothing claims to be live`, head, /hasn’t been checked|Not connected/, 3000, not);
    const copy = await p.locator("#unloaded a").getAttribute("href"); report(copy.endsWith("/" + path) && new URL(copy).origin !== new URL(url).origin, `a file refused, ${where}: the other copy`, copy);
  });
  jobs.push(
    async () => { const p = await open("", { files: [/assets\/net-.*\.css/, refused] }); await shows(p, "the styles refused", "#unloaded", LEFT, 15000); },
    async () => { let n = 0; const p = await open("warn.html?a=" + SCAM, { files: [LIB, (r) => (n++ ? r.continue() : refused(r))] }); await shows(p, "a file refused once: the page fixes itself", "#whead", /Don't pay/, 30000); report(!(await p.locator("#unloaded").count()), "… and says nothing", ""); },
    async () => {
      let arrive; const late = new Promise((ok) => { arrive = ok; });
      const ctx = await browser.newContext(), p = await ctx.newPage(); await ctx.route(LIB, async (r) => { await late; r.continue(); });
      p.goto(new URL("warn.html?a=" + SCAM, url).href).catch(() => {}); await shows(p, "a file that is late", "#unloaded", /unusually long/, 40000);
      arrive(); await shows(p, "… then arrives", "#whead", /Don't pay/, 30000); report(!(await p.locator("#unloaded").count()), "… and the notice goes", "");
    },
    async () => { // the passkey's file loads when first needed
      let n = 0; const p = await open("", { files: [/assets\/passkey-.*\.js/, (r) => (n++ ? r.continue() : refused(r))] });
      await p.click("#use-passkey"); await p.getByRole("button", { name: "Create Ada's passkey" }).click({ timeout: 40000 });
      await shows(p, "the passkey file refused", "#setup-err", /Part of this page didn't load/, 20000, /testnet right now/);
      await p.click("#setup-retry"); await p.getByRole("button", { name: "Create Ada's passkey" }).click({ timeout: 10000 }).catch(() => {}); await p.waitForTimeout(2000);
      report(n > 1, "… and Try again asks for it again", `asked ${n} times`);
    },
  );
  jobs.push(async () => { // a phone with a weak signal, at the moment Ada presses Send
    let signal = "good";
    const p = await open("", { route: async (r) => { if (signal === "slow") await p.waitForTimeout(700); return signal === "lost" ? r.abort("connectionreset") : r.continue(); } });
    const said = () => p.locator("#otoast.on").count(), button = p.locator("#btn-send");
    await p.waitForFunction(() => document.getElementById("setup").hidden, null, { timeout: 90000 });
    await shows(p, "weak signal: ready to pay", "#btn-send", /Send \$30/, 30000);
    signal = "lost"; await button.click(); await shows(p, "weak signal: the payment can't be checked", "#otoast.on", /Can't reach Stellar testnet/, 15000);
    signal = "slow"; await button.click(); await p.waitForTimeout(400);
    report(/Checking/.test(await button.innerText()) && !(await said()), "weak signal: pressing Send again takes the old message away", `${await button.innerText()} / ${(await said()) ? await p.locator("#otoast").innerText() : "no message"}`);
    // … and this time the signal, gone when that request needs it, is soon back.
    signal = "lost"; setTimeout(() => { signal = "good"; }, 1500);
    await shows(p, "a signal lost for a moment: the payment goes through", "#otoast.on", /Sent \$30/, 40000, /Can't reach/);
  });
  await Promise.all(jobs.map((j) => j().catch((e) => report(false, "stopped", e.message.slice(0, 200)))));
  await browser.close();
  console.log(bad ? `FAIL: ${bad}` : "PASS: every error and empty state says what happened");
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });
