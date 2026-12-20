const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch({ proxy: { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } });
  const ctx = await b.newContext(); const p = await ctx.newPage();
  p.on("console", m => console.log("[page]", m.text().slice(0, 500)));
  p.on("pageerror", e => console.log("[pageerror]", e.message));
  const cdp = await ctx.newCDPSession(p);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await p.goto("http://localhost:5199/" + (process.argv[2] || ""));
  const t0 = Date.now();
  while (Date.now() - t0 < 300000) {
    const r = await p.evaluate(() => window.__result);
    if (r && /done|failed|error/.test(r.stage)) { console.log("RESULT", JSON.stringify(r).slice(0, 4000)); break; }
    await p.waitForTimeout(1000);
  }
  const { credentials } = await cdp.send("WebAuthn.getCredentials", { authenticatorId });
  console.log("passkeys on virtual authenticator:", credentials.length, "signCount:", credentials.map(c => c.signCount));
  await b.close();
})();
