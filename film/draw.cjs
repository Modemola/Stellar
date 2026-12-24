// Draws the film, one browser for each processor core. Everything on screen is
// a function of time, so frames can be drawn in any order, and a run that was
// stopped goes on where it was.
//   node draw.cjs still 6.3 24 57      pictures of those seconds, in out/
//   node draw.cjs film                 all 3,780 frames, then picture.mp4 (about an hour)
const { chromium } = require("playwright");
const { spawnSync } = require("child_process");
const fs = require("fs"),
  http = require("http"),
  os = require("os"),
  path = require("path");

const FPS = 60,
  SECONDS = 63,
  WIDTH = 1920,
  HEIGHT = 1080;
const TYPES = {
  ".js": "text/javascript",
  ".html": "text/html",
  ".json": "application/json",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};
const APP = path.join(__dirname, "../apps/family"); // the film uses the app's own font
const [mode, ...seconds] = process.argv.slice(2);
if (mode !== "film" && !(mode === "still" && seconds.length)) throw new Error("usage: node draw.cjs film | still <second>…");

const server = http.createServer((req, res) => {
  const url = path.normalize(decodeURIComponent(req.url.split("?")[0]));
  const file = url.startsWith("/fonts/") ? path.join(APP, "src", url) : path.join(__dirname, url);
  fs.readFile(file, (err, data) => {
    res.writeHead(err ? 404 : 200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
    res.end(data);
  });
});

/** A browser with the film loaded; without a graphics card it draws on the processor. */
async function open(url) {
  const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT } });
  let failed;
  page.on("pageerror", (e) => (failed = e));
  page.on("console", (m) => /Shader Error/.test(m.text()) && (failed = new Error(m.text().slice(0, 1500))));
  await page.goto(url);
  await page.waitForFunction(() => window.ready);
  await page.evaluate(([w, h]) => load(w, h), [WIDTH, HEIGHT]);
  return async (t, file) => {
    await page.evaluate((t) => draw(t), t);
    if (failed) throw failed;
    await page.screenshot({ path: file + ".part", type: "jpeg", quality: 97 });
    fs.renameSync(file + ".part", file); // a stopped run never leaves half a picture
  };
}

(async () => {
  await new Promise((done) => server.listen(0, "localhost", done));
  const url = `http://localhost:${server.address().port}/film.html`,
    dir = path.join(__dirname, mode === "film" ? "frames" : "out");
  fs.mkdirSync(dir, { recursive: true });
  const all =
    mode === "film" ? Array.from({ length: FPS * SECONDS }, (_, i) => [i / FPS, String(i).padStart(5, "0")]) : seconds.map((t) => [+t, t]);
  const todo = all.map(([t, name]) => [t, path.join(dir, name + ".jpg")]).filter(([, file]) => mode === "still" || !fs.existsSync(file));
  const total = todo.length;
  await Promise.all(
    Array.from({ length: Math.min(os.cpus().length, total) }, async () => {
      const shoot = await open(url);
      for (let next; (next = todo.shift());) {
        await shoot(...next);
        if (mode === "still") console.log(next[1]);
        else if (todo.length % 60 === 0) console.log(`${total - todo.length} of ${total}`);
      }
    }),
  );
  if (mode === "film") {
    // The colours are converted by hand: a player reads HD video as bt709, a JPEG is bt601.
    const colours =
      "scale=in_range=pc:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709:flags=bicubic+accurate_rnd+full_chroma_int,format=yuv420p";
    const { status } = spawnSync(
      "ffmpeg",
      [
        "-y",
        "-loglevel",
        "error",
        "-framerate",
        String(FPS),
        "-i",
        path.join(dir, "%05d.jpg"),
        "-vf",
        colours,
        "-c:v",
        "libx264",
        "-preset",
        "slow",
        "-crf",
        "28",
        "-maxrate",
        "6000k",
        "-bufsize",
        "12000k",
        // no more than level 4.2, so that older phones can play it
        "-level",
        "4.2",
        "-refs",
        "4",
        "-x264-params",
        // more care for the dark scenes, where a soft glow turns blocky first
        "aq-mode=3:aq-strength=1.1:zones=0,584,b=1.3/1449,2299,b=1.7/3045,3170,b=1.5/3180,3420,b=0.75",
        "-colorspace",
        "bt709",
        "-color_primaries",
        "bt709",
        "-color_trc",
        "bt709",
        "-color_range",
        "tv",
        "picture.mp4",
      ],
      { cwd: __dirname, stdio: "inherit" },
    );
    if (status) throw new Error("ffmpeg failed");
  }
  process.exit(0);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
