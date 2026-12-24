// The picture Tolu shares, drawn by the app's own code for the filmed payment.
//   (cd ../apps/family && npx vite --port 5202)      in another terminal
//   node card.cjs                                    writes card.png
const { chromium } = require("playwright");
const fs = require("fs"),
  path = require("path");
const { payees } = require("../deployments/testnet.json");

(async () => {
  const browser = await chromium.launch(),
    page = await browser.newPage();
  await page.goto("http://localhost:5202/warn.html");
  const png = await page.evaluate(async (addr) => {
    const { cardFont, drawCard } = await import("/src/share.js");
    await cardFont();
    const url = "https://stellar-pause.vercel.app/warn.html";
    return (await drawCard({ name: "Bank Security Team", addr, amount: 900, flags: 32, scam: true, url })).toDataURL("image/png");
  }, payees.scam.address);
  fs.writeFileSync(path.join(__dirname, "card.png"), Buffer.from(png.split(",")[1], "base64"));
  await browser.close();
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
