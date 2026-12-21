// The network behind the phones: an illustration of wallets that can check
// the shared Pause firewall. It moves only when something real happens on
// chain: Ada's payment is checked (a ping), or Tolu's block flags an account
// (a warning spreads to every wallet). Built once from the layout; motion is
// transform/opacity only, so it runs on the compositor and costs nothing idle.

const NS = "http://www.w3.org/2000/svg";
const motion = !matchMedia("(prefers-reduced-motion: reduce)").matches;

/** `opt`: step (grid spacing), minWidth (below it, draw nothing), link (max
 * link length), keep (margin around areas to avoid). */
export function createNet(root, avoid = () => [], opt = {}) {
  const { step = 84, minWidth = 700, link = 150, keep: margin = 18, watch = true } = opt;
  let nodes = [], ripple = null, built = "";

  function build() {
    // A fixed pixel size, set here: content growing elsewhere on the page must
    // not resize (and so repaint) this layer.
    if (opt.fill) { root.style.height = ""; root.style.height = root.parentElement.offsetHeight + "px"; }
    const box = root.getBoundingClientRect();
    if (box.width < minWidth || !box.height || getComputedStyle(root).display === "none") { root.replaceChildren(); nodes = []; built = ""; return; }
    // Areas to keep clear: text and phones (plus a margin).
    const keep = avoid().map((el) => el.getBoundingClientRect()).filter((r) => r.width)
      .map((r) => ({ l: r.left - box.left - margin, t: r.top - box.top - margin, r: r.right - box.left + margin, b: r.bottom - box.top + margin }));
    const key = `${Math.round(box.width)}x${Math.round(box.height)}:${keep.map((k) => Math.round(k.l) + "," + Math.round(k.t)).join(";")}`;
    if (key === built) return;
    built = key;
    let seed = 20261229;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const pts = [], edge = Math.min(10, step / 3);
    for (let y = step / 2; y < box.height - edge; y += step) {
      for (let x = step / 2; x < box.width - edge; x += step) {
        const clamp = (v, hi) => Math.min(hi - 8, Math.max(8, v)); // keep dots inside the edges
        const px = clamp(x + (rnd() - 0.5) * step * 0.8, box.width), py = clamp(y + (rnd() - 0.5) * step * 0.8, box.height);
        if (rnd() < 0.42) continue;
        if (keep.some((k) => px > k.l && px < k.r && py > k.t && py < k.b)) continue;
        pts.push({ x: px, y: py, w: rnd() < 0.28, z: 0.45 + rnd() * 0.55 });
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
          if (dd > link * link || seen.has(k)) return;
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
      if (!p.w) n.style.opacity = p.z.toFixed(2); // depth: some nodes sit further back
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
    if (typeof el.x === "number") return el; // a point inside the root
    const b = root.getBoundingClientRect(), r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2 - b.left, y: r.top + r.height / 2 - b.top };
  }

  // A ring spreading from `el`, lighting nodes as it reaches them.
  // `stay`: lit nodes stay lit (a lasting "warned" state).
  function spread(el, { color, reach = 2000, speed = 0.9, hold = 4200, radius = 700, stay = false }) {
    if (!nodes.length || !el) return;
    if (!motion) {
      if (stay) { root.style.setProperty("--lit", color); for (const n of nodes) n.el.style.opacity = 1; }
      return;
    }
    const o = originOf(el), t0 = performance.now();
    root.style.setProperty("--lit", color); // one style change, not one per dot
    // The ring is drawn small (R px) and scaled on the GPU: no big texture.
    const R = 160, k = radius / R;
    ripple.style.setProperty("--c", color);
    ripple.animate([
      { transform: `translate(${o.x - R}px,${o.y - R}px) scale(.05)`, opacity: 0.9 },
      { transform: `translate(${o.x - R}px,${o.y - R}px) scale(${k})`, opacity: 0 },
    ], { duration: radius / speed * 1.4, easing: "cubic-bezier(.2,.6,.35,1)" });
    // Nearest first, a few per frame: far nodes start later anyway, so the
    // wave looks the same but no single frame does all the work.
    const todo = nodes.map((n) => [n, Math.hypot(n.x - o.x, n.y - o.y)]).filter(([, d]) => d <= reach).sort((a, b) => a[1] - b[1]);
    const batch = () => {
      for (const [n, dist] of todo.splice(0, 8)) light(n, dist);
      if (todo.length) requestAnimationFrame(batch);
    };
    const light = (n, dist) => {
      const a = n.el.animate([
        { transform: "scale(.4)", opacity: 0 },
        { transform: `scale(${n.w ? 2.2 : 1.7})`, opacity: 1, offset: 0.08 },
        { transform: "scale(1)", opacity: n.w ? 1 : 0.7, offset: 0.2 },
        ...(stay ? [{ transform: "scale(1)", opacity: 1 }] : [
          { transform: "scale(1)", opacity: n.w ? 1 : 0.7, offset: 0.8 },
          { transform: "scale(1)", opacity: 0 }]),
      ], { duration: stay ? 900 : hold, delay: Math.max(0, dist / speed - (performance.now() - t0)), easing: "ease-out", fill: stay ? "forwards" : "none" });
      // A lit dot that stays lit becomes a plain style: no animation kept alive.
      if (stay) a.finished.then(() => { a.commitStyles(); a.cancel(); }).catch(() => {});
    };
    batch();
  }

  let t;
  // Build when the browser is idle: never in the middle of an animation.
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 200));
  const rebuild = () => { clearTimeout(t); t = setTimeout(() => idle(build, { timeout: 1500 }), 150); };
  if (watch) {
    addEventListener("resize", rebuild);
    // Fonts and late layout can move the text: rebuild once things settle.
    document.fonts?.ready.then(rebuild);
    setTimeout(build, 0);
  }

  return {
    rebuild,
    /** Tolu's block flagged an account: the warning reaches every wallet. */
    // Each lit dot is a GPU layer while it glows: keep the glow short and the
    // reach bounded so only a modest number glow at once.
    warn(el, o = {}) { if (!nodes.length) build(); spread(el, { color: "var(--bad)", speed: 0.75, hold: 2600, radius: 900, reach: 1200, ...o }); },
    /** Ada's wallet asked the firewall about a payee. */
    ping(el, level) {
      if (!nodes.length) return;
      spread(el, { color: ["var(--good)", "#e2a400", "var(--bad)"][level] || "var(--hold)", reach: 330, speed: 0.8, hold: 1500, radius: 360 });
    },
  };
}
