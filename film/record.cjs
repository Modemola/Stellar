// Films the real app playing its story on Stellar testnet, for docs/video.md.
//   npm run build && npm run preview            (in apps/family, in another terminal)
//   node record.cjs <folder> [url]
//   node record.cjs <folder> [url] agent        films only the agent again, and keeps the rest
// Every payment and block in it is a real testnet transaction. Nothing is
// drawn into the app: taps are written down, and film.js marks them.
const { chromium } = require("playwright");
const fs = require("fs"),
  path = require("path");
const out = process.argv[2],
  local = process.argv[3] || "http://localhost:5201/",
  only = process.argv[4]; // "agent": film that part again, and keep the others
const live = "https://stellar-pause.vercel.app/"; // shown as the address, as it is once published
if (!out) throw new Error("usage: node record.cjs <folder> [url] [agent]");

(async () => {
  fs.rmSync(path.join(out, "clips", only || ""), { recursive: true, force: true });
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } : undefined;
  // Three times the pixels of a 390-pixel phone, so that close-ups stay sharp.
  const browser = await chromium.launch({ proxy, args: ["--force-device-scale-factor=3", "--window-size=390,844"] });
  const ctx = await browser.newContext({ viewport: null, colorScheme: "light" });
  await ctx.route(
    (u) => u.href.startsWith(live),
    async (r) => r.fulfill({ response: await r.fetch({ url: r.request().url().replace(live, local) }) }),
  );
  const rec = only ? JSON.parse(fs.readFileSync(path.join(out, "rec.json"))) : { clips: {}, marks: {}, taps: [], tx: [] };
  rec.taps = rec.taps.filter((x) => x.clip !== only);
  const now = () => Date.now() / 1000;
  const mark = (name) => {
    rec.marks[name] = now();
    console.log("  " + name);
  };

  async function film(page, clip) {
    const dir = path.join(out, "clips", clip),
      frames = (rec.clips[clip] = []);
    fs.mkdirSync(dir, { recursive: true });
    const cdp = await ctx.newCDPSession(page);
    cdp.on("Page.screencastFrame", (e) => {
      const file = path.join(dir, String(frames.length).padStart(5, "0") + ".jpg");
      frames.push({ t: e.metadata.timestamp, file: path.relative(out, file) });
      fs.writeFileSync(file, Buffer.from(e.data, "base64"));
      cdp.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(() => {});
    });
    await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, everyNthFrame: 1 });
    return () => cdp.send("Page.stopScreencast");
  }
  async function tap(page, sel, clip) {
    const el = page.locator(sel).first();
    await el.waitFor({ state: "visible", timeout: 60000 });
    await page.waitForTimeout(250);
    const b = await el.boundingBox(),
      x = b.x + b.width / 2,
      y = b.y + b.height / 2;
    rec.taps.push({ clip, sel, t: now(), x, y });
    await page.mouse.click(x, y);
  }
  const ready = (page, re) =>
    page.waitForFunction((s) => new RegExp(s).test(document.getElementById("btn-send").textContent), re, { timeout: 60000 });

  /** The agent on the partner page: three payments to make, three answers from the firewall. */
  async function agent() {
    const page = await ctx.newPage();
    await page.goto(live + "partner.html");
    await page.waitForFunction(() => /\d/.test(document.querySelector("#rrows").textContent), null, { timeout: 40000 });
    await page.evaluate(() => {
      const list = document.getElementById("atasks").getBoundingClientRect(),
        run = document.getElementById("agent-run").getBoundingClientRect();
      scrollBy(0, (list.top + run.bottom) / 2 - innerHeight / 2);
    });
    const stop = await film(page, "agent");
    await page.waitForTimeout(900);
    mark("agent");
    await tap(page, "#agent-run", "agent");
    for (const [i, answer] of ["Would pay", "Asks its human", "Refuses"].entries()) {
      await page.waitForFunction(
        ([i, answer]) => document.querySelectorAll("#atasks li")[i]?.querySelector(".ad").textContent.trim() === answer,
        [i, answer],
        { timeout: 40000 },
      );
      mark("agent" + i);
    }
    await page.waitForTimeout(4000);
    await stop();
  }
  const finish = async () => {
    fs.writeFileSync(path.join(out, "rec.json"), JSON.stringify(rec, null, 1));
    console.log(
      Object.entries(rec.clips)
        .map(([k, v]) => `${k}: ${v.length} frames`)
        .join(", ") +
        "\n" +
        rec.tx.join("\n"),
    );
    await browser.close();
  };
  if (only) return agent().then(finish);

  const page = await ctx.newPage();
  await page.goto(live);
  await page.waitForFunction(() => document.getElementById("setup").hidden, null, { timeout: 120000 });
  await ready(page, "now$");
  await page.locator("#btn-send").scrollIntoViewIfNeeded();
  const stop = await film(page, "story");
  await page.waitForTimeout(1500);
  mark("ready");
  await tap(page, "#btn-send", "story");
  await page.waitForSelector("#ofeed .st-instant", { state: "attached", timeout: 60000 });
  mark("paid");
  await page.waitForSelector("#call-answer", { state: "visible", timeout: 30000 });
  mark("ring");
  await page.waitForTimeout(1500);
  await tap(page, "#call-answer", "story");
  mark("answer");
  await page.waitForFunction(() => getComputedStyle(document.getElementById("call-end")).visibility === "visible", null, {
    timeout: 20000,
  });
  mark("lastline");
  await page.waitForTimeout(4500);
  await tap(page, "#call-end", "story");
  await ready(page, "waits");
  await page.waitForTimeout(600); // the app brings its step into view first
  await page.evaluate(() => {
    const b = document.getElementById("btn-send").getBoundingClientRect();
    scrollBy({ top: b.bottom - innerHeight + 60, behavior: "smooth" });
  });
  await page.waitForTimeout(900);
  mark("warned");
  await page.waitForTimeout(3500);
  await tap(page, "#btn-send", "story");
  mark("sent");
  await page.waitForSelector(".hold:not(.done) a.tx", { timeout: 60000 });
  rec.tx.push(await page.locator(".hold:not(.done) a.tx").first().getAttribute("href"));
  mark("paused");
  await page.waitForTimeout(3500);
  await tap(page, "#tab-g", "story");
  await page.waitForSelector("#g-block", { timeout: 30000 });
  mark("alert");
  await page.waitForTimeout(3000);
  await tap(page, "#g-block", "story");
  mark("block");
  await page.waitForSelector("#galert.done", { timeout: 60000 });
  mark("blocked");
  await page.waitForTimeout(5000);
  rec.tx.push(await page.locator("#galert a.tx").first().getAttribute("href"));
  await tap(page, "#g-share", "story");
  await page.waitForSelector("#sharebox:not([hidden]) img", { timeout: 15000 });
  mark("share");
  await page.waitForTimeout(3500);
  const link = await page.locator("#share-url").inputValue();
  await stop();

  const warn = await ctx.newPage(),
    stopWarn = await film(warn, "warn");
  await warn.goto(link);
  await warn.waitForSelector("#wverdict.lv2, #wverdict.lv1", { timeout: 40000 });
  mark("warnpage");
  await warn.waitForTimeout(3500);
  await stopWarn();
  await warn.close();

  const other = await ctx.newPage();
  await other.goto(live + "partner.html?addr=" + (await page.evaluate(() => window.__pause.SCAM)));
  await other.waitForFunction(
    () => document.querySelector("#rrows").children.length > 0 && !/Loading/.test(document.querySelector("#rrows").textContent),
    null,
    { timeout: 40000 },
  );
  await other.evaluate(() => {
    document.getElementById("ex-scam").scrollIntoView({ block: "center" });
    scrollBy(0, 150);
  });
  const stopOther = await film(other, "other");
  await other.waitForTimeout(600);
  mark("other");
  await tap(other, "#ex-pharm", "other");
  await other.waitForSelector("#verdict.on.l0", { timeout: 40000 });
  mark("clear");
  await other.waitForTimeout(2800);
  await tap(other, "#ex-scam", "other");
  await other.waitForSelector("#verdict.on.l2", { timeout: 40000 });
  mark("verdict");
  await other.waitForTimeout(4000);
  await stopOther();

  await agent();
  await finish();
})().catch((e) => {
  console.error("FAILED:", e.message.split("\n")[0]);
  process.exit(1);
});
