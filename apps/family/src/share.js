// The share moment: after a block that flags an account, Tolu can share the
// warning. What travels is a link that asks the firewall live when it is
// opened (warn.html), so a forwarded warning can't be faked or go stale,
// plus a picture of it for chats that show images.

import { DANGER_FLAGS, families } from "./chain.js";
import { wholeDollars } from "./format.js";
import FONT from "./fonts/schibsted-grotesk.woff2?url";

const F = '"Pause Card", system-ui, -apple-system, "Segoe UI", sans-serif';
let font;
/** The picture's own copy of the app's font. On a slow first visit the page
 * keeps the phone's font, so that text doesn't jump (font-display: optional),
 * and would for good; the picture goes to other people, so it always gets
 * ours. Start this a little before drawing. */
export const cardFont = () => (font ||= new FontFace("Pause Card", `url("${FONT}")`, { weight: "400 900" }).load().then((f) => { document.fonts.add(f); }, () => { font = null; }));
const W = 1080, H = 1350; // 4:5 portrait: fills a phone chat and most feeds

/** The link a warning travels as. Only the address and the block's hash ride
 * along; the page itself asks the firewall, so nothing else can be spoofed. */
export function warningUrl(addr, hash, base = location.href) {
  const u = new URL("./warn.html", base);
  u.searchParams.set("a", addr);
  if (/^[0-9a-f]{64}$/.test(hash || "")) u.searchParams.set("tx", hash);
  return u.href;
}

/** The address printed on the picture, for typing in. In full: without
 * ".html" it would open on some hosts only. */
export const typedUrl = (url) => { const u = new URL(url); return u.host + u.pathname; };

const short = (a) => a.slice(0, 4) + "…" + a.slice(-4);

/** The words that go with a share. First person: it's the visitor who blocked. */
export function shareText({ amount, scam, flags }, url) {
  const what = scam ? `a ${wholeDollars(amount)} fake-bank scam` : `a ${wholeDollars(amount)} payment the network didn't trust`;
  const mine = flags > 1 ? `joins ${families(flags)}` : "is the first";
  return `I just stopped ${what} in Pause, a Stellar testnet demo. My block ${mine}, and now every wallet that checks the network is warned. Check it live: ${url}`;
}

/** The picture's verdict: the word the warning page itself says when the link
 * is opened. One or two families' blocks are a caution, not yet a danger. */
export const cardWord = (flags) => (flags >= DANGER_FLAGS ? "DANGER" : "CAUTION");

