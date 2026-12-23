import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { transformWithEsbuild } from "vite";

// Phones in use today: iOS Safari 15.4+ and Chrome/Android from 2021 on.
// Lightning CSS lowers newer CSS (light-dark(), color-mix()) for them, and
// esbuild lowers newer JavaScript syntax.
const v = (major, minor = 0) => (major << 16) | (minor << 8);
const css = { safari: v(15, 4), ios_saf: v(15, 4), chrome: v(100), firefox: v(100) };

// What the built pages may load and talk to. Only the app's own files, and
// only the testnet RPC and Friendbot over the network, so even injected code
// couldn't load more script or send anything elsewhere. Build only: the dev
// server needs its own live-reload socket.
const policy = (inline) => [
  "default-src 'none'", `script-src 'self' 'sha256-${createHash("sha256").update(inline).digest("base64")}'`, "style-src 'self' 'unsafe-inline'", "style-src-elem 'self'",
  "style-src-attr 'unsafe-inline'", "font-src 'self'", "img-src 'self' data: blob:",
  "connect-src https://soroban-testnet.stellar.org https://friendbot.stellar.org",
  "base-uri 'none'", "form-action 'none'", "object-src 'none'",
].join("; ");
const csp = {
  name: "csp", apply: "build",
  // The one inline script is src/boot.js, allowed by its hash.
  async transformIndexHtml(html) {
    const boot = (await transformWithEsbuild(readFileSync(resolve("src/boot.js"), "utf8"), "boot.js", { minify: true, target: "safari15" })).code.trim();
    return html.replace("<meta charset=\"utf-8\">", () => `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${policy(boot)}">\n<meta name="referrer" content="no-referrer">\n<script>${boot}</script>`);
  },
};

// The bundled font (SIL Open Font License 1.1) must travel with its licence,
// so the built site carries it next to the font.
const fontLicence = {
  name: "font-licence", apply: "build",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "assets/schibsted-grotesk-OFL.txt", source: readFileSync(resolve("src/fonts/OFL.txt")) });
  },
};

export default {
  plugins: [csp, fontLicence],
  base: "./",
  define: { global: "globalThis" },
  // (Only these two folders: the repo's root also holds .stellar/, with keys.)
  server: { port: 5200, strictPort: true, fs: { allow: [".", "../../deployments"] } },
  preview: { port: 5201, strictPort: true },
  css: { transformer: "lightningcss", lightningcss: { targets: css } },
  build: {
    target: ["safari15.4", "chrome100", "firefox100"],
    cssMinify: "lightningcss",
    chunkSizeWarningLimit: 700, // the Stellar SDK: about 145 kB over the network
    rollupOptions: { input: { main: resolve("index.html"), partner: resolve("partner.html"), warn: resolve("warn.html") } },
  },
};
