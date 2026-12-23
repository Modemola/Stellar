// The whole story in WebKit, the engine Safari is built on, driven with real
// clicks through the standard WebDriver protocol. A Linux build of WebKit:
// close to an iPhone, not the same as one (no Face ID, no iOS share sheet).
//   sudo apt install webkit2gtk-driver xvfb
//   npm run build && node e2e/webkit.cjs [width] [height]
//   SHOTS=folder saves a picture of every step.
// It serves dist/ itself and carries the page's testnet requests through Node,
// so it also works behind a proxy (NODE_USE_ENV_PROXY=1).
const { spawn } = require("child_process"), fs = require("fs"), http = require("http"), path = require("path");
const W = +(process.argv[2] || 390), H = +(process.argv[3] || 844), narrow = W < 760, shots = process.env.SHOTS;
const dist = path.join(__dirname, "../dist"), BROWSER = process.env.MINIBROWSER || `/usr/lib/${process.arch === "arm64" ? "aarch64" : "x86_64"}-linux-gnu/webkit2gtk-4.1/MiniBrowser`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
if (!fs.existsSync(path.join(dist, "index.html"))) { console.error("FAILED: no build to test. Run: npm run build"); process.exit(1); }
if (!fs.existsSync(BROWSER)) { console.error("FAILED: WebKit isn't here. Run: sudo apt install webkit2gtk-driver xvfb"); process.exit(1); }
const running = [];
const start = (cmd, args, env) => { const p = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: "ignore" }); p.on("error", (e) => { console.error(`FAILED: ${cmd}: ${e.message}`); process.exit(1); }); running.push(p); };
process.on("exit", () => running.reverse().forEach((p) => p.kill()));

