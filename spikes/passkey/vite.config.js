export default {
  server: { port: 5199, strictPort: true, fs: { allow: ["../.."] } },
  define: { global: "globalThis" },
};
