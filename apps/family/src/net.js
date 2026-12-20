// The network behind the phones: an illustration of wallets that can check
// the shared Pause firewall. It moves only when something real happens on
// chain: Ada's payment is checked (a ping), or Tolu's block flags an account
// (a warning spreads to every wallet). Built once from the layout; motion is
// transform/opacity only, so it runs on the compositor and costs nothing idle.

const NS = "http://www.w3.org/2000/svg";
const motion = !matchMedia("(prefers-reduced-motion: reduce)").matches;

export function createNet(root, avoid) {
  let nodes = [], ripple = null, built = "";

  function build() {
    const box = root.getBoundingClientRect();
    if (box.width < 700 || getComputedStyle(root).display === "none") { root.replaceChildren(); nodes = []; built = ""; return; }
    // Areas to keep clear: text and phones (plus a margin).
    const keep = avoid().map((el) => el.getBoundingClientRect()).filter((r) => r.width)
      .map((r) => ({ l: r.left - box.left - 18, t: r.top - box.top - 18, r: r.right - box.left + 18, b: r.bottom - box.top + 18 }));
    const key = `${Math.round(box.width)}x${Math.round(box.height)}:${keep.map((k) => Math.round(k.l) + "," + Math.round(k.t)).join(";")}`;
    if (key === built) return;
    built = key;
    let seed = 20261229;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const step = 74, pts = [];
    for (let y = step / 2; y < box.height - 10; y += step) {
      for (let x = step / 2; x < box.width - 10; x += step) {
        const px = x + (rnd() - 0.5) * step * 0.8, py = y + (rnd() - 0.5) * step * 0.8;
        if (rnd() < 0.42) continue;
        if (keep.some((k) => px > k.l && px < k.r && py > k.t && py < k.b)) continue;
        pts.push({ x: px, y: py, w: rnd() < 0.28 });
      }
    }
    // Each node links to its two nearest neighbours (short links only).
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("width", box.width); svg.setAttribute("height", box.height);
    const seen = new Set();
    let d = "";
    pts.forEach((p, i) => {
      pts.map((q, j) => [j, (q.x - p.x) ** 2 + (q.y - p.y) ** 2]).filter(([j]) => j !== i)
        .sort((a, b) => a[1] - b[1]).slice(0, 2).forEach(([j, dd]) => {
          const k = i < j ? i + ":" + j : j + ":" + i;
          if (dd > 150 * 150 || seen.has(k)) return;
          seen.add(k);
          d += `M${p.x.toFixed(1)} ${p.y.toFixed(1)}L${pts[j].x.toFixed(1)} ${pts[j].y.toFixed(1)}`;
        });
    });
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
    const frag = document.createDocumentFragment();
    frag.appendChild(svg);
    nodes = pts.map((p) => {
      const n = document.createElement("span");
      n.className = p.w ? "nd w" : "nd";
      n.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px)`;
      n.appendChild(document.createElement("b"));
      frag.appendChild(n);
      return { ...p, el: n.firstChild };
    });
    ripple = document.createElement("span");
    ripple.className = "ripple";
    frag.appendChild(ripple);
    root.replaceChildren(frag);
  }

  function originOf(el) {
    const b = root.getBoundingClientRect(), r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2 - b.left, y: r.top + r.height / 2 - b.top };
  }

  // A ring spreading from `el`, lighting nodes as it reaches them.
  function spread(el, { color, reach = 2000, speed = 0.9, hold = 4200, radius = 700 }) {
    if (!motion || !nodes.length || !el) return;
    const o = originOf(el);
    ripple.style.setProperty("--c", color);
    ripple.animate([
      { transform: `translate(${o.x - radius}px,${o.y - radius}px) scale(.02)`, opacity: 0.9 },
      { transform: `translate(${o.x - radius}px,${o.y - radius}px) scale(1)`, opacity: 0 },
    ], { duration: radius / speed * 1.4, easing: "cubic-bezier(.2,.6,.35,1)" });
    for (const n of nodes) {
      const dist = Math.hypot(n.x - o.x, n.y - o.y);
      if (dist > reach) continue;
      n.el.style.background = color;
      n.el.animate([
        { transform: "scale(.4)", opacity: 0 },
        { transform: `scale(${n.w ? 2.2 : 1.7})`, opacity: 1, offset: 0.08 },
        { transform: "scale(1)", opacity: n.w ? 1 : 0.7, offset: 0.2 },
        { transform: "scale(1)", opacity: n.w ? 1 : 0.7, offset: 0.8 },
        { transform: "scale(1)", opacity: 0 },
      ], { duration: hold, delay: dist / speed, easing: "ease-out" });
    }
  }

  let t;
  const rebuild = () => { clearTimeout(t); t = setTimeout(build, 150); };
  addEventListener("resize", rebuild);
  // Fonts and late layout can move the text: rebuild once things settle.
  document.fonts?.ready.then(rebuild);
  setTimeout(build, 0);

  return {
    rebuild,
    /** Tolu's block flagged an account: the warning reaches every wallet. */
    warn(el) { build(); spread(el, { color: "var(--bad)", speed: 0.75, hold: 5200, radius: 900 }); },
    /** Ada's wallet asked the firewall about a payee. */
    ping(el, level) {
      build();
      spread(el, { color: ["var(--good)", "#e2a400", "var(--bad)"][level] || "var(--hold)", reach: 330, speed: 0.8, hold: 1500, radius: 360 });
    },
  };
}