// Runs in the page before the app: sends its testnet requests to our server,
// and keeps every script error for the end.
const inPage = () => {
  const real = window.fetch, errors = (window.__errors = []);
  window.fetch = (to, o) => { const u = String(to.url ?? to); return /^https:\/\/(soroban-testnet|friendbot)\.stellar\.org\//.test(u) ? real("/testnet?url=" + encodeURIComponent(u), o) : real(to, o); };
  addEventListener("error", (e) => errors.push(e.message));
  addEventListener("unhandledrejection", (e) => errors.push(String(e.reason?.message ?? e.reason)));
  const log = console.error; console.error = (...a) => { errors.push(a.join(" ")); log(...a); };
};

const types = { html: "text/html", js: "text/javascript", css: "text/css", png: "image/png", svg: "image/svg+xml", woff2: "font/woff2" };
const site = http.createServer(async (q, r) => {
  const u = new URL(q.url, "http://localhost");
  if (u.pathname === "/testnet") {
    const to = new URL(u.searchParams.get("url")), body = [];
    if (!/^(soroban-testnet|friendbot)\.stellar\.org$/.test(to.host)) return r.writeHead(403).end();
    for await (const part of q) body.push(part);
    try {
      const a = await fetch(to, { method: q.method, headers: { "content-type": "application/json" }, body: body.length ? Buffer.concat(body) : undefined });
      r.writeHead(a.status, { "content-type": "application/json" }).end(Buffer.from(await a.arrayBuffer()));
    } catch (e) { r.writeHead(502).end(String(e.cause?.message ?? e)); }
    return;
  }
  const file = path.join(dist, u.pathname === "/" ? "index.html" : path.normalize(u.pathname));
  if (!fs.existsSync(file)) return r.writeHead(404).end();
  let b = fs.readFileSync(file);
  if (file.endsWith(".html")) b = String(b).replace("connect-src ", "connect-src 'self' ").replace("<head>", `<head><script>(${inPage})()</script>`);
  r.writeHead(200, { "content-type": types[path.extname(file).slice(1)] ?? "application/octet-stream" }).end(b);
});

(async () => {
  const listen = (s) => new Promise((ok) => s.listen(0, "127.0.0.1", () => ok(s.address().port)));
  const url = `http://localhost:${await listen(site)}/`;
  const spare = http.createServer(), port = await listen(spare); await new Promise((ok) => spare.close(ok));
  const display = `:${90 + (process.pid % 900)}`;
  start("Xvfb", [display, "-screen", "0", "1600x1400x24"]);
  await wait(800);
  start("WebKitWebDriver", [`--port=${port}`], { DISPLAY: display, GDK_BACKEND: "x11", WEBKIT_DISABLE_DMABUF_RENDERER: "1", LIBGL_ALWAYS_SOFTWARE: "1" });
  await wait(1200);

  const ask = (method, where, body) => new Promise((ok, no) => {
    const r = http.request({ host: "127.0.0.1", port, method, path: where, headers: { "content-type": "application/json" } }, (a) => {
      let s = ""; a.on("data", (d) => (s += d));
      a.on("end", () => { const { value } = JSON.parse(s); a.statusCode === 200 ? ok(value) : no(new Error(`${value.error}: ${value.message}`)); });
    });
    r.on("error", no); r.end(method === "POST" ? JSON.stringify(body ?? {}) : undefined);
  });
  const { sessionId, capabilities } = await ask("POST", "/session", { capabilities: { alwaysMatch: { "webkitgtk:browserOptions": { binary: BROWSER, args: ["--automation", "--javascript-can-open-windows-automatically=true"] } } } });
  const S = `/session/${sessionId}`, t0 = Date.now();
  const js = (script, ...args) => ask("POST", `${S}/execute/sync`, { script, args });
  const go = (to) => ask("POST", `${S}/url`, { url: to });
  const mark = (s) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s  ${s}`);
  const text = (q) => js("return document.querySelector(arguments[0]).textContent.replace(/\\s+/g, ' ').trim()", q);
  const shot = async (n) => { if (shots) fs.writeFileSync(`${shots}/webkit-${W}-${n}.png`, Buffer.from(await ask("GET", `${S}/screenshot`), "base64")); };
  const until = async (what, script, ms = 30000, ...args) => {
    for (const end = Date.now() + ms; ; await wait(200)) { if (await js(script, ...args).catch(() => false)) return; if (Date.now() > end) throw new Error("timed out: " + what); }
  };
  const seen = (what, q, ms) => until(what, "const e = document.querySelector(arguments[0]); return !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility === 'visible'", ms, q);
  // A button can still be sliding into place: try for a moment, as a person would.
  const click = async (q) => {
    for (let i = 0; ; i++) try {
      const [id] = Object.values(await ask("POST", `${S}/element`, { using: "css selector", value: q }));
      return await ask("POST", `${S}/element/${id}/click`);
    } catch (e) { if (i > 9) throw new Error(`${q}: ${e.message}`); await wait(300); }
  };
  const failures = [];
  const noErrors = async (page) => { const e = await js("return window.__errors"); if (e.length) failures.push(`${page}: ${e.join(" | ")}`); };
  const fits = async (page) => { const [need, have] = await js("return [document.documentElement.scrollWidth, innerWidth]"); if (need > have) failures.push(`${page}: ${need} px wide on a ${have} px screen`); };

  try {
    // The toolbar keeps a window at least 447 px wide; one opened without it
    // can be as narrow as a phone.
    await go("about:blank"); const [first] = await ask("GET", `${S}/window/handles`);
    await js("window.open(arguments[0], 'phone', `toolbar=no,location=no,menubar=no,width=${arguments[1]},height=${arguments[2]}`)", url, W, H);
    await wait(1500);
    const handle = (await ask("GET", `${S}/window/handles`)).find((h) => h !== first);
    await ask("POST", `${S}/window`, { handle });
    const width = await js("return innerWidth"); if (width !== W) throw new Error(`the window is ${width} px wide, not ${W}`);
    mark(`WebKit ${capabilities.browserVersion}, ${await js("return innerWidth + 'x' + innerHeight")}`);
    await until("set-up", "return document.getElementById('setup').hidden", 120000);
    mark("set-up done: " + (await text("#bal"))); await fits("Ada"); await shot("1ready");
    await click("#pay-pharm"); await click("#amt-30");
    await until("the pharmacy's verdict", "return /now$/.test(document.getElementById('btn-send').textContent)");
    await click("#btn-send"); await seen("the pharmacy's payment", "#ofeed .st-instant", 60000);
    mark("pharmacy paid (instant)");
    await seen("the call", "#call-answer"); await shot("2ring"); await click("#call-answer");
    await seen("the end of the call", "#call-end"); await shot("2talk"); await click("#call-end");
    await until("the scam's verdict", "return /waits/.test(document.getElementById('btn-send').textContent)");
    mark("verdict for scam: " + (await text("#btn-send"))); await shot("3warn");
    await click("#btn-send"); await seen("the pause", ".hold:not(.done) a.tx", 60000);
    mark("paused on the ledger"); await wait(1200); await shot("4paused");
    if (narrow) await click("#tab-g");
    await seen("Tolu's alert", "#g-block"); await wait(800); await fits("Tolu"); await shot("5alert");
    await click("#g-block"); await until("the block", "return !!document.querySelector('#galert.done')", 60000);
    mark("blocked: " + (await text("#galert")).slice(0, 110)); await wait(3500); await shot("6blocked");
    await click("#g-share"); await until("the share picture", "return document.querySelector('#sharebox:not([hidden]) img')?.naturalWidth === 1080");
    mark("share panel, picture drawn"); await fits("share"); await shot("7share");
    const link = await js("return document.getElementById('share-url').value"), left = await text("#bal");
    await noErrors("app");
    await go(link); await seen("the warning page's verdict", "#wverdict.lv2, #wverdict.lv1", 40000);
    mark("warning link opens: " + (await text("#whead"))); await wait(1200); await fits("warning page"); await shot("8warn"); await noErrors("warning page");
    await go(url + "partner.html"); await wait(4000); await fits("partner page"); await shot("9partner"); await noErrors("partner page");
    await go(url); await until("coming back", "return document.getElementById('setup').hidden && document.getElementById('bal').textContent === arguments[0]", 40000, left);
    mark("comes back later: " + left); await noErrors("coming back");
  } catch (e) { failures.push(e.message, ...(await js("return window.__errors").catch(() => []))); await shot("failed").catch(() => {}); }
  await ask("DELETE", S).catch(() => {});
  console.log(failures.length ? "FAIL: " + failures.join("\n") : "PASS: the whole story in WebKit, no script errors, nothing wider than the screen");
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
