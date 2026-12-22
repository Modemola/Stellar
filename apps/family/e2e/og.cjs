// Makes the link-preview pictures (public/og.png, public/og-warning.png).
// Chat apps show these when a link to the app or a shared warning is pasted.
// Run from apps/family with the dev server up: node e2e/og.cjs http://localhost:5200/
// To renew the README's picture (docs/img/block.png) first, from real screens:
//   AS=https://modemola.github.io/Stellar/ SHOTS=/tmp/shots DSF=2 node e2e/story.cjs http://localhost:5201/ 390 844
//   node e2e/og.cjs http://localhost:5200/ /tmp/shots
const { chromium } = require("playwright");
const fs = require("fs");
const base = process.argv[2] || "http://localhost:5200/", shots = process.argv[3];
const uri = (file) => `data:image/png;base64,${fs.readFileSync(file).toString("base64")}`;
(async () => {
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } : undefined;
  const browser = await chromium.launch({ proxy });
  const page = await browser.newPage();
  await page.goto(base + "warn.html");
  const png = await page.evaluate(async () => {
    const F = '"Schibsted Grotesk", system-ui, sans-serif';
    await document.fonts.load(`800 40px ${F}`);
    const W = 1200, H = 630, c = document.createElement("canvas"); c.width = W; c.height = H;
    const x = c.getContext("2d");
    x.fillStyle = "#141311"; x.fillRect(0, 0, W, H);
    const g = x.createRadialGradient(W * 0.9, 80, 0, W * 0.9, 80, 640); g.addColorStop(0, "rgba(210,65,47,.36)"); g.addColorStop(1, "rgba(210,65,47,0)");
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.fillStyle = "#26241f"; x.beginPath(); x.roundRect(72, 64, 64, 64, 18); x.fill();
    x.fillStyle = "#7cc7ff"; x.beginPath(); x.roundRect(92, 80, 9, 32, 4.5); x.roundRect(108, 80, 9, 32, 4.5); x.fill();
    x.fillStyle = "#f2efe9"; x.font = `800 42px ${F}`; x.fillText("Pause", 154, 110);
    x.fillStyle = "#d2412f"; x.beginPath(); x.roundRect(72, 190, 270, 56, 28); x.fill();
    x.fillStyle = "#fff"; x.font = `800 26px ${F}`; x.textBaseline = "middle"; x.fillText("SCAM WARNING", 100, 220); x.textBaseline = "alphabetic";
    x.fillStyle = "#fff"; x.font = `800 66px ${F}`;
    x.fillText("Open it and the network", 72, 330); x.fillText("answers, not the sender.", 72, 404);
    x.fillStyle = "#cfcbc3"; x.font = `500 32px ${F}`;
    x.fillText("A live check on Stellar: one family's block warns every wallet.", 72, 480);
    let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const pts = []; for (let i = 0; i < 22; i++) pts.push({ x: 100 + i * 48 + (rnd() - 0.5) * 20, y: 552 + (rnd() - 0.5) * 34, a: Math.max(0.12, 1 - i / 22) });
    x.lineWidth = 2;
    for (let i = 1; i < pts.length; i++) { x.strokeStyle = `rgba(210,65,47,${pts[i].a * 0.5})`; x.beginPath(); x.moveTo(pts[i - 1].x, pts[i - 1].y); x.lineTo(pts[i].x, pts[i].y); x.stroke(); }
    for (const p of pts) { x.fillStyle = `rgba(210,65,47,${p.a})`; x.beginPath(); x.arc(p.x, p.y, 5 + 4 * p.a, 0, 7); x.fill(); }
    return c.toDataURL("image/png");
  });
  fs.writeFileSync("public/og-warning.png", Buffer.from(png.split(",")[1], "base64"));
  // The README's picture: Tolu's card after the block, and what it shares.
  if (shots) {
    await page.setViewportSize({ width: 1200, height: 700 });
    await page.setContent(`<body style="margin:0;height:700px;background:#efece6;display:flex;align-items:center;justify-content:center;gap:44px">
      <style>img{display:block;box-shadow:0 18px 40px rgba(40,34,24,.2)}</style>
      <img src="${uri(`${shots}/tolu.png`)}" style="width:470px;border-radius:28px">
      <svg width="30" height="30" viewBox="0 0 30 30" fill="none" stroke="#d2412f" stroke-width="4.5"><path d="M0 15h26M15 3l12 12-12 12"/></svg>
      <img src="${uri(`${shots}/390-card.png`)}" style="width:448px;border-radius:24px">`);
    await page.screenshot({ path: "../../docs/img/block.png" });
  }
  // The app's own preview: the real screenshot from the README, cropped to 1200x630.
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.setContent(`<body style="margin:0;background:#efece6"><img src="${uri("../../docs/img/block.png")}" style="display:block;width:1200px;height:630px;object-fit:cover;object-position:center"></body>`);
  await page.screenshot({ path: "public/og.png" });
  await browser.close();
  console.log("wrote public/og.png and public/og-warning.png");
})();
