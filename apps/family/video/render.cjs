// Edits what record.cjs filmed into the finished, silent film (docs/video.md).
//   node video/render.cjs <folder>                    writes <folder>/pause.mp4
//   node video/render.cjs <folder> 0 4.9 8.4 …        only pictures of those seconds
const { chromium } = require("playwright");
const { spawnSync } = require("child_process");
const fs = require("fs"), os = require("os"), path = require("path"), { pathToFileURL } = require("url");
const out = path.resolve(process.argv[2] || "."), only = process.argv.slice(3).map(Number), FPS = 30;

(async () => {
  const rec = JSON.parse(fs.readFileSync(path.join(out, "rec.json"), "utf8")), dir = path.join(out, only.length ? "stills" : "film");
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir);
  const browser = await chromium.launch();
  const table = async () => {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    page.on("pageerror", (e) => { console.error(e.message); process.exit(1); });
    await page.goto(pathToFileURL(path.join(__dirname, "stage.html")).href);
    return [page, await page.evaluate(([r, b]) => load(r, b), [rec, pathToFileURL(out).href + "/"])];
  };
  const [first, end] = await table(), times = only.length ? only : Array.from({ length: Math.round(end * FPS) }, (_, i) => i / FPS);
  const pages = [first]; while (pages.length < (only.length ? 1 : Math.max(1, os.cpus().length - 1))) pages.push((await table())[0]);
  const done = new Map(); let n = 0;
  await Promise.all(pages.map(async (page) => {
    for (let i = n++; i < times.length; i = n++) {
      const file = path.join(dir, only.length ? `${times[i]}.jpg` : `${String(i).padStart(5, "0")}.jpg`), look = await page.evaluate((t) => draw(t), times[i]);
      if (done.has(look)) { fs.copyFileSync(done.get(look), file); continue; } // nothing moved
      await page.screenshot({ path: file, type: "jpeg", quality: 95 });
      done.set(look, file);
    }
  }));
  await browser.close();
  if (only.length) return console.log(`${times.length} pictures in ${dir}`);
  const mp4 = path.join(out, "pause.mp4");
  const r = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", path.join(dir, "%05d.jpg"), "-c:v", "libx264", "-preset", "medium", "-crf", "22", "-x264-params", "aq-mode=3", "-color_range", "tv", "-vf", "scale=in_range=pc:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709:flags=bicubic+accurate_rnd+full_chroma_int,format=yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", mp4], { stdio: "inherit" });
  if (r.status) process.exit(1);
  console.log(`${mp4}: ${end} s, ${(fs.statSync(mp4).size / 1e6).toFixed(1)} MB`);
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
