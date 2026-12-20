import { resolve } from "node:path";

export default {
  base: "./",
  define: { global: "globalThis" },
  server: { port: 5200, strictPort: true, fs: { allow: ["../.."] } },
  preview: { port: 5201, strictPort: true },
  build: {
    target: "es2022",
    rollupOptions: { input: { main: resolve("index.html"), partner: resolve("partner.html") } },
  },
};
