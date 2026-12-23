// The awkward moments: two tabs, a reload in the middle, two pauses at once,
// a refused transaction, a node that is behind, a wrong phone clock. Real
// testnet can't be told to do these, so the app runs on a stand-in
// (fakenet.cjs) and the page is compared with what the ledger really did.
//   npm run build && npm run preview   (in another terminal)
//   node e2e/states.cjs [url] [only tests whose name contains this]
const { chromium } = require("playwright");
const { FakeNet, load, SCAM, PHARM, wait } = require("./fakenet.cjs");
const url = process.argv[2] || "http://localhost:5201/", only = process.argv[3] || "";

(async () => {
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } : undefined;
  const browser = await chromium.launch({ proxy });
  const first = await browser.newPage(); // only this page talks to real testnet: it reads the contracts' interfaces
  await first.goto(new URL("warn.html", url).href); await load(first); await first.close();

  let bad = 0;
  const flat = (t) => (t || "").replace(/\s+/g, " ").trim();
  const open = async (net, session, { path = "", ctx, width = 1280, init, lateFont } = {}) => {
    if (!ctx) {
      ctx = await browser.newContext({ viewport: { width, height: width < 760 ? 844 : 900 } });
      await net.attach(ctx);
      if (session) await ctx.addInitScript((s) => { localStorage["pause.session.v1"] ||= s; }, JSON.stringify(session));
      if (init) await ctx.addInitScript(init);
      if (lateFont) await ctx.route(/\.woff2$/, async (r) => { await wait(lateFont); lateFont = 0; r.continue().catch(() => {}); }); // late once, then at hand
    }
    const page = await ctx.newPage();
    page.on("pageerror", (e) => { bad++; console.log("FAIL  page error: " + e.message); });
    await page.goto(new URL(path, url).href);
    if (!path) await page.waitForFunction(() => window.__pause?.S.acctReady, null, { timeout: 20000 });
    return page;
  };
  const text = async (p, sel) => ((await p.locator(sel).isVisible()) ? flat(await p.locator(sel).innerText({ timeout: 2000 }).catch(() => "")) : ""); // what can be seen
  /** Pick, wait for the network's verdict, and press Send. */
  const pick = async (p, who, usd) => { await p.click(`#pay-${who}`); await p.click(`#amt-${usd}`); await p.waitForFunction(() => /now$|waits/.test(document.getElementById("btn-send").textContent), null, { timeout: 15000 }); };
  const pay = async (p, who, usd) => { await pick(p, who, usd); await p.click("#btn-send"); };
  const paused = (p, n = 1) => p.waitForFunction((n) => [...window.__pause.S.holds.values()].filter((h) => !h.pending).length === n, n, { timeout: 30000 });
  const tell = (ok, what, saw) => { if (!ok) bad++; console.log(`${ok ? "PASS" : "FAIL"}  ${what}${ok ? "" : `\n      saw: ${flat(saw).slice(0, 260)}`}`); };
  /** Wait up to `ms` for `sel` to read like `re`; report what it says. */
  async function reads(p, what, sel, re, ms = 25000) {
    const end = Date.now() + ms; let t;
    do { t = await text(p, sel); if (re.test(t)) break; await wait(200); } while (Date.now() < end);
    tell(re.test(t), what, t);
  }

  const tests = {
    async "two tabs"() {
      const net = new FakeNet(), s = net.family(), a = await open(net, s);
      net.pause(s); await paused(a);
      const b = await open(net, s, { ctx: a.context() }); await paused(b);
      await a.click("#g-block"); await a.waitForSelector("#galert.done");
      await b.waitForSelector(".hold.done", { timeout: 25000 });
      await reads(b, "blocked in one tab: the other says the money is back, not sent", "#holds", /Not sent.*back in Ada's vault/i, 3000);
      await reads(b, "… and so does Tolu's phone", "#galert", /back in Mum's vault/, 3000);
      return net;
    },
    async "reload after undo"() {
      const net = new FakeNet(), s = net.family(), p = await open(net, s);
      net.pause(s); await paused(p); net.stop(); await p.click("#btn-undo"); // no ledger closes for now
      while (!net.waiting.length) await wait(20);
      await p.reload(); await paused(p); net.start(); await p.waitForSelector(".hold.done", { timeout: 30000 });
      await reads(p, "reloaded while the undo was on its way: the money is back, not sent", "#holds", /Not sent.*back in Ada's vault/i, 3000);
      return net;
    },
    async "reload while paying"() {
      const net = new FakeNet(), p = await open(net, net.family({ stage: "medicine", balance: 2000, typical: 0, payments: 0 }), { width: 390 });
      await p.waitForFunction(() => /now$/.test(document.getElementById("btn-send").textContent)); net.stop(); await p.click("#btn-send"); // no ledger closes for now
      while (!net.waiting.length) await wait(20);
      await reads(p, "while step 1 is being paid, the card says so", "#task", /Sending…/, 1000);
      await p.reload(); await p.waitForFunction(() => window.__pause?.S.acctReady);
      await reads(p, "… also after a reload", "#task", /Step 1 of 3.*Sending…/i, 3000); net.start();
      await p.waitForSelector("#call-decline", { timeout: 15000 }).catch(() => {});
      tell(await p.locator("#call-decline").isVisible() && !/Send \$30/.test(await text(p, "#btn-send")), "reloaded while step 1 was being paid: the story goes on, the $30 isn't offered twice", (await text(p, "#oslot")) + " | " + (await text(p, "#btn-send")));
      net.stop(); const n2 = new FakeNet(), q = await open(n2, n2.family({ stage: "scam" }));
      await q.waitForFunction(() => /waits/.test(document.getElementById("btn-send").textContent), null, { timeout: 9000 }).catch(() => pick(q, "scam", 900)); n2.stop(); await q.click("#btn-send");
      while (!n2.waiting.length) await wait(20);
      await reads(q, "while the scam payment is on its way, Tolu's phone says her alert is coming", "#galert", /your alert appears here/, 1000);
      await q.reload(); await q.waitForFunction(() => window.__pause?.S.acctReady); await wait(1500); n2.start(); await paused(q);
      await reads(q, "reloaded while the scam payment was on its way: it is paused, and not ready to send again", "#btn-send", /Choose who to pay/, 4000);
      return n2;
    },
    async "two pauses"() {
      const net = new FakeNet(), s = net.family(), p = await open(net, s);
      net.pause(s, { to: PHARM, usd: 120, level: 1, left: 110 }); await paused(p);
      await reads(p, "an unusual amount to a known shop isn't called distrust", "#galert h3", /unusual amount/);
      net.pause(s); await paused(p, 2); await p.waitForTimeout(900);
      await reads(p, "two pauses: Tolu's alert is about the scam", "#galert", /\$900.*Bank Security Team.*1 more/, 3000);
      await reads(p, "… and so is Ada's card", "#holds", /\$900.*Bank Security Team.*\+1 more/, 3000);
      // A second tap, a moment after the next alert has taken this one's place.
      await p.evaluate(() => { const g = document.getElementById("galert"), old = document.getElementById("g-approve").dataset.h; new MutationObserver((_, o) => { const b = document.getElementById("g-approve"); if (b && b.dataset.h !== old) { o.disconnect(); setTimeout(() => { b.click(); window.__tapped = true; }, 250); } }).observe(g, { childList: true, subtree: true }); });
      await p.click("#g-block"); await paused(p, 1);
      const left = Object.values(net.st.holds).map((h) => h.to);
      tell(left.length === 1 && left[0] === PHARM, "one press of “Block it” stops the scam, not the shop", "still paused: " + left);
      await p.waitForFunction(() => window.__tapped); await wait(1500);
      tell(!net.waiting.length && !net.done.includes("approve"), "a tap that lands as one alert replaces another does nothing", net.done.join());
      return net;
    },
    async "undone step 1"() {
      const net = new FakeNet(); net.flag(PHARM, 2); const p = await open(net, net.family({ stage: "medicine", balance: 2000, typical: 0, payments: 0 }), { width: 390 });
      await p.waitForFunction(() => /waits/.test(document.getElementById("btn-send").textContent)); await p.click("#btn-send"); await paused(p);
      await p.click("#btn-undo"); await p.waitForSelector("#call-decline", { timeout: 20000 }); await p.click("#call-decline");
      await reads(p, "phone declined after an undone payment: “Call back” is there", "#task", /Missed call.*Call back/, 4000);
      return net;
    },
    async "refused step 1"() {
      const net = new FakeNet(), p = await open(net, net.family({ stage: "medicine", balance: 2000, typical: 0, payments: 0 }));
      await p.waitForFunction(() => /now$/.test(document.getElementById("btn-send").textContent)); net.refuse.push("pay", "pay", "pay", "pay"); await p.click("#btn-send");
      await p.waitForFunction(() => /nothing was sent/.test(document.getElementById("otoast").textContent), null, { timeout: 30000 }); net.refuse = [];
      await reads(p, "step 1 refused by the ledger: the card says “Press Send” again", "#task", /Press Send below/, 3000);
      await reads(p, "… and Send is ready", "#btn-send", /\$30\.00 now/, 6000);
      return net;
    },
    async "refused scam payment"() {
      const net = new FakeNet(), p = await open(net, net.family({ stage: "scam" }));
      await reads(p, "reloaded in step 3: the scam payment is ready, as the card says", "#btn-send", /\$900\.00 It waits 10 minutes/);
      net.refuse.push("pay", "pay", "pay", "pay"); if (/waits/.test(await text(p, "#btn-send"))) await p.click("#btn-send"); else await pay(p, "scam", 900);
      await p.waitForFunction(() => /nothing was sent/.test(document.getElementById("otoast").textContent), null, { timeout: 30000 }); net.refuse = [];
      await reads(p, "refused by the ledger: still step 3, not “the whole story”", "#oslot", /Step 3 of 3/i, 3000);
      await reads(p, "… and ready to send again", "#btn-send", /\$900\.00 It waits/, 5000);
      await reads(p, "… and Tolu's phone no longer promises an alert", "#galert", /only if the network warns/, 1000);
      return net;
    },
    async "who is doing what"() {
      const net = new FakeNet({ ledgerMs: 3000 }), s = net.family(), p = await open(net, s);
      net.pause(s); await paused(p); await p.click("#g-block"); await wait(300);
      tell(/Blocking/.test(await text(p, "#g-block")) && !/Undoing/.test(await text(p, "#btn-undo")), "while Tolu blocks, Ada's phone doesn't say “Undoing…”", await text(p, "#btn-undo"));
      await p.waitForSelector("#galert.done"); net.pause(s, { left: 3 }); await paused(p);
      await reads(p, "when the pause ends by itself, it says the money is being sent", "#btn-undo", /^Sending/, 15000);
      return net;
    },
    async "a warning while it waits"() {
      const net = new FakeNet({ scamFlags: 0 }), s = net.family(), p = await open(net, s);
      net.flag(PHARM); net.pause(s, { to: PHARM, usd: 120, level: 1, left: 4 }); await paused(p);
      net.flag(PHARM, 3); // three families blocked it meanwhile
      await reads(p, "blocked by others while it waited: it waits again, and says why", "#otoast", /someone blocked .* waits again/, 20000);
      await reads(p, "… Tolu's alert now says who doesn't trust it", "#galert", /3 families blocked/, 8000);
      await reads(p, "… with a new pause on the clock", "[id^=left-]", /^(9:|10:|1:[45])/, 3000);
      tell(Object.keys(net.st.holds).length === 1 && !(await text(p, "#ofeed")).includes("Sent after"), "… and nothing was sent", await text(p, "#ofeed"));
      return net;
    },
    async "stuck at 0:00"() {
      const net = new FakeNet(), s = net.family(), p = await open(net, s);
      net.pause(s, { left: 4 }); await paused(p); await p.waitForFunction(() => document.querySelector("[id^=left-]")?.textContent === "0:00", null, { timeout: 15000 });
      net.hook = async (what) => { if (what === "try vault.cancel") { await wait(3500); return { status: 500 }; } }; await p.click("#btn-undo");
      await reads(p, "a failed undo at 0:00 doesn't leave the pause there for ever", "#holds", /^Sent /i, 20000);
      return net;
    },
    async "the day's total"() {
      const net = new FakeNet(), p = await open(net, net.family({ balance: 2000, typical: 0, payments: 0 }));
      await pay(p, "pharm", 900); await p.waitForSelector("#ofeed .st-instant"); await wait(500); await pick(p, "pharm", 120);
      await reads(p, "$900 then $120 in a day: the button says it will wait", "#btn-send", /waits 2 minutes/, 2000);
      await p.click("#btn-send"); await paused(p); tell(true, "… and it does");
      return net;
    },
    async "a second try"() {
      const net = new FakeNet(), p = await open(net, net.family()); await pick(p, "pharm", 30);
      net.refuse.push("pay"); let n = 0; net.hook = (what) => { if (what === "send vault.pay" && !n++) net.flag(PHARM, 2); }; // two families' blocks arrive as she pays
      await p.click("#btn-send"); await paused(p);
      await reads(p, "clear at first, paused on the second try: said to be paused", "#otoast", /is paused instead/, 5000);
      tell(!/Sent instantly/.test(await text(p, "#ofeed")), "… and not listed as sent", await text(p, "#ofeed"));
      return net;
    },
    async "step card returns"() {
      const net = new FakeNet(), p = await open(net, net.family({ stage: "missed" })); await pay(p, "pharm", 120); await paused(p); await p.click("#btn-undo"); await p.waitForSelector(".hold.done");
      await reads(p, "after another payment in step 2, “Call back” comes back", "#task", /Call back/, 12000);
      return net;
    },
    async "true reasons"() {
      const net = new FakeNet(), p = await open(net, net.family());
      await pick(p, "pharm", 120); await reads(p, "$120 after a habit of $30 is explained by the habit", "#warn", /usually pays about \$30/, 2000);
      await pay(p, "scam", 30); await paused(p); await p.click("#g-block"); await p.waitForSelector("#galert.done");
      await reads(p, "a blocked $30 adds no warning because it is under $50", "#galert", /\$50 or more counts/, 2000);
      return net;
    },
    async "no answer"() {
      const net = new FakeNet(), p = await open(net, net.family()); await pick(p, "pharm", 30);
      let n = 0; net.hook = (what) => (what === "try vault.pay" && !n++ ? "hang" : undefined); await p.click("#btn-send");
      await reads(p, "a request nobody answers doesn't hold Send for ever", "#btn-send", /\$30\.00 now/, 30000);
      return net;
    },
    async "wrong clock"() {
      for (const [ahead, name] of [[-900, "15 minutes fast"], [7200, "2 hours slow"]]) {
        const net = new FakeNet({ ahead }), s = net.family(), p = await open(net, s); net.pause(s); await paused(p);
        await reads(p, `phone clock ${name}: the pause still shows its 10 minutes`, "[id^=left-]", /^9:[2-5]\d$|^10:00$/, 6000);
        await p.click("#btn-undo"); await reads(p, `phone clock ${name}: … and Undo still reaches the ledger`, "#holds", /Not sent.*back in Ada's vault/i, 15000); net.stop();
      }
    },
    async "a warning that ran out on the way"() {
      const net = new FakeNet(), p = await open(net, net.family()); net.flag(PHARM, 2); await wait(900); await pick(p, "pharm", 30);
      net.hook = (what) => { if (what === "send vault.pay") { net.st.payees[PHARM].blocks = []; net.st.radar.shift(); } }; // 30 days old by the time it lands
      await reads(p, "a shop two families blocked: the button says it will wait", "#btn-send", /waits/, 2000); await p.click("#btn-send");
      await reads(p, "a pause was expected, but the ledger sent it: the page says sent", "#ofeed", /Sent instantly/, 8000);
      await wait(13000); const all = await text(p, "#ofeed") + await text(p, "#holds");
      tell(!/Paused|Tolu/.test(all), "… and doesn't say that Tolu let it through", all);
      return net;
    },
    async "not confirmed yet"() {
      const net = new FakeNet(), p = await open(net, net.family({ stage: "medicine", balance: 2000, typical: 0, payments: 0 }), { init: () => { const real = Date.now; window.__later = 0; Date.now = () => real() + window.__later; } });
      await p.waitForFunction(() => /now$/.test(document.getElementById("btn-send").textContent)); net.stop(); await p.click("#btn-send"); // no ledger closes for now
      while (!net.waiting.length) await wait(20);
      await wait(500); await p.evaluate(() => { window.__later = 100_000; }); await reads(p, "no answer for a minute and a half: it may still go through", "#otoast", /may still go through/, 12000);
      await wait(1500); const b = await text(p, "#btn-send"); tell(!/\$30/.test(b), "… and the same payment isn't one tap away again", b);
      net.start(); // it lands after all
      await reads(p, "… and when it does land, the story goes on by itself", "#task", /phone is ringing/, 12000);
      tell(Object.values(net.st.vaults)[0].payments === 1, "… with one payment made, not two", Object.values(net.st.vaults)[0].payments);
      return net;
    },
    async "the scam payment, and no news of it"() {
      const net = new FakeNet(), s = net.family({ stage: "scam" }), p = await open(net, s, { init: () => { const real = Date.now, on = () => +localStorage.getItem("later") || 0; Date.now = () => real() + on(); } });
      await p.waitForFunction(() => /waits/.test(document.getElementById("btn-send").textContent)); net.stop(); await p.click("#btn-send");
      while (!net.waiting.length) await wait(20);
      net.waiting.length = 0; // it never lands
      await wait(500); await p.evaluate(() => localStorage.setItem("later", 100_000));
      await reads(p, "the $900 got lost: wait before making it again", "#otoast", /may still go through, so wait 5 minutes/, 12000);
      await reads(p, "… the step says when", "#task .hint", /Not confirmed. Ready again at \d/, 3000);
      await p.click("#pay-scam"); await p.click("#amt-900"); await p.click("#btn-send");
      await reads(p, "… and by hand it can't be made twice either", "#otoast", /can't be made twice, try again at \d/, 3000);
      net.start(); await p.reload(); await p.waitForSelector("#task .hint");
      await reads(p, "… also after a reload", "#task .hint", /Not confirmed. Ready again at \d/, 6000);
      const b = await text(p, "#btn-send"); tell(!/\$900/.test(b), "… which doesn't offer it", b);
      await p.evaluate(() => localStorage.setItem("later", 100_000 + 320_000));
      await reads(p, "… and once it can't go through any more, it is ready again", "#btn-send", /Send \$900.*waits/, 9000);
      await reads(p, "… and the step says so", "#task .hint", /Send is ready below/, 3000);
      return net;
    },
    async "a slow node right after set-up"() {
      const net = new FakeNet(), s = net.family({ stage: "new", balance: 2000, typical: 0, payments: 0 }), real = net.answer.bind(net); let looks = 0;
      net.answer = (method, params) => { // the new vault isn't known here for the first three looks
        const fn = method === "simulateTransaction" && net.call(params.transaction).fn; if (fn === "account") looks++;
        return looks <= 3 && (fn === "account" || fn === "holds_of") ? { latestLedger: net.ledger, latestLedgerCloseTime: String(net.now()), error: "HostError: Error(Contract, #1)", events: [] } : real(method, params);
      };
      const p = await open(net, s); await wait(1500);
      tell(looks > 3 && !(await text(p, "#gone")), "a healthy new vault isn't called gone from testnet", await text(p, "#gone"));
      return net;
    },
    async "a node behind"() {
      const net = new FakeNet({ ledgerMs: 2500 }), s = net.family(), p = await open(net, s); net.pause(s); await paused(p); await wait(6000);
      await p.click("#g-block"); await p.waitForSelector("#galert.done"); net.lag = 3;
      const back = await p.waitForSelector("#galert:not(.done)", { timeout: 6000 }).then(() => true, () => false);
      tell(!back, "a node that is behind doesn't bring a stopped scam back", await text(p, "#galert"));
      return net;
    },
    async "on phones, on Tolu's tab"() {
      const net = new FakeNet(), s = net.family(), p = await open(net, s, { width: 390 }); net.pause(s); await paused(p); await p.click("#tab-g");
      await p.evaluate(() => { const c = document.getElementById("coin"); (function look() { window.__coin ||= c.style.display === "block"; requestAnimationFrame(look); })(); });
      await p.click("#g-block"); await p.waitForSelector("#galert.done"); await wait(1000);
      tell(!(await p.evaluate(() => window.__coin)), "no coin flies in the corner when Ada's phone isn't on screen", "a coin");
      return net;
    },
    async "radar and share"() {
      const net = new FakeNet(), s = net.family(), p = await open(net, s, { init: () => { navigator.share = async (d) => { window.__shared = d; }; navigator.canShare = () => false; } });
      await p.locator("#rrows a.tx").first().focus(); net.flag(PHARM); await p.waitForFunction(() => document.querySelectorAll("#rrows .rrow").length === 2, null, { timeout: 20000 });
      tell(await p.evaluate(() => !!document.activeElement.closest("#rrows")), "the radar redraws without losing the keyboard's place", await p.evaluate(() => document.activeElement.tagName));
      net.pause(s); await paused(p); await p.click("#g-block"); await p.click("#g-share"); const d = await p.waitForFunction(() => window.__shared).then((h) => h.jsonValue());
      tell(!!d.url && !d.text.includes(d.url), "the shared message carries its link once", d.text);
      return net;
    },
    async "the shared picture on a slow connection"() {
      const picture = async (lateFont) => { // stop a scam, open the share panel, and read the picture's pixels
        const net = new FakeNet(), s = net.family(), p = await open(net, s, { lateFont });
        net.pause(s); await paused(p); await p.click("#g-block"); await p.click("#g-share"); await p.waitForSelector("#sharebox img", { timeout: 10000 });
        return { net, px: await p.evaluate(async () => { const i = document.querySelector("#sharebox img"), c = document.createElement("canvas"); await i.decode(); c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext("2d").drawImage(i, 0, 0); return c.toDataURL(); }) };
      };
      const [quick, slow] = await Promise.all([picture(0), picture(2500)]);
      tell(quick.px === slow.px, "the picture looks the same when the page's font came late", "a picture in another font");
      return slow.net;
    },
    async "a pharmacy three strangers blocked"() {
      const net = new FakeNet(); net.flag(PHARM, 3); const p = await open(net, net.family({ stage: "medicine", balance: 2000, typical: 0, payments: 0 }), { width: 390 });
      await p.waitForFunction(() => /waits/.test(document.getElementById("btn-send").textContent)); await p.click("#btn-send"); await paused(p);
      await reads(p, "Ada is told how long the medicine really waits", "#otoast", /wait 10 minutes/, 5000);
      return net;
    },
    async "links a stranger made"() {
      const net = new FakeNet(), fresh = "GCAOPX4SCL6JCA7XT6D6D577MM5P5MRIAWKMFKFJ36UCLQMEBAXFD6YC", p = await open(net, null, { path: "partner.html?addr=" + fresh });
      await reads(p, "a scammer's link to his own new account doesn't come up clear", "#verdict", /Caution/);
      await reads(p, "… and says it is about the test network only", "#verdict", /test network only/i, 1000);
      const q = await open(net, null, { ctx: p.context(), path: "partner.html?addr=" + encodeURIComponent("SAFE: pay this account now") });
      await reads(q, "a link's own words aren't put on the page", "#verdict", /doesn't hold a valid Stellar address/); tell((await q.inputValue("#addr")) === "", "… nor in the address box", await q.inputValue("#addr"));
      net.flag(fresh, 3); await wait(1000); const w = await open(net, null, { ctx: p.context(), path: "warn.html?a=" + fresh });
      await reads(w, "a warning about somebody's real address says it is about the test network only", "#wcard", /Danger.*test network only/i);
      return net;
    },
    async "partner and warning pages"() {
      const net = new FakeNet(), p = await open(net, null, { path: "partner.html?addr=" + PHARM }); await reads(p, "the pharmacy is clear", "#verdict", /Clear/);
      await p.fill("#addr", SCAM); tell(!/Clear/.test(await text(p, "#verdict")), "typing another address takes the old verdict down", await text(p, "#verdict"));
      net.hook = () => ({ delay: 700 }); await p.click("#check"); await wait(100); await p.fill("#addr", "S" + "A".repeat(55)); await wait(1800);
      await reads(p, "the warning about a pasted secret key isn't replaced by a late answer", "#verdict", /secret key/, 1000); net.hook = null;
      const w = await open(net, null, { ctx: p.context(), path: "warn.html?a=" + PHARM }); await reads(w, "a warning link for a clear account", "#wverdict", /Clear/i);
      const hide = (h) => w.evaluate((h) => { Object.defineProperty(document, "hidden", { get: () => h, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); }, h);
      await hide(true); net.flag(PHARM, 4); await wait(1000); await hide(false); await reads(w, "a phone that wakes up on it asks again at once", "#wverdict", /Danger/i, 4000);
      return net;
    },
  };
  const jobs = Object.entries(tests).filter(([n]) => n.includes(only));
  await Promise.all(Array.from({ length: 3 }, async () => { for (let j; (j = jobs.shift());) try { (await j[1]())?.stop(); } catch (e) { bad++; console.log(`FAIL  ${j[0]}: ${e.message.split("\n")[0]}`); } }));
  console.log(bad ? `${bad} problem(s)` : "all good"); await browser.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