function wrap(x, text, maxW) {
  const words = text.split(" "), lines = [];
  let line = "";
  for (const w of words) {
    const t = line ? line + " " + w : w;
    if (x.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}
// roundRect is newer than iOS 15.4, which the app supports.
function rr(x, px, py, w, h, r) {
  if (x.roundRect) { x.roundRect(px, py, w, h, r); return; }
  x.moveTo(px + r, py); x.arcTo(px + w, py, px + w, py + h, r); x.arcTo(px + w, py + h, px, py + h, r);
  x.arcTo(px, py + h, px, py, r); x.arcTo(px, py, px + w, py, r); x.closePath();
}
function pill(x, px, py, h, text, bg, fg, font) {
  x.font = font;
  const w = x.measureText(text).width + h;
  x.fillStyle = bg; x.beginPath(); rr(x, px, py, w, h, h / 2); x.fill();
  x.fillStyle = fg; x.textBaseline = "middle"; x.fillText(text, px + h / 2, py + h / 2 + 2);
  x.textBaseline = "alphabetic";
  return w;
}

/** Draws the card. Returns the canvas. `name` is a name the app itself knows
 * (never text from a link). */
export async function drawCard({ name, addr, amount, flags, scam, url }) {
  await Promise.race([cardFont(), new Promise((r) => setTimeout(r, 800))]); // later than that: the phone's own font
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const x = c.getContext("2d");
  x.fillStyle = "#141311"; x.fillRect(0, 0, W, H);
  const g = x.createRadialGradient(W * 0.88, 150, 0, W * 0.88, 150, 760);
  g.addColorStop(0, "rgba(210,65,47,.34)"); g.addColorStop(1, "rgba(210,65,47,0)");
  x.fillStyle = g; x.fillRect(0, 0, W, H);

  // Brand.
  x.fillStyle = "#26241f"; x.beginPath(); rr(x, 80, 80, 72, 72, 20); x.fill();
  x.fillStyle = "#7cc7ff"; x.beginPath(); rr(x, 102, 98, 10, 36, 5); rr(x, 120, 98, 10, 36, 5); x.fill();
  x.fillStyle = "#f2efe9"; x.font = `800 46px ${F}`; x.fillText("Pause", 172, 132);
  x.fillStyle = "#a9a59c"; x.font = `600 28px ${F}`; x.textAlign = "right"; x.fillText("Scam warning", W - 80, 128); x.textAlign = "left";

  // The verdict.
  let y = 250;
  const word = cardWord(flags);
  pill(x, 80, y, 64, word, word === "DANGER" ? "#d2412f" : "#a86400", "#fff", `800 32px ${F}`);
  y += 64 + 96;
  x.fillStyle = "#ffffff"; x.font = `800 92px ${F}`;
  for (const l of wrap(x, `Don’t pay ${name ? `“${name}”` : short(addr)}`, W - 160).slice(0, 3)) { x.fillText(l, 80, y); y += 100; }
  y += 6;
  x.fillStyle = "#cfcbc3"; x.font = `500 40px ${F}`;
  for (const l of wrap(x, `Blocked by ${families(flags)} on Stellar. Every wallet that checks the shared firewall is warned.`, W - 160)) { x.fillText(l, 80, y); y += 54; }

  // The spread: a warning travelling from one block out to many wallets,
  // fading with distance. Fills the space between the words and the story.
  const top = y + 30, bottom = H - 330, band = bottom - top;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const src = { x: 110, y: top + band / 2 }, step = 74, rows = Math.max(1, Math.round(band / step)), grid = [];
  for (let r = 0; r < rows; r++) {
    grid.push([]);
    for (let cx = 190; cx < W - 70; cx += step) {
      const p = { x: cx + (rnd() - 0.5) * 44, y: top + (r + 0.5) * (band / rows) + (rnd() - 0.5) * 34, on: rnd() > 0.22 };
      p.a = Math.max(0.1, 1 - Math.hypot(p.x - src.x, p.y - src.y) / (W * 0.95));
      grid[r].push(p);
    }
  }
  const line = (p, q) => { x.strokeStyle = `rgba(210,65,47,${Math.min(p.a, q.a) * 0.5})`; x.beginPath(); x.moveTo(p.x, p.y); x.lineTo(q.x, q.y); x.stroke(); };
  x.lineWidth = 2;
  for (let r = 0; r < rows; r++) for (let i = 0; i < grid[r].length; i++) {
    const p = grid[r][i]; if (!p.on) continue;
    if (i && grid[r][i - 1].on) line(p, grid[r][i - 1]);
    if (r && grid[r - 1][i]?.on && rnd() < 0.6) line(p, grid[r - 1][i]);
  }
  for (const row of grid) if (row[0].on) line({ ...src, a: 1 }, row[0]);
  for (const row of grid) for (const p of row) if (p.on) { x.fillStyle = `rgba(210,65,47,${p.a})`; x.beginPath(); x.arc(p.x, p.y, 5 + 5 * p.a, 0, 7); x.fill(); }
  x.fillStyle = "#d2412f"; x.beginPath(); x.arc(src.x, src.y, 18, 0, 7); x.fill();
  x.strokeStyle = "#d2412f"; x.lineWidth = 4; x.beginPath(); x.arc(src.x, src.y, 30, 0, 7); x.stroke();

  // What happened.
  y = H - 270;
  x.fillStyle = "#f2efe9"; x.font = `700 44px ${F}`;
  x.fillText(scam ? `A ${wholeDollars(amount)} fake-bank scam, stopped.` : `A ${wholeDollars(amount)} payment, stopped.`, 80, y);
  x.fillStyle = "#a9a59c"; x.font = `500 34px ${F}`;
  x.fillText("The money went back to Mum’s vault.", 80, y + 52);

  // Footer: where to check it.
  x.fillStyle = "#2c2a25"; x.fillRect(80, H - 190, W - 160, 2);
  const where = typedUrl(url);
  x.fillStyle = "#a9a59c"; x.font = `500 30px ${F}`; x.fillText("Check it live, the network answers:", 80, H - 128);
  x.fillStyle = "#7cc7ff"; x.font = `700 36px ${F}`; x.fillText(where.length > 44 ? where.slice(0, 43) + "…" : where, 80, H - 80);
  x.fillStyle = "#77736b"; x.font = `500 26px ${F}`; x.textAlign = "right"; x.fillText("Stellar testnet demo", W - 80, H - 128); x.textAlign = "left";
  return c;
}

export const toBlob = (c) => new Promise((r) => c.toBlob(r, "image/png"));
