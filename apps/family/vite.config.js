import { resolve } from "node:path";

// Phones in use today: iOS Safari 15.4+ and Chrome/Android from 2021 on.
// Lightning CSS lowers newer CSS (light-dark(), color-mix()) for them, and
// esbuild lowers newer JavaScript syntax.
const v = (major, minor = 0) => (major << 16) | (minor << 8);
const css = { safari: v(15, 4), ios_saf: v(15, 4), chrome: v(100), firefox: v(100) };

export default {
  base: "./",
  define: { global: "globalThis" },
  server: { port: 5200, strictPort: true, fs: { allow: ["../.."] } },
  preview: { port: 5201, strictPort: true },
  css: { transformer: "lightningcss", lightningcss: { targets: css } },
  build: {
    target: ["safari15.4", "chrome100", "firefox100"],
    cssMinify: "lightningcss",
    rollupOptions: { input: { main: resolve("index.html"), partner: resolve("partner.html") } },
  },
};
