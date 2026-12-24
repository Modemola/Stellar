// The film after the opening: the name, a normal day, inside the contract, a
// warning that can't be faked, the share, another wallet, the whole network.
import * as T from "three";
import { C, G, col, glow, solid } from "./look.js";
import {
  AGENT,
  BAR,
  BX,
  ORB,
  S,
  V3,
  ZC,
  add,
  bump,
  clamp,
  clock,
  field,
  halo,
  inC,
  kick,
  label,
  letters,
  light,
  mesh,
  mix,
  outC,
  outQ,
  path,
  phone,
  prog,
  prop,
  px,
  settle,
  sheet,
  slab,
  smooth,
  smoother,
  touch,
} from "./kit.js";

/** When things happen. sound.py places the voices with the same numbers. */
export const N = {
  name: 11.4,
  say: 11.55,
  drop: 15.72,
  land: 15.96,
  send: 16.75,
  gate: 17.5,
  arrive: 18.22,
  give: 18.65,
  dive: 20.7,
  in: 21.15,
  ask: 22.55,
  reach: 23.55,
  s1: 24.75,
  s2: 25.25,
  s3: 25.75,
  danger: 26.75,
  off: 28.25,
  real: 31.54,
  blocked: 32.95,
  family: 33.5,
  stake: 34.11,
  fly: 34.95,
  lock: 35.25,
  tolu: 35.85,
  share: 37.25,
  chat: 38.75,
  open: 39.25,
  other: 42.78,
  ask1: 44.55,
  bars: 44.75,
  clear: 45.25,
  ask2: 47.2,
  stop: 47.75,
  out: 49.75,
  flat: 52.45,
  solid: 54.25,
  link: 54.95,
  play: 55.35,
  end: 60,
};
/** The agent has five seconds of its own, in film time: everything else holds still for it (WAITS in kit.js). */
const A = AGENT.from,
  R = { shot: A - 0.3, land: A + 0.72, tap: A + 1.25, a1: A + 1.6, a2: A + 2.1, no: A + 2.75, done: A + 4.75 };
const LX = BX,
  LY = 5.0,
  PHX = BX + 5.9,
  X6 = 400,
  X8 = X6 + 44,
  XF = X8 + 3.6,
  ZL = 3; // where each part stands
const W = (hex, o = {}, d) => solid({ color: hex, rough: 0.3, ...o }, d);
const text = (x, s, px, py, font, fill, align = "left") => {
  x.font = font;
  x.fillStyle = fill;
  x.textAlign = align;
  x.textBaseline = "middle";
  x.fillText(s, px, py);
};
const seeded = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;

export function buildRest(card) {
  // The name.
  S.tile = prop(mesh(slab(8.2, 8.2, 2.5, 0.9, 0.12, 16), W("#0b0a09", { rough: 0.22, rim: "#7cc7ff", rimK: 0.05, fres: 3 }, { NOFOG: 1 })));
  S.name = prop(letters("Pause", 5.1, { mat: W("#0b0a09", { rough: 0.26 }, { NOFOG: 1 }), depth: 1.0, left: true, ls: -0.012 }));

  // An everyday payment, and where it goes.
  S.m30 = prop(letters("$30", 1.75, { mat: S.gold, depth: 0.45, ls: -0.02 }));
  S.m30.userData.l.forEach((h) => h.children[0].geometry.translate(0, -1.75 * 0.36, 0));
  const k = new T.Shape(),
    a = 0.62,
    b = 1.75;
  [
    [-a, b],
    [a, b],
    [a, a],
    [b, a],
    [b, -a],
    [a, -a],
    [a, -b],
    [-a, -b],
    [-a, -a],
    [-b, -a],
    [-b, a],
    [-a, a],
  ].forEach(([x, y], i) => (i ? k.lineTo(x, y) : k.moveTo(x, y)));
  const cg = new T.ExtrudeGeometry(k, { depth: 0.7, bevelEnabled: true, bevelThickness: 0.14, bevelSize: 0.14, bevelSegments: 6 });
  cg.translate(0, 0, -0.35);
  S.cross = prop(mesh(cg, W("#14a266", { rough: 0.24, glow: "#16c07a", glowK: 0.12, rim: "#b8ffe0", rimK: 0.12, fres: 3 })));
  S.rips = Array.from({ length: 4 }, () => {
    const m = prop(
      mesh(
        new T.PlaneGeometry(2, 2),
        glow(
          "float d = (r - uT) * uW; float a = exp(-d * d) * (1.0 - smoothstep(0.7, 1.0, r)); gl_FragColor = vec4(uC, a * uK);",
          { uW: { value: 30 } },
          { blending: T.NormalBlending },
        ),
      ),
    );
    m.rotation.x = -Math.PI / 2;
    m.userData.noShadow = true;
    return m;
  });
  const disc = new T.CylinderGeometry(0.42, 0.42, 0.13, 40);
  disc.rotateX(Math.PI / 2);
  const coin = solid({
    color: "#f0ae2c",
    rough: 0.42,
    metal: 0.4,
    shine: 4,
    rim: "#ffe2a0",
    rimK: 0.25,
    fres: 2.4,
    glow: "#e08a12",
    glowK: 0.16,
  });
  const edge = new T.TorusGeometry(0.385, 0.075, 10, 40);
  S.coins = Array.from({ length: 36 }, () => {
    const c = prop(mesh(disc, coin));
    mesh(edge, coin, c);
    return c;
  });

  // Inside: other wallets in the dark, the wires between them, the contract.
  const rnd = seeded(77),
    I = [],
    J = [],
    wg = slab(1.36, 2.0, 0.26, 0.1, 0.035, 4);
  wg.translate(0, 1.0, 0);
  for (let i = -9; i <= 6; i++)
    for (let z = -34; z < 92; z += 4.2) {
      const x = i * 3.3 + (rnd() - 0.5) * 0.8,
        zz = z + (rnd() - 0.5) * 1.2;
      if (Math.abs(x) < 6.2 && zz > -10) continue;
      if (Math.abs(x) < 15 && zz > -9 && zz < 26) continue;
      if (Math.abs(x) < 7 && zz > -18) continue;
      if (x > 6 && zz > -5 && zz < 24) continue;
      I.push(X6 + x, zz, (rnd() - 0.5) * 0.3, rnd());
      J.push(0.95 + rnd() * 0.25, 1);
    }
  S.side = field(I, J, wg);
  S.wires = Array.from({ length: 15 }, (_, i) => {
    const m = prop(
      mesh(
        new T.PlaneGeometry(1, 1),
        glow(
          "float y = vUv.y * 0.5 + 0.5, x = vUv.x; float q = fract(y * uN - uT); float p = uN > 0.5 ? pow(q, 9.0) + 0.0 : exp(-pow((y - uT) * uL, 2.0)) ; float a = exp(-x * x * 26.0) * (0.10 + p) + exp(-x * x * 5.0) * 0.28 * p; gl_FragColor = vec4(uC, min(a * uK, 1.0) * smoothstep(0.0, 0.03, y) * smoothstep(1.0, 0.97, y));",
          { uN: { value: 0 }, uL: { value: 14 } },
          { blending: T.NormalBlending },
        ),
      ),
    );
    m.userData.noShadow = true;
    return m;
  });
  S.ctr = prop(new T.Group());
  const face = mesh(slab(8.6, 8.6, 2.5, 0.9, 0.12, 16), W("#101114", { rough: 0.26, rim: "#4aa8ff", rimK: 0.22, fres: 2.6 }), S.ctr);
  S.ctrm = W(C.blue, { rough: 0.22, glow: "#3fa4ff", glowK: 0.5, rim: "#aedcff", rimK: 0.28, fres: 2.6 });
  S.ctrb = [-1, 1].map((s) => {
    const m = mesh(BAR, S.ctrm, S.ctr);
    m.scale.setScalar(0.66);
    m.position.set(s * 0.95, -2.375 * 0.66 + 0.35, 0.72);
    return m;
  });
  S.plate = add(
    label(5.4, 0.95, (x, w, h) => {
      text(x, "Pause firewall contract", w / 2, h * 0.28, "700 74px SG", "#dfe9f5", "center");
      text(x, "CA75…ONLJ · Stellar testnet", w / 2, h * 0.74, "500 56px SG", "#8fa6bd", "center");
    }),
    S.ctr,
  );
  S.plate.position.set(0, -2.15, 0.6);
  // Every real block is a red mark in the ring around it. One place is still open.
  const seal = new T.SphereGeometry(0.34, 28, 20);
  seal.scale(1, 1, 0.6);
  S.sealm = W("#c4200f", { rough: 0.3, glow: "#ff2410", glowK: 0.55, rim: "#ff9a84", rimK: 0.3 });
  S.ring = Array.from({ length: 18 }, (_, i) => {
    const q = Math.PI * 2 * (i / 18) + (Math.PI / 18) * 3,
      m = mesh(seal, S.sealm, S.ctr);
    m.position.set(Math.cos(q) * 3.45, Math.sin(q) * 3.45, 0.66);
    m.userData.open = i === 0;
    if (!i) {
      m.visible = false;
      S.sock = m.position.clone();
    }
    return m;
  });
  S.sockm = W("#0a1a2a", { rough: 0.3, glow: "#4aa8ff", glowK: 1.4 });
  S.sockr = mesh(new T.TorusGeometry(0.42, 0.055, 12, 48), S.sockm, S.ctr);
  S.sockr.position.copy(S.sock);
  S.sockr.position.z = 0.62;
  S.ask = prop(new T.Group());
  mesh(
    slab(4.6, 1.9, 0.4, 0.2, 0.05, 8),
    W("#12283f", { rough: 0.3, glow: "#1d5f9e", glowK: 0.1, rim: "#7cc7ff", rimK: 0.35, fres: 2.4 }),
    S.ask,
  );
  const q = label(4.6, 1.9, (x, w, h) => {
    text(x, "Safe to pay?", w / 2, h * 0.38, "800 128px SG", "#ffffff", "center");
    text(x, "GC42…JGNG  ·  $900", w / 2, h * 0.74, "500 70px SG", "#a9d6ff", "center");
  });
  S.ask.add(q);
  q.position.z = 0.165;
  S.askl = halo("#4aa8ff", 0, 9);
  prop(S.askl);
  S.dm = W("#c4200f", { rough: 0.2, glow: "#ff2410", glowK: 0.16, rim: "#ff9a84", rimK: 0.3, fres: 2.4 }, { GRAD: 1 });
  S.danger = prop(letters("DANGER", 3.3, { mat: S.dm, depth: 1.0, ls: -0.01 }));
  S.signs = [
    ["Blocked by 32+ families", "on Stellar in the last 30 days"],
    ["Fewer than 3 established", "families have paid this account"],
    ["Unusual for Ada:", "46% of her balance"],
  ].map((l) => {
    const s = prop(new T.Group());
    mesh(slab(5.9, 2.25, 0.42, 0.22, 0.05, 8), W("#201716", { rough: 0.32, rim: "#ff6a50", rimK: 0.16, fres: 3 }), s);
    const p = label(5.9, 2.25, (x) => {
      x.fillStyle = "#e23b28";
      x.beginPath();
      x.arc(92, 225, 46, 0, 7);
      x.fill();
      text(x, "!", 92, 229, "800 66px SG", "#fff", "center");
      text(x, l[0], 168, 178, "800 72px SG", "#fff");
      text(x, l[1], 168, 274, "500 60px SG", "#ffc9bf");
    });
    s.add(p);
    p.position.z = 0.175;
    return s;
  });
  S.iglow = prop(halo(C.hot, 0.5, 34));
  S.cglow = prop(halo("#4aa8ff", 0.5, 26));

  // Fake warnings, and what a real one is made of.
  const fk = new T.SphereGeometry(0.74, 32, 24);
  fk.scale(1, 1, 0.62);
  S.fakes = Array.from({ length: 9 }, () => {
    const m = prop(mesh(fk, W("#a8382a", { rough: 0.5, glow: "#ff2410", glowK: 0.1 })));
    const b = label(1.2, 1.2, (x, w, h) => text(x, "!", w / 2, h / 2 + 6, "800 200px SG", "#fff", "center"));
    b.position.z = 0.47;
    m.add(b);
    m.userData.b = b;
    return m;
  });
  S.hits = S.fakes.map(() =>
    prop(
      halo(
        "#7cc7ff",
        0,
        6,
        "float d = r - uT; gl_FragColor = vec4(uC * uK * (exp(-d * d * 260.0) + 0.35 * exp(-r * r * 9.0)) * smoothstep(1.0, 0.8, r), 1.0);",
      ),
    ),
  );
  S.real = prop(new T.Group());
  const big = new T.CylinderGeometry(1.45, 1.45, 0.34, 64);
  big.rotateX(Math.PI / 2);
  S.coin = add(new T.Group(), S.real);
  mesh(big, S.gold, S.coin);
  const rimg = new T.TorusGeometry(1.28, 0.07, 12, 64);
  const rg = mesh(rimg, S.gold, S.coin);
  rg.position.z = 0.17;
  const dark = W("#6b4204", { rough: 0.5 });
  for (const b of [0, 1]) {
    const dl = letters("$", 1.75, { mat: dark, depth: 0.12 });
    dl.userData.l[0].children[0].geometry.translate(0, -0.63, 0.16);
    dl.rotation.y = b * Math.PI;
    S.coin.add(dl);
  }
  const mb = W(C.blue, { rough: 0.24, glow: "#3fa4ff", glowK: 0.16, rim: "#aedcff", rimK: 0.2, fres: 2.6 });
  S.minib = [-1, 1].map((s) => {
    const m = mesh(BAR, mb, S.real);
    m.scale.setScalar(0.62);
    m.userData.s = s;
    return m;
  });
  S.fam = add(new T.Group(), S.real);
  mesh(slab(4.0, 5.4, 0.8, 0.34, 0.07, 12), W("#f1ede6", { rough: 0.4, rim: "#ffffff", rimK: 0.08 }), S.fam);
  const fl = label(4.0, 5.4, (x, w, h) => {
    text(x, "A family", w * 0.5, h * 0.1, "800 104px SG", "#141311", "center");
    text(x, "its own money at stake", w * 0.5, h * 0.905, "600 62px SG", "#57534a", "center");
  });
  fl.position.z = 0.26;
  S.fam.add(fl);
  S.stake = Array.from({ length: 5 }, () => mesh(disc, S.gold, S.real));
  S.seal = prop(new T.Group());
  const sl = mesh(seal, S.sealm, S.seal);
  sl.scale.setScalar(1);
  const sr = mesh(new T.TorusGeometry(0.4, 0.06, 12, 40), S.gold, S.seal);
  S.sglow = prop(halo("#ff5a3c", 0, 5));

  // The share, the chat, and two more phones.
  S.card = prop(new T.Group());
  mesh(slab(2.7, 3.375, 0.14, 0.07, 0.02, 8), W("#141311", { rough: 0.3 }), S.card);
  const cp = sheet(2.66, 3.325, card);
  cp.position.z = 0.06;
  S.card.add(cp);
  const cb = mesh(slab(0.24, 0.9, 0.118, 0.03, 0.01), S.ctrm, S.card);
  cb.position.set(-0.24, 0, -0.06);
  const cb2 = mesh(cb.geometry, S.ctrm, S.card);
  cb2.position.set(0.24, 0, -0.06);
  S.chat = prop(new T.Group());
  const bub = W("#bfe0ff", { rough: 0.42 });
  mesh(slab(3.2, 4.55, 0.42, 0.26, 0.06, 12), bub, S.chat);
  const tail = mesh(slab(0.8, 0.8, 0.12, 0.2, 0.04, 6), bub, S.chat);
  tail.position.set(1.42, -2.0, -0.01);
  tail.rotation.z = Math.PI / 5;
  const ln = label(3.2, 0.6, (x, w, h) => text(x, "stellar-pause.vercel.app/…", w / 2, h / 2, "700 42px SG", "#0b4f8f", "center"));
  ln.position.set(0, -1.95, 0.21);
  S.chat.add(ln);
  S.chat0 = prop(new T.Group());
  const gb = W("#ffffff", { rough: 0.45 });
  mesh(slab(2.5, 0.95, 0.4, 0.22, 0.05, 10), gb, S.chat0);
  S.dots = [-0.45, 0, 0.45].map((x) => {
    const m = mesh(new T.SphereGeometry(0.12, 20, 14), W("#9a958b"), S.chat0);
    m.position.set(x, 0, 0.16);
    return m;
  });
  S.warnp = prop(phone());
  S.other = prop(phone("#4d4394", 0.45));
  S.tap = prop(mesh(new T.PlaneGeometry(1, 1), S.other.touch.material.clone()));
  S.tap.userData.noShadow = true;
  S.other.mark.visible = false;
  S.warnp.mark.visible = false;
  S.clear = prop(
    letters("CLEAR", 1.85, {
      mat: W("#0f9a60", { rough: 0.24, glow: "#16c07a", glowK: 0.05, rim: "#b8ffe0", rimK: 0.1, fres: 3 }, { GRAD: 1 }),
      depth: 0.7,
      ls: -0.005,
    }),
  );
  S.stopw = prop(letters("DANGER", 1.85, { mat: S.dm, depth: 0.7, ls: -0.005 }));

  // An agent that pays on its own. Its eyes are the two bars.
  S.bot = prop(new T.Group());
  const shell = W("#f3eee6", { rough: 0.32, rim: "#8fd0ff", rimK: 0.22, fres: 2.8 }),
    joint = W("#5b6470", { rough: 0.35, metal: 0.5 });
  S.head = add(new T.Group(), S.bot);
  mesh(slab(3.5, 2.75, 0.95, 1.35, 0.28, 16, 8), shell, S.head);
  mesh(slab(2.9, 2.0, 0.66, 0.16, 0.07, 14), W("#0b0a09", { rough: 0.34, rim: "#7cc7ff", rimK: 0.12, fres: 3 }), S.head).position.z = 0.98;
  S.eyem = W(C.blue, { rough: 0.25, glow: "#3fa4ff", glowK: 0.9 }, { BRIGHT: 1 });
  S.eyes = [-1, 1].map((s) => {
    const e = add(new T.Group(), S.head);
    e.position.set(s * 0.46, 0.02, 1.1);
    e.userData.s = s;
    mesh(slab(0.44, 1.12, 0.219, 0.1, 0.03, 12), S.eyem, e);
    const ear = mesh(new T.CylinderGeometry(0.52, 0.52, 0.34, 40).rotateZ(Math.PI / 2), joint, S.head);
    ear.position.set(s * 1.86, 0, 0);
    return e;
  });
  const mast = mesh(new T.CylinderGeometry(0.06, 0.08, 0.5, 16), joint, S.head);
  mast.position.y = 1.6;
  S.tipm = W(C.blue, { rough: 0.25, glow: "#3fa4ff", glowK: 0.9 });
  mesh(new T.SphereGeometry(0.2, 28, 20), S.tipm, S.head).position.y = 1.98;
  S.torso = add(new T.Group(), S.bot);
  mesh(slab(2.3, 1.6, 0.72, 0.95, 0.24, 14, 8), shell, S.torso);
  const chest = label(1.5, 0.9, (x, w, h) => text(x, "AI", w / 2, h / 2 + 6, "800 150px SG", "#141311", "center"));
  chest.position.z = 0.73;
  S.torso.add(chest);
  S.hands = [-1, 1].map((s) => {
    const h = mesh(slab(0.72, 0.9, 0.34, 0.3, 0.14, 12, 6), shell, S.bot);
    h.userData.s = s;
    return h;
  });
  S.botglow = prop(halo("#4aa8ff", 0, 13));
  // Its three answers, in the words of the page.
  S.says = [
    ["#0f2a1e", "#2fd08a", "Would pay", "$30 to the pharmacy"],
    ["#30240a", "#ffc24a", "Asks its human", "$120 to a new account"],
    ["#33110c", "#ff5a3c", "Refuses", "$900 to the scammer", "#ffb3a3"],
  ].map(([body, ink, big, small, soft = ink], i) => {
    const g = prop(new T.Group()),
      m = W(body, { rough: 0.32, rim: ink, rimK: 0.3, fres: 2.6, glow: ink, glowK: 0.03 });
    mesh(slab(4.3, 1.36, 0.36, 0.2, 0.05, 10), m, g);
    const p = label(4.3, 1.36, (x, w, h) => {
      const cx = 122;
      x.fillStyle = ink;
      x.beginPath();
      x.arc(cx, h / 2, 68, 0, 7);
      x.fill();
      x.strokeStyle = body;
      x.lineWidth = 19;
      x.lineCap = x.lineJoin = "round";
      x.beginPath();
      if (i === 0)
        [
          [-31, 3],
          [-9, 26],
          [32, -22],
        ].forEach(([a, b], k) => x[k ? "lineTo" : "moveTo"](cx + a, h / 2 + b));
      if (i === 2) for (const k of [1, -1]) (x.moveTo(cx - 25, h / 2 - 25 * k), x.lineTo(cx + 25, h / 2 + 25 * k));
      x.stroke();
      if (i === 1) text(x, "?", cx, h / 2 + 6, "800 108px SG", body, "center");
      text(x, big, 222, h * 0.37, "800 76px SG", "#fff");
      text(x, small, 222, h * 0.72, "600 50px SG", soft);
    });
    p.position.z = 0.165;
    g.add(p);
    g.userData.m = m;
    g.userData.ink = ink;
    return g;
  });

  // The whole network: thousands of wallets that lie down and become the logo.
  const bi = [],
    bj = [],
    small = slab(1.36, 2.0, 0.26, 0.1, 0.03, 2, 1);
  small.translate(0, 1.0, 0);
  for (let i = -52; i <= 52; i++)
    for (let j = -40; j <= 20; j++) {
      const x = XF + i * 1.66,
        z = ZL + j * 2.36;
      const near = x > X8 - 24 && z < -9 && x < X8 + 40;
      bi.push(x, z, (rnd() - 0.5) * 0.16, rnd());
      bj.push(0.96 + rnd() * 0.1, near && (i + 200) % 2 === 0 && (j + 200) % 2 === 0 ? 1 : 0);
    }
  S.big = field(bi, bj, small, { BIG: 1 });
  S.fin = prop(new T.Group());
  S.fin.rotation.x = -Math.PI / 2;
  S.ftile = mesh(S.tile.geometry, S.tile.material, S.fin);
  S.ftile.position.z = 0;
  S.fbars = [-1, 1].map((s) => {
    const m = mesh(
      BAR,
      W(C.blue, { rough: 0.22, glow: "#3fa4ff", glowK: 0.2, rim: "#aedcff", rimK: 0.28, fres: 2.6 }, { NOFOG: 1, BRIGHT: 1 }),
      S.fin,
    );
    m.scale.setScalar(0.78);
    m.position.set(s * 1.09, -2.375 * 0.78, 1.0);
    return m;
  });
  S.fname = letters("Pause", 5.1, { mat: S.name.userData.l[0].children[0].material, depth: 0.8, left: true, ls: -0.012 });
  S.fin.add(S.fname);
  S.fname.position.set(5.2, -1.8, 0.2);
}

// ---------- the recording on each phone ----------
export function footage2(t, rec, film) {
  const m = rec.marks,
    taps = rec.taps,
    send = taps.find((x) => x.sel === "#btn-send"),
    share = taps.find((x) => x.sel === "#g-share"),
    ph = taps.find((x) => x.sel === "#ex-pharm"),
    sc = taps.find((x) => x.sel === "#ex-scam"),
    f = {};
  if (t < 21.3)
    f.ada = ["story", t < 17.1 ? send.t + t - N.send : t < 19.6 ? Math.min(m.paid - 1.1 + (t - 17.1), m.paid + 1.5) : m.warned + 0.2];
  else if (t > 35 && t < 40.4) f.tolu = ["story", share.t + (t - N.share) * (t > N.share ? 1.6 : 1)];
  if (t > 39 && t < 43.6) f.warnp = ["warn", rec.clips.warn[0].t + 0.12 + Math.max(0, t - 40.45)];
  if (t > 42.6) f.other = ["other", t < N.ask2 - 0.4 ? ph.t + (t - N.ask1) : sc.t + (t - N.ask2)];
  // The three answers came within half a second. Here they come one by one, to be read.
  if (film > A + 0.36)
    f.other = [
      "agent",
      film < R.tap ? m.agent : film < R.a1 ? m.agent0 - 0.02 : film < R.a2 ? m.agent1 - 0.02 : film < R.no ? m.agent2 - 0.02 : m.agent2 + 1,
    ];
  return f;
}

// ---------- the camera ----------
const L = LX,
  cam1 = [
    // t, position, target, field of view
    [11.5, L + 6.6, 7.0, 33.5, L + 9.4, 2.9, ZC, 36],
    [12.7, L + 8.2, 6.0, 36.4, L + 11.0, 2.7, ZC, 36],
    [15.5, L + 10.5, 5.5, 35.4, L + 11.2, 2.7, ZC, 36],
    [16.5, BX - 5.6, 2.7, 17.4, BX - 5.0, 2.75, ZC, 37],
    [16.84, BX - 5.2, 2.6, 16.9, BX - 4.6, 2.7, ZC, 37],
    [17.5, BX - 1.6, 2.9, 19.4, BX + 0.2, 3.1, ZC, 39],
    [18.2, BX + 2.0, 3.1, 19.6, BX + 3.4, 3.2, ZC, 39],
    [19.5, BX + 4.6, 4.4, 19.4, BX + 5.2, 3.2, 1, 40],
    [20.62, BX + 7.2, 5.0, 18.4, BX + 5.9, 3.1, 0.6, 40],
  ];
const cam2 = [
  [21.15, X6, 2.375, 93, X6, 2.375, 80, 40],
  [21.5, X6, 2.5, 78, X6, 2.4, 60, 42],
  [22.2, X6 + 2.4, 3.7, 63, X6 - 0.3, 2.6, 46, 40],
  [22.9, X6 + 2.8, 3.6, 50, X6 - 0.2, 2.6, 33, 40],
  [23.55, X6 + 1.8, 3.2, 27, X6, 3.7, -2, 38],
  [24.6, X6 + 1.2, 2.95, 21.6, X6 + 0.22, 3.75, 0, 34],
  [26.7, X6 + 0.93, 2.9, 20.8, X6 + 0.22, 3.75, 0, 34],
  [28.2, X6 + 0.5, 2.9, 20.2, X6 + 0.22, 3.75, 0, 34],
  [29.0, X6 - 5.0, 3.0, 13.2, X6 - 0.1, 4.55, -4, 40],
  [30.8, X6 - 3.4, 2.6, 12.4, X6 + 0.2, 4.45, -4, 40],
  [31.5, X6 + 2.4, 3.3, 15.6, X6 + 3.1, 4.25, 0, 40],
  [34.9, X6 + 3.6, 3.5, 14.5, X6 + 3.1, 4.15, 0, 40],
  [35.25, X6 + 2.6, 3.7, 13.6, X6 + 1.7, 3.9, -2, 40],
  [35.55, X6 + 2.9, 3.8, 14.0, X6 + 2.4, 3.8, -2, 40],
  [36.42, X8 - 1.2, 3.3, 14.6, X8 - 1.0, 3.4, 3, 38],
  [37.45, X8 - 1.0, 3.3, 13.9, X8 - 0.9, 3.4, 3, 38],
  [38.55, X8 + 0.4, 3.8, 18.0, X8 + 0.4, 3.9, 3, 37],
  [39.25, X8 + 2.0, 3.7, 14.4, X8 + 2.3, 3.75, 3, 37],
  [40.1, X8 + 3.4, 3.6, 13.9, X8 + 3.55, 3.7, 5, 36],
  [42.55, X8 + 3.35, 4.3, 12.9, X8 + 3.4, 4.3, 5, 36],
  [42.9, X8 + 1.4, 4.4, 11.6, X8 + 0.6, 4.4, 4, 37],
  [43.4, X8 - 2.0, 4.4, 10.0, X8 - 1.9, 4.45, 3, 37],
  [44.5, X8 - 2.3, 4.3, 9.3, X8 - 2.15, 4.35, 3, 37],
  [45.2, X8 + 1.2, 3.5, 19.6, X8 + 1.55, 3.95, 3, 37],
  [47.1, X8 + 1.9, 3.4, 19.0, X8 + 1.65, 3.95, 3, 37],
  [47.75, X8 + 2.1, 3.3, 18.6, X8 + 1.75, 3.95, 3, 37],
  [49.75, X8 + 2.6, 3.1, 17.8, X8 + 1.95, 3.95, 3, 37],
  [50.55, XF + 1, 10, 34, XF, 3.4, -1, 42],
  [51.6, XF + 0.8, 36, 48, XF, 0, -2, 42],
  [52.7, XF + 0.3, 82, 34, XF, 0, 1, 38],
  [53.6, XF, 101, 6.0, XF, 0, ZL + 0.2, 36],
  [60, XF, 97, 5.8, XF, 0, ZL + 0.2, 36],
];

/** The camera for the agent, in film time: joins the path above at both ends. */
const cam3 = [
  ...[49.2, 49.5].map((t) => [t + A - 49.5, ...path(cam2, t)]),
  [A + 0.95, X8 + 0.6, 3.5, 15.1, X8 + 0.85, 3.42, 3, 37],
  [A + 2.5, X8 + 0.85, 3.45, 14.8, X8 + 0.9, 3.4, 3, 37],
  [A + 3.0, X8 + 1.3, 3.5, 14.35, X8 + 1.02, 3.42, 3, 37],
  [A + 4.7, X8 + 1.6, 3.4, 14.2, X8 + 1.05, 3.42, 3, 37],
  ...cam2.filter(([t]) => t > 50 && t < 53).map(([t, ...k]) => [t + A + AGENT.by - 49.5, ...k]),
];

const at3 = (o, x, y, z) => {
  o.visible = true;
  o.position.set(x, y, z);
  return o;
};
const hopY = (t, a, b, h) => {
  const u = prog(t, a, b);
  return 4 * h * u * (1 - u);
};
const squash = (o, s, a) => {
  const q = a > 0 ? 0.2 * Math.exp(-a * 11) * Math.cos(a * 46) : 0;
  o.scale.set(s * (1 + q * 0.7), s * (1 - q), s * (1 + q * 0.7));
};
/** A ripple on the floor that also shows in daylight. */
function ripple(i, t, at, x, z, hex, size = 9, k = 0.8, d = 0.9) {
  const a = (t - at) / d,
    m = S.rips[i];
  if (a <= 0 || a >= 1) return;
  at3(m, x, 0.035 + i * 0.004, z);
  m.scale.setScalar(size);
  m.material.uniforms.uT.value = 0.1 + 0.8 * outC(a);
  m.material.uniforms.uK.value = k * (1 - a) ** 1.3;
  m.material.uniforms.uC.value.copy(col(hex));
  m.material.uniforms.uW.value = 12 + 16 * a;
}
function wire(i, x0, z0, x1, z1, w, hex, k, head, n = 0) {
  const m = S.wires[i],
    dx = x1 - x0,
    dz = z1 - z0;
  at3(m, (x0 + x1) / 2, 0.03, (z0 + z1) / 2);
  m.rotation.set(-Math.PI / 2, 0, Math.atan2(-dx, -dz));
  m.scale.set(w, Math.hypot(dx, dz), 1);
  const u = m.material.uniforms;
  u.uC.value.copy(col(hex));
  u.uK.value = k;
  u.uT.value = head;
  u.uN.value = n;
}
/** Fall, bounce, roll to a stop. */
function ball(t, p, v, g, floor) {
  let y = p.y,
    vy = v.y,
    left = t;
  for (let i = 0; i < 5; i++) {
    const T_ = (vy + Math.sqrt(vy * vy + 2 * g * Math.max(0, y - floor))) / g;
    if (left < T_) {
      y += vy * left - 0.5 * g * left * left;
      return V3(p.x + v.x * t, y, p.z + v.z * t);
    }
    left -= T_;
    vy = (g * T_ - vy) * 0.46;
    y = floor;
  }
  return V3(p.x + v.x * t, floor, p.z + v.z * t);
}

export function poseRest(t, opening, off) {
  return t < N.in ? daytime(t, opening) : inside(t, off);
}

/** 11.4 to 21: the name, and a payment that just goes. */
function daytime(t, opening) {
  const o = opening(t),
    a = t - N.name; // the wide shot of the opening keeps moving underneath
  const wide = smooth(prog(t, 15.75, 16.0)),
    hit = (at) => bump(t - at, 0.02, 0.14);
  G.uClear.value.set(mix(BX + 9, BX + 5, wide), -4.5, mix(17, 21, wide), smooth(prog(a, 0.1, 0.7)));
  {
    const p1 = clock.film - (clock.film < 16.88 ? 14.46 : 16.88), // "Stellar wallets", "warn every wallet"
      p2 = t - 18.95;
    if (p1 > 0 && t < 18) G.uPulse.value.set(LX + 8, -4, 1 + 34 * p1, 1);
    if (p2 > 0) G.uPulse.value.set(PHX, ZC, 1 + 26 * p2, 1);
  } // the wallets hop when they are warned, and when they pay G.uShock.value.w *= 1 - prog(t, 12, 13);
  S.orb.visible = t < 11.9;
  S.orb.scale.multiplyScalar(1 - smooth(prog(t, 11.5, 11.85)));
  const up = settle(t - 11.48, 0.9, 5.6),
    lift = settle(t - 11.62, 1.1, 6),
    fall = prog(t, N.drop, N.drop + 0.42);
  S.tile.visible = t > 11.48 && fall < 1;
  S.tile.position.set(LX, mix(-6.2, LY, up) - 15 * fall * fall, ZC - 1.5);
  S.tile.rotation.set((1 - up) * -0.5 - fall * 0.3 - 0.045 * hit(12.8), 0.08 * Math.sin(a * 0.9 + 0.5), 0);
  S.name.visible = t > 11.85 && t < 16.4;
  S.name.position.set(LX + 5.2, LY - 1.8, ZC - 0.6);
  S.name.userData.l.forEach((h, i) => {
    const k = settle(t - 11.88 - i * 0.055, 1.9, 7.5),
      f = prog(t, N.drop - 0.06 + i * 0.05, N.drop + 0.36 + i * 0.05);
    h.position.y = (1 - k) * -5.6 - 11 * f * f;
    h.rotation.x = (1 - k) * 1.3 + f * 1.1;
    h.visible = t > 11.88 + i * 0.055 && f < 1;
  });
  // The bars drop back to the ground, then hop aside for the money.
  const f = prog(t, N.drop - 0.02, N.land);
  S.barm.uniforms.uEm.value.copy(col("#3fa4ff", 0.3));
  S.bars.forEach((b, i) => {
    const s = i ? 1 : -1,
      tb = N.gate - 0.02 + i * 0.22,
      down = smooth(prog(t, tb - 0.46, tb - 0.22)) * (1 - settle(t - tb - 0.2, 1.5, 8)),
      hop = 2.6 * hopY(t, 12.44 + i * 0.07, 12.8 + i * 0.07, 1);
    b.visible = down < 0.99;
    b.position.set(LX + s * mix(mix(1.4, 1.09, lift), 1.4, f), mix(0, LY - 2.375 * 0.78, lift) * (1 - f * f) - 5.2 * down, ZC + hop);
    b.rotation.z = 0;
    squash(b, mix(mix(1, 0.78, lift), 1, f), t > N.land ? t - N.land : t - 12.8 - i * 0.07);
  });
  ripple(0, t, N.land, LX, ZC, "#8fc4ee", 13, 0.55);
  ripple(1, t, N.gate + 0.2, LX, ZC, "#8fc4ee", 9, 0.45);

  if (t < N.drop) {
    ripple(2, clock.film, 14.46, LX, ZC, "#8fc4ee", 40, 0.6, 1.6); // through the crowd: "Stellar wallets"
    ripple(3, clock.film, 16.88, LX, ZC, "#8fc4ee", 40, 0.6, 1.6); // "warn every wallet"
  }
  // Ada pays the pharmacy.
  const rise = settle(t - 15.9, 0.95, 7),
    straight = smooth(prog(t, 19, 20.6)),
    press = bump(t - N.send + 0.06, 0.06, 0.12);
  S.ada.visible = t > 15.9;
  S.ada.position.set(BX - 9, mix(-3.7, 3.25, rise), ZC + 1.4 - 0.2 * press);
  S.ada.rotation.set((1 - rise) * -0.4 * (1 - straight), 0.2 * (1 - straight) + 0.02 * Math.sin(t * 1.3) * (1 - straight), 0);
  S.ada.mat.uniforms.uGain.value = 0.97;
  touch(S.ada, N.send, px(255, 727), t);
  const go = path(
      [
        [16.78, BX - 9, 1.25, ZC + 1.9],
        [17.06, BX - 6.6, 1.8, ZC + 2.3],
        [17.3, BX - 3.7, 1.7, ZC + 0.9],
        [17.5, BX - 1.4, 1.55, ZC],
        [17.67, BX + 1.0, 1.5, ZC],
        [18.24, PHX - 0.4, 1.9, ZC],
      ],
      t,
    ),
    got = prog(t, 18.12, 18.27),
    born = outC(prog(t, 16.76, 17.04));
  S.m30.visible = t > 16.76 && got < 1;
  S.m30.position.set(...go);
  S.m30.scale.setScalar(Math.max(0.01, mix(0.08, 1, born) * (1 - inC(got))));
  S.m30.rotation.set(0, mix(-1.0, 0.05, outC(prog(t, 16.78, 17.3))), -0.05);
  S.m30.userData.l.forEach((h) => {
    h.position.x = h.userData.x;
    h.rotation.y = 0;
  });
  const ph = settle(t - 16.7, 1.1, 6);
  let puls = 0.22 * bump(t - 18.2, 0.05, 0.16);
  // Families who have paid it before: their coins arrive one after another.
  S.coins.forEach((c, i) => {
    const s = N.give + i * 0.05,
      u = prog(t, s, s + 0.7),
      r = seeded(31 + i * 7),
      x0 = BX - 9 + ((i * 11) % 36) * 0.85 + r(),
      z0 = -5 - r() * 5;
    puls += 0.035 * bump(t - s - 0.64, 0.03, 0.09);
    if (u <= 0 || u >= 1) return;
    at3(c, mix(x0, PHX, u), mix(1.6, 2.1, u) + 4 * (2.0 + r() * 1.3) * u * (1 - u), mix(z0, ZC, u));
    c.rotation.set(u * 9 + i, u * 5, 0);
    c.scale.setScalar(1.55 * smooth(u * 8) * (1 - 0.6 * smooth(prog(u, 0.85, 1))));
  });
  S.cross.visible = t > 16.7;
  S.cross.position.set(PHX, mix(-3, 2.0, ph), ZC);
  S.cross.rotation.y = 0.35 * Math.sin(t * 0.9 - 16.4) + 0.5 * kick(t - 18.2, 2, 4);
  S.cross.scale.setScalar(1 + puls);
  S.cross.material.uniforms.uEm.value.copy(col("#16c07a", 0.12 + puls * 1.2));
  if (t > N.drop) ripple(2, t, 18.22, PHX, ZC, "#16a56c", 11, 0.75);
  if (t > N.drop) ripple(3, t, 19.4, PHX, ZC, "#16a56c", 9, 0.5, 1.2);
  const O = S.occ;
  for (const q of O) q.w = 0;
  O[0].set(LX, ZC - 1.5, 4, 0.55 * up * (1 - fall));
  O[1].set(LX + 13, ZC - 0.6, 7, 0.45 * prog(a, 0.6, 1.1) * (1 - fall));
  O[2].set(LX - 1.4, ZC, 0.3, 0.7 * f);
  O[3].set(LX + 1.4, ZC, 0.3, 0.7 * f);
  O[4].set(BX - 9, ZC + 1.4, 1.3, 0.6 * rise);
  O[5].set(PHX, ZC, 0.9, 0.6 * ph);
  O[6].set(go[0], go[2], 1.3, S.m30.visible ? 0.35 : 0);

  // Camera: from the wide shot to the name, along with the money, then into the phone.
  const q = path(cam1, t),
    k = smoother(prog(t, 11.35, 12.25)),
    p = o.p.clone().lerp(V3(q[0], q[1], q[2]), k),
    tg = o.t.clone().lerp(V3(q[3], q[4], q[5]), k);
  const arc = Math.sin(Math.PI * smooth(prog(clock.film, 13.6, 18.5))); // around the name, while the voice says what it is
  p.x -= 7 * arc;
  p.y -= 2.4 * arc;
  let fov = mix(o.fov, q[6], k),
    lens = 0.16;
  const d = prog(t, N.dive, N.in);
  if (d > 0) {
    // into the black $900 on Ada's own screen
    S.ada.updateMatrixWorld(true);
    const m = S.ada.localToWorld(px(306, 449)),
      e1 = smoother(prog(t, N.dive, 20.98)),
      e2 = inC(prog(t, 20.8, N.in)),
      from = V3(BX - 8.6, 3.6, 12.5),
      near = m.clone().add(V3(0, 0, 0.215));
    const p1 = p.clone().lerp(from, e1);
    p1.x += -1.2 * Math.sin(Math.PI * e1);
    p.copy(p1.lerp(near, e2));
    tg.lerp(m, smoother(prog(t, N.dive, 20.95)));
    fov = mix(fov, 40, d);
    lens = 0.16 * (1 - e1);
  }
  S.sky.position.copy(p);
  const foc = p.distanceTo(t > 15.9 && t < 16.9 ? V3(BX - 8.5, 3, ZC + 1.4) : tg);
  return {
    p,
    t: tg,
    fov,
    focus: foc,
    lens: mix(o.lens, lens, k),
    mirror: 0,
    bloom: 0.35,
    bloomAt: 1.2,
    vig: 0.3,
    ca: 0.0006,
    sunAt: V3(mix(BX, LX + 8, k), 0, mix(2, 0, k)),
    sunSize: 46,
    n: 8,
  };
}

/** 21 to 60. */
function inside(t, off) {
  off();
  S.wallets.visible = S.badges.visible = false;
  G.uClear.value.w = 0;
  G.uPulse.value.z = -1;
  const w1 = t - N.lock - 0.05,
    w2 = t - N.out,
    shutd = prog(t, N.stop - 0.32, N.stop + 0.03),
    dawn = (w) => (w > 0 ? 0.8 + 20 * w + 105 * w * w : -1),
    dawn2 = (w) => (w > 0 ? 0.8 + 20 * w + 60 * w * w : -1);
  if (t < N.stop - 0.32) G.uWave.value.set(X6, -4, dawn(w1), 5 + 5 * clamp(w1 * 0.6));
  else if (w2 <= 0) G.uWave.value.set(XF, ZL, shutd < 1 ? 80 * (1 - shutd) ** 1.6 : -1, 7);
  else G.uWave.value.set(XF, ZL, dawn2(w2), 5 + 5 * clamp(w2 * 0.6));
  const w = w2 > 0 ? w2 : w1,
    day =
      t < N.stop - 0.4
        ? smooth(prog(w1, 0.1, 0.8))
        : w2 <= 0
          ? 1 - smooth(prog(t, N.stop - 0.28, N.stop + 0.06))
          : smooth(prog(w2, 0.12, 0.95)),
    night = 1 - day;
  G.uSky.value = day;
  S.sky.material.uniforms.uT.value = day;
  G.uWaveGlow.value = shutd > 0 && w2 <= 0 ? 0 : 1.15 * (1 - 0.8 * smooth(prog(w, 1.2, 2.6)));
  const wl = G.uWave.value.z;
  S.wall.visible = (w > 0 && w < 2.4 && shutd <= 0) || (w2 > 0 && w2 < 2.0);
  S.wall.position.set(G.uWave.value.x, 0, G.uWave.value.y);
  S.wall.scale.set(Math.max(0.1, wl), 3.2 + 4 * clamp(w * 1.4), Math.max(0.1, wl));
  S.wall.material.uniforms.uK.value = 1.5 * smooth(prog(w, 0, 0.08)) * (1 - smooth(prog(w, 0.6, w2 > 0 ? 1.5 : 1.3)));
  S.side.visible = t < 36.6;
  S.big.visible = t > 35.5 && (t < N.solid + 0.16 || t > N.link + 0.1);
  S.dust.visible = night > 0;
  const fm = clock.film,
    q = fm > A && t < 51.6 ? path(cam3, fm) : path(cam2, t),
    p = V3(q[0], q[1], q[2]),
    tg = V3(q[3], q[4], q[5]);
  let foc = p.distanceTo(tg),
    lens = 0.05;
  G.uTop.value = 1.0;
  G.uFill.value = 0.5;
  G.uRimL.value.copy(col("#4aa8ff", 0.7));
  G.uRimR.value.copy(col("#4aa8ff", 0.7));
  G.uShockC.value.copy(col(C.blue));

  if (t < 37) question(t, p);
  if (t > 35.6 && t < 43.6) shared(t);
  if (t > 42.6) network(t, night);

  // Light.
  if (t < 36.5) {
    const red = smooth(prog(t, N.s1, N.danger)) * (1 - prog(t, N.off, N.off + 0.5)),
      ahead = Math.max(p.z - 12, 2);
    light(0, X6 - 6, 10, 13, 14, "#fff0e6", 0.55 + 0.35 * red);
    light(1, X6, 11, 9, 9, C.hot, 2.4 * red);
    light(2, X6, mix(9.6, 4.5, red), -5 + 1.0 * (1 - red), 10, red > 0.02 ? C.hot : "#3fa4ff", red > 0.02 ? 3.2 * red : 1.6);
    light(3, X6 - 14, 4, t < 24 ? ahead : 4, 8, "#3fa4ff", 1.6);
    light(4, X6 + 14, 4, t < 24 ? ahead : 4, 8, "#3fa4ff", 1.6);
    light(
      5,
      S.ask.visible ? S.ask.position.x : X6 + 6,
      4.2,
      S.ask.visible ? S.ask.position.z + 2 : 9,
      6,
      S.ask.visible ? "#6cb8ff" : "#fff2e0",
      S.ask.visible ? 1.6 : 0.75 * prog(t, 30.8, 31.6),
    );
    G.uSweep.value = t > 28 ? mix(-1.2, 1.3, prog(t, 32.0, 33.2)) : mix(-1.2, 1.3, prog(t, 26.9, 27.9));
  } else {
    const hit = bump(t - N.stop, 0.016, 0.14);
    light(0, X8 - 6, 9, 13, 14, "#fff2e6", 0.8);
    light(1, XF, 1.6, ZL - 1.4, 5.5, C.hot, 3.2);
    light(2, XF, 2.6, ZL + 1.6, 5, "#3fa4ff", 1.5 + 6 * hit);
    light(3, X8 - 3.6, 3.4, 7, 4, "#fff4e4", 0.9);
    light(4, XF - 1, 8.2, 5, 4, C.hot, 0.9);
    G.uRimR.value.copy(col(C.hot, 0.7));
    G.uSweep.value = mix(-1.1, 1.3, prog(t, 48.3, 49.4));
  }
  const calm = (t > 39.6 && t < 45) || (t > 36.4 && t < 39.4) || (t > 51 && t < 53);
  const am =
      0.12 * bump(t - N.danger - 0.02, 0.01, 0.1) +
      0.2 * bump(t - N.stop, 0.01, 0.1) +
      0.05 * (bump(t - N.s1, 0.01, 0.08) + bump(t - N.s2, 0.01, 0.08) + bump(t - N.s3, 0.01, 0.08)) +
      0.07 * bump(t - N.lock, 0.01, 0.1) +
      0.05 * bump(t - N.blocked, 0.01, 0.08),
    sh = (i) => am * (Math.sin(t * 71 + i * 2.1) + 0.6 * Math.sin(t * 113 + i * 4.7));
  p.x += sh(0);
  p.y += sh(1);
  tg.x += sh(2) * 0.6;
  tg.y += sh(3) * 0.6;
  lens =
    mix(0.05, t > 39.4 && t < 44.9 ? mix(0.13, 0.06, smooth(prog(t, 39.4, 39.9)) * (1 - smooth(prog(t, 44.5, 44.9)))) : 0.13, day) *
    (1 - prog(t, 50.0, 51.0));
  G.uFog.value = mix(t < 24 ? 0.007 : 0.012, 0.0011, smooth(prog(t, 49.9, 51.2)));
  if (t > 39.6 && t < 42.7) foc = p.distanceTo(V3(p.x, p.y, 5.1));
  S.dust.material.uniforms.uO.value.copy(tg).setY(0);
  S.dust.material.uniforms.uT.value = t;
  S.dust.material.uniforms.uK.value = night;
  S.sky.position.copy(p);
  if (t > 51.4) S.sky.position.y = 0;
  return {
    p,
    t: tg,
    fov: q[6],
    roll: 0.03 * Math.sin(Math.PI * prog(t, 21.2, 23.6)) * Math.cos(t * 2),
    focus: foc,
    lens,
    mirror: night,
    bloom: mix(0.8, 0.35, day),
    bloomAt: mix(0.86, 1.2, day),
    vig: mix(0.75, 0.3, day),
    ca: 0.0006 + 0.004 * (bump(t - N.danger, 0.01, 0.1) + bump(t - N.stop, 0.01, 0.1)),
    sunAt: V3(tg.x, 0, t > 50.6 ? 0 : 1),
    sunSize: t > 50.2 ? 84 : 46,
    n: calm ? 12 : 8,
  };
}

/** 21 to 36: the question, the answer, and why the answer can be trusted. */
function question(t, cam) {
  // Two bars of light: the way in.
  S.bars.forEach((b, i) => {
    b.visible = t < 21.7;
    b.position.set(X6 + (i ? 1.4 : -1.4), 0, 80);
    b.rotation.z = 0;
    b.scale.setScalar(1);
  });
  S.barm.uniforms.uEm.value.copy(col("#3fa4ff", 0.8));
  const red = smooth(prog(t, N.s1, N.danger)) * (1 - smooth(prog(t, N.off, N.off + 0.5)));
  // Wires from every wallet to the one contract they share.
  const ends = [
      [-14, 40],
      [13, 34],
      [-17, 20],
      [17, 14],
      [-19, 2],
      [19, -2],
      [-13, -16],
      [14, -18],
      [-22, 28],
      [22, 26],
      [-9, 56],
      [9, 62],
    ],
    fade = (1 - prog(t, 35.2, 35.8)) * prog(t, 21.2, 21.8);
  if (fade > 0) {
    ends.forEach(([x, z], i) =>
      wire(
        i,
        X6 + x,
        z,
        X6 + x * 0.13,
        -2.5,
        0.42,
        "#4aa8ff",
        0.5 * fade * (1 - 0.75 * red),
        t * 0.55 + i * 0.37,
        Math.round(Math.hypot(x, z) / 9),
      ),
    );
    wire(12, X6, 80, X6, 0, 0.62, "#8fd0ff", 1.0 * fade * (1 - prog(t, 23.6, 24.4)), t * 1.6, 7);
  }
  // The question travels to the contract.
  const zq = path(
      [
        [21.75, 57],
        [22.3, 47],
        [22.9, 33.5],
        [23.3, 17],
        [N.reach, -2.6],
      ],
      t,
    )[0],
    sq = settle(t - 21.75, 1.9, 8),
    into = prog(t, N.reach - 0.13, N.reach);
  if (t > 21.75 && t < N.reach) {
    at3(S.ask, X6, 3.0 + 0.1 * Math.sin(t * 5) + 0.9 * inC(into), zq);
    S.ask.rotation.set(-0.06, 0.12 * Math.sin(t * 2.6), 0.03 * Math.sin(t * 3.1));
    S.ask.scale.setScalar(Math.max(0.01, sq * (1 - 0.85 * inC(into))));
    at3(S.askl, X6, 3.0, zq - 0.6);
    S.askl.material.uniforms.uK.value = 0.35 * sq;
  }
  // The contract itself.
  const got = bump(t - N.reach, 0.04, 0.35),
    sent = bump(t - N.s1 + 0.3, 0.05, 0.3) + bump(t - N.s2 + 0.3, 0.05, 0.3) + bump(t - N.s3 + 0.3, 0.05, 0.3),
    lock = bump(t - N.lock, 0.03, 0.35),
    back = smooth(prog(t, 24.3, 25.2)) * (1 - smooth(prog(t, 28.3, 28.9)));
  S.ctr.scale.setScalar(0.82);
  at3(S.ctr, X6, 3.95 + 0.05 * Math.sin(t * 1.2), -4 - 7 * back + 0.35 * kick(t - N.reach, 4, 6) - 0.4 * kick(t - N.lock, 4, 6));
  S.ctr.rotation.set(0, 0.05 * Math.sin(t * 0.8), 0);
  const sink = smoother(prog(t, 35.9, 36.5));
  S.ctr.position.y -= 11 * sink;
  S.ctrm.uniforms.uEm.value.copy(col("#3fa4ff", 0.45 + 1.6 * got + 0.5 * sent + 1.6 * lock - 0.25 * red));
  S.plate.material.uniforms.uK.value = 1;
  at3(S.cglow, X6, 3.95, S.ctr.position.z - 1.5);
  S.cglow.material.uniforms.uK.value = (0.22 + 0.6 * got + 0.9 * lock) * (1 - red) * (1 - prog(t, 35.4, 36));
  const spin = t > N.lock ? outC((t - N.lock) / 0.8) : 0;
  S.ring.forEach((m, i) => {
    m.visible = !m.userData.open;
    const wv = bump(t - N.lock - 0.022 * Math.min(i, 18 - i), 0.03, 0.18);
    m.scale.setScalar(1 + 0.35 * wv);
  });
  S.sealm.uniforms.uEm.value.copy(col("#ff2410", 0.5 + 0.9 * lock));
  S.sockm.uniforms.uEm.value.copy(
    col("#4aa8ff", (0.9 + 0.5 * Math.sin(t * 5)) * prog(t, 28.6, 29) * (1 - prog(t, N.lock, N.lock + 0.1)) + 0.05),
  );
  void spin;
  // Signs, one by one. Then the word.
  const leave = prog(t, N.off, N.off + 0.5);
  S.signs.forEach((s, i) => {
    const at = [N.s1, N.s2, N.s3][i],
      u = prog(t, at - 0.34, at),
      k = settle(t - at, 2.6, 9) - 1;
    if (t < at - 0.34 || leave >= 1) return;
    const x = (i - 1) * 6.3,
      z = 0.6 + Math.abs(i - 1) * 0.9,
      e = u * u * (3 - 2 * u);
    at3(
      s,
      X6 + mix(0, x, e),
      mix(3.95, 5.55, e) + 1.9 * Math.sin(Math.PI * u) + 0.06 * Math.sin(t * 1.4 + i) + 17 * inC(leave),
      mix(-9, z, u * u) + (u >= 1 ? 0.5 * k : 0),
    );
    s.scale.setScalar(mix(0.12, 1, e));
    s.rotation.set(
      0.05 + (1 - e) * 0.6 - 0.5 * leave,
      (1 - i) * 0.2 * e,
      0.012 * Math.sin(t * 1.1 + i * 2) + (u < 1 ? (1 - e) * (i - 1) * 0.7 : 0.05 * k),
    );
  });
  S.danger.visible = t > N.danger - 0.2 && leave < 1;
  S.danger.position.set(X6, 0.75, 0);
  S.danger.userData.l.forEach((h, i) => {
    const at = N.danger - 0.1 + i * 0.035,
      f = prog(t, at - 0.13, at),
      g = prog(t, N.off - 0.04 + i * 0.03, N.off + 0.36 + i * 0.03),
      a = t - at,
      sq = a > 0 ? 0.13 * Math.exp(-a * 10) * Math.cos(a * 42) : 0;
    h.visible = f > 0;
    h.position.y = (1 - f * f) * 11 - 9 * g * g;
    h.rotation.x = -1.2 * g * g;
    h.scale.set(1 + sq * 0.6, 1 - sq, 1);
  });
  at3(S.iglow, X6, 3.2, -5);
  S.iglow.material.uniforms.uK.value =
    red * 0.5 +
    0.12 * (bump(t - N.s1, 0.03, 0.2) + bump(t - N.s2, 0.03, 0.2) + bump(t - N.s3, 0.03, 0.2)) +
    0.75 * bump(t - N.danger, 0.02, 0.3);
  S.iglow.visible = t > N.s1 - 0.1 && t < 29;
  G.uShockC.value.copy(col(t < N.off ? C.hot : C.blue));
  const sk = t < N.off ? t - N.danger : t - N.lock;
  G.uShock.value.set(X6, t < N.off ? 0 : -3, 1 + 32 * sk, sk > 0 ? 1.1 * Math.exp(-sk * 2.6) : 0);

  // Fakes: thrown at the contract, and thrown back.
  const F = [
    [29.0, -8, 7, -1.9, 6.6],
    [29.25, 7, 2, 2.0, 4.4],
    [29.5, -9, 2, -2.4, 3.4],
    [29.75, 3, 9, 0.6, 7.4],
    [30.0, 9, 6, 2.7, 6.0],
    [30.12, -5, 9, -0.9, 5.2],
    [30.25, -10, 5, -2.9, 5.0],
    [30.5, 8, 3, 1.5, 3.0],
    [30.62, 0, 8, -0.2, 6.6],
  ];
  S.fakes.forEach((m, i) => {
    const [at, x0, y0] = F[i],
      x1 = F[i][3] * 0.82,
      y1 = 3.95 + (F[i][4] - 4.75) * 0.82,
      u = prog(t, at - 0.5, at),
      a = t - at,
      zp = -2.2,
      h = S.hits[i];
    if (t < at - 0.5 || a > 1.75) return;
    const dead = smooth(prog(a, 0, 0.25)),
      P =
        a < 0
          ? V3(mix(X6 + x0, X6 + x1, u), mix(y0, y1, u) + 1.0 * Math.sin(Math.PI * u), mix(15, zp, u ** 1.4))
          : ball(a, V3(X6 + x1, y1, zp), V3((x1 - 0.3) * 1.7 + (x0 > 0 ? 1.2 : -1.2), 4.6, 6.5), 19, 0.5);
    at3(m, P.x, P.y, P.z);
    m.rotation.set(a > 0 ? a * 7 : 0.2, a > 0 ? a * 4 * Math.sign(x0 || 1) : 0, a > 0 ? a * 5 : 0);
    m.scale.setScalar((1 + 0.35 * bump(a, 0.02, 0.07)) * (1 - inC(prog(a, 1.25, 1.75))));
    m.material.uniforms.uCol.value.copy(col("#a8382a")).lerp(col("#5a5754"), dead);
    m.material.uniforms.uEm.value.copy(col("#ff2410", 0.14 * (1 - dead)));
    m.userData.b.material.uniforms.uK.value = 1 - 0.6 * dead;
    if (a > 0 && a < 0.6) {
      at3(h, X6 + x1, y1, zp + 0.35);
      h.scale.setScalar(6.4);
      h.material.uniforms.uT.value = 0.08 + 0.75 * outC(a / 0.6);
      h.material.uniforms.uK.value = 1.5 * (1 - a / 0.6) ** 1.6;
    }
  });

  // A real warning: a payment, a block, a family with something to lose.
  if (t > 31.1 && t < N.fly + 0.12) {
    const RX = X6 + 6.3,
      RY = 3.2,
      RZ = 3.6,
      k1 = settle(t - 31.28, 1.7, 7),
      kb = t - N.blocked,
      k3 = settle(t - N.family + 0.24, 1.5, 6.5),
      pack = inC(prog(t, N.fly - 0.2, N.fly + 0.1));
    at3(S.real, RX, RY + 0.05 * Math.sin(t * 1.6), RZ);
    S.real.rotation.y = -0.16 + 0.05 * Math.sin(t * 0.9);
    S.real.scale.setScalar(Math.max(0.02, 1 - pack));
    S.coin.position.set(0, (1 - k1) * 8, 0.35 - 0.22 * Math.max(0, kick(kb, 6, 9)));
    S.coin.rotation.set(0, (1 - outQ(prog(t, 31.28, 32.5))) * -9 + 0.12 * Math.sin(t * 1.2), 0);
    S.minib.forEach((m) => {
      const at = N.blocked + (m.userData.s > 0 ? 0.07 : 0),
        f = prog(t, at - 0.14, at),
        a = t - at;
      m.visible = f > 0;
      m.position.set(m.userData.s * 0.78, (1 - f * f) * 9 - 2.375 * 0.62, 1.15);
      squash(m, 0.62, a);
    });
    S.fam.visible = t > N.family - 0.24;
    S.fam.position.set(0, (1 - k3) * -8 + 0.0, -0.75);
    S.fam.rotation.x = (1 - k3) * 0.5;
    S.stake.forEach((c, i) => {
      const at = N.stake + i * 0.13,
        f = prog(t, at - 0.16, at),
        a = t - at;
      c.visible = f > 0;
      c.rotation.set(-Math.PI / 2 + 0.12, 0, 0);
      c.position.set(2.35 + 0.05 * (i % 2), -1.72 + i * 0.17 + (1 - f * f) * 7, 0.7);
      c.scale.setScalar(1.25 * (1 + 0.15 * bump(a, 0.02, 0.08)));
    });
  }
  if (t > N.fly - 0.05 && t < 36.6) {
    const from = V3(X6 + 6.3, 3.2, 3.8),
      to = S.sock.clone().applyMatrix4((S.ctr.updateMatrixWorld(true), S.ctr.matrixWorld)),
      u = prog(t, N.fly, N.lock),
      e = u * u * (3 - 2 * u),
      P = from.lerp(to, e),
      a = t - N.lock;
    if (u < 1) {
      P.y += 1.7 * Math.sin(Math.PI * u);
      P.z += 1.6 * Math.sin(Math.PI * u);
    }
    at3(S.seal, P.x, P.y, P.z + (a > 0 ? -0.0 : 0));
    S.seal.scale.setScalar(mix(1.9, 0.82, e) * smooth(prog(t, N.fly - 0.05, N.fly + 0.08)) * (1 + 0.5 * bump(a, 0.02, 0.12)));
    S.seal.rotation.y = (1 - e) * 5;
    at3(S.sglow, P.x, P.y, P.z + 0.4);
    S.sglow.material.uniforms.uK.value = (0.35 + 1.1 * lock) * (1 - prog(t, 35.5, 36));
  }
  S.occ[0].set(X6, S.ctr.position.z, 4.1, 0.6 * (1 - sink));
  void cam;
}

/** 36 to 43: Tolu passes the warning on, and it answers for itself. */
function shared(t) {
  const rise = settle(t - N.tolu, 0.95, 7),
    gone = smoother(prog(t, N.open + 0.02, N.open + 0.55)),
    Y = 3.2;
  S.tolu.visible = gone < 1;
  S.tolu.position.set(X8 - 4.3 - 9 * gone, mix(-3.7, Y, rise), 3);
  S.tolu.rotation.set((1 - rise) * -0.4, 0.16 + 0.03 * Math.sin(t * 1.2) - 0.8 * gone, 0);
  S.tolu.mat.uniforms.uGain.value = 0.97;
  touch(S.tolu, N.share, px(195, 372), t);
  // The picture leaves the phone, turns once in the air, and lands in a chat.
  const inn = settle(t - 37.98, 1.1, 6.5),
    away = smoother(prog(t, N.open + 0.1, N.open + 0.6)),
    cx = X8 + 4.35,
    u = prog(t, 37.55, N.chat - 0.04),
    e = smoother(u),
    land = t - N.chat;
  if (t > 37.98 && away < 1) {
    at3(S.chat, cx + 11 * away, mix(-3.4, 3.35, inn) - 0.12 * kick(land, 4, 7), 3);
    S.chat.rotation.set((1 - inn) * -0.4, -0.12 - 0.7 * away, 0);
    S.chat.scale.setScalar(1);
  }
  if (t > 37.86 && t < 41 && away < 1) {
    const i0 = settle(t - 37.88, 1.2, 7);
    at3(S.chat0, cx - 0.5 + 11 * away, mix(-2, 6.45, i0), 3);
    S.chat0.rotation.set(0, -0.12, 0);
    S.dots.forEach((d, i) => (d.position.y = 0.09 * Math.max(0, Math.sin(t * 9 - i * 0.9))));
  }
  const flip = prog(t, N.open + 0.06, N.open + 0.62),
    WX = X8 + 1.05;
  if (t > 37.55 && flip < 0.5) {
    S.tolu.updateMatrixWorld(true);
    const a = S.tolu.localToWorld(px(63, 466)),
      b = V3(cx - 0.02, 3.62, 3.24);
    const P = a.lerp(b, e);
    P.y += 2.5 * Math.sin(Math.PI * u) * (1 - 0.3 * u);
    P.z += 1.8 * Math.sin(Math.PI * u);
    const g = smoother(flip * 2 * 0.5) * 2;
    P.lerp(V3(WX, Y, 5), clamp(g) * 0.5);
    P.z += 1.2 * flip;
    if (land > 0) P.y -= 0.12 * kick(land, 4, 7);
    at3(S.card, P.x, P.y, P.z);
    S.card.scale.setScalar(mix(0.27, 1, outC(u * 1.25)) * (1 + 0.25 * flip));
    S.card.rotation.set(
      0.25 * Math.sin(Math.PI * u),
      mix(0.16, -0.12, u) + 2 * Math.PI * smoother(prog(u, 0.05, 0.95)) + Math.PI * smooth(flip * 1) * 1,
      0.12 * Math.sin(2 * Math.PI * u),
    );
  }
  {
    const d = t - N.open;
    S.tap.visible = d > -0.26 && d < 0.14;
    S.tap.position.set(cx - 0.02, 3.3, 3.45);
    S.tap.rotation.y = -0.12;
    S.tap.scale.setScalar(d < 0 ? mix(1.9, 1.05, outC((d + 0.26) / 0.26)) : mix(1.05, 1.9, outC(d / 0.14)));
    S.tap.material.uniforms.uK.value = d < 0 ? 0.9 * smooth((d + 0.26) / 0.12) : 0.9 * (1 - d / 0.14);
  }
  ripple(0, t, N.chat, cx, 3, "#6fb4ee", 8, 0.55);
  ripple(1, t, N.tolu + 0.18, X8 - 4.3, 3, "#c9bda6", 8, 0.4);
  // The other side of the card: the real page, asking for itself.
  const leave = smoother(prog(t, N.other - 0.18, N.other + 0.36));
  if (flip >= 0.5 && leave < 1) {
    const s = settle(t - N.open - 0.34, 1.0, 6),
      b = V3(X8 + 2.6, Y + 0.2, 4.2);
    at3(S.warnp, mix(b.x, WX, clamp(s)) - 10 * leave, Y, mix(6.2, 5, clamp(s)));
    S.warnp.rotation.set(0, mix(-Math.PI / 2, 0.13, smooth(flip * 2 - 1)) + 0.05 * kick(t - N.open - 0.62, 2, 4) - 0.8 * leave, 0);
    S.warnp.scale.setScalar(mix(0.8, 1, clamp(s)));
    S.warnp.mat.uniforms.uGain.value = 0.97;
    // It asks the network: a ripple runs out through every wallet, and the answer lands on the page.
    ripple(2, t, 40.02, WX, 5, "#3f9be6", 34, 0.75, 1.5);
    ripple(3, t, 40.5, WX, 5, "#e0301e", 22, 0.6, 1.3);
    if (t > 40.02) G.uPulse.value.set(WX, 5, 1 + 26 * (t - 40.02), 1);
  }
  S.occ[1].set(S.tolu.position.x, 3, 1.3, 0.6 * rise * (1 - gone));
  S.occ[2].set(cx, 3, 1.5, 0.55 * clamp(inn) * (1 - away));
  S.occ[3].set(S.warnp.position.x, 5, 1.3, S.warnp.visible ? 0.55 : 0);
}

/** 43 to 60: a different wallet, the same answer; then all of them. */
function network(t, night) {
  // Another wallet, another maker's phone. The tap is real; so is what comes back.
  const rise = settle(t - N.other - 0.05, 0.95, 6.5),
    small = 1 - smooth(prog(t, 50.8, 51.6)),
    w2 = t - N.out,
    a = clock.film - A, // the agent's own time
    t3 = clock.film - 3, // the same as t, but it never holds still
    out = smooth(prog(a, 0.02, 0.5)); // the gate makes room
  if (small > 0) {
    at3(S.other, X8 - 3.9, mix(-3.7, 3.2, rise), 3);
    S.other.rotation.set(
      (1 - rise) * -0.4,
      0.16 + 0.03 * Math.sin(t3 * 1.1) + (1 - rise) * 1.2 - 2 * Math.PI * smoother(prog(a, 0.06, 0.66)),
      0,
    );
    S.other.scale.setScalar(Math.max(0.01, small));
    S.other.mat.uniforms.uGain.value = mix(0.97, 0.78, night);
    if (a > 0) touch(S.other, R.tap - A, px(195, 538), a);
    else Math.abs(t - N.ask2) < 0.4 ? touch(S.other, N.ask2, px(107, 231), t) : touch(S.other, N.ask1, px(259, 231), t);
  }
  // The same gate for everybody: the bars make way for the pharmacy and slam on the scammer.
  if (t > N.bars - 0.32 && a < 0.6) {
    const ok = smooth(prog(t, N.clear - 0.24, N.clear)) * (1 - smoother(prog(t, N.ask2 - 0.05, N.ask2 + 0.3))),
      bad = smoother(prog(t, N.ask2 + 0.02, N.stop - 0.1)),
      pop = (at) => settle(t - at, 1.3, 8),
      gone = 1,
      lift = 15 * inC(prog(a, 0, 0.45));
    const f0 = prog(t, N.bars - 0.3, N.bars),
      up = smooth(prog(t, N.ask2, N.ask2 + 0.24)),
      f1 = prog(t, N.stop - 0.15, N.stop),
      y = 11 * (1 - f0 * f0) + 9 * up * (1 - f1 * f1);
    S.bars.forEach((b, i) => {
      const s = i ? 1 : -1;
      at3(b, XF + s * (1.4 + 1.55 * ok), y + lift, ZL + 0.9 * bad);
      b.rotation.z = -s * 0.14 * Math.sin(Math.PI * prog(t, N.clear - 0.24, N.clear + 0.1));
      squash(b, gone, t > N.stop - 0.01 ? t - N.stop : t - N.bars);
    });
    S.barm.uniforms.uEm.value.copy(col("#3fa4ff", 0.3 + 0.9 * bump(t - N.stop, 0.02, 0.2)));
    at3(
      S.cross,
      mix(XF - 3.7, XF, ok),
      mix(-2.4, mix(1.2, 2.0, ok), pop(N.bars - 0.05)) +
        hopY(t, N.clear - 0.24, N.clear, 1.1) +
        hopY(t, N.ask2 - 0.05, N.ask2 + 0.3, 1.0) -
        3.4 * out,
      ZL - 0.2,
    );
    S.cross.scale.setScalar(gone * (0.62 + 0.36 * ok + 0.2 * bump(t - N.clear, 0.03, 0.16)));
    S.cross.rotation.y = 0.3 * Math.sin(t3 * 0.9) + 2 * Math.PI * smooth(prog(t, N.clear - 0.24, N.clear + 0.25));
    S.cross.material.uniforms.uEm.value.copy(col("#16c07a", 0.12 + 0.3 * bump(t - N.clear, 0.04, 0.2)));
    at3(
      S.orb,
      mix(XF + 3.7 + 1.7 * ok, XF, bad),
      mix(-2, 1.0, pop(N.bars + 0.05)) + hopY(t, N.ask2 + 0.02, N.stop - 0.1, 1.4) + 0.7 * bad - 4.2 * out,
      ZL - 0.35 * bad,
    );
    S.orb.scale.setScalar(gone * (0.8 + 0.12 * bad + 0.05 * Math.sin(t3 * 7) * bad));
    S.orb.material.uniforms.uEm.value.copy(col("#ff2c18", 0.12 + 0.65 * night));
    if (night > 0) {
      at3(S.oglow, XF, 1.7, ZL - 0.6);
      S.oglow.material.uniforms.uK.value = 0.4 * night * bad * (1 - out);
      at3(S.orings, XF, 1.7, ZL - 0.7);
      S.orings.material.uniforms.uT.value = t3;
      S.orings.material.uniforms.uK.value = 0.7 * night * bad * (1 - out);
      at3(S.bglow, XF, 2.4, ZL - 1.2);
      S.bglow.scale.setScalar(15);
      S.bglow.material.uniforms.uK.value = (0.14 + 0.9 * bump(t - N.stop, 0.016, 0.15)) * night * (1 - out);
    }
    ripple(0, t, N.bars, XF, ZL, "#8fc4ee", 11, 0.55);
    ripple(2, t, N.clear, XF, ZL, "#16a56c", 15, 0.75);
    ripple(1, t, 46.25, XF, ZL, "#16a56c", 11, 0.4, 1.2);
    S.occ[5].set(XF - 1.4 - 1.55 * ok, ZL, 0.35, 0.6 * f0 * (1 - out) * (1 - up * (1 - f1)));
    S.occ[6].set(XF + 1.4 + 1.55 * ok, ZL, 0.35, 0.6 * f0 * (1 - out) * (1 - up * (1 - f1)));
  }
  if (t > N.bars - 0.32) S.occ[4].set(X8 - 3.9, 3, 1.3, 0.55 * rise * small);
  if (a > 0 && small > 0) agent(clock.film, small, night);
  // The answer, as big as it should be.
  const word = (g, at, end, slam, t) => {
    if (t < at - 0.2 || t > end + 0.6) {
      g.visible = false;
      return;
    }
    at3(g, XF, 5.55, ZL - 0.4);
    g.userData.l.forEach((h, i) => {
      const s = at + i * 0.035,
        e = prog(t, end + i * 0.025, end + 0.3 + i * 0.025);
      if (slam) {
        const f = prog(t, s - 0.13, s),
          a = t - s,
          q = a > 0 ? 0.14 * Math.exp(-a * 10) * Math.cos(a * 42) : 0;
        h.visible = f > 0 && e < 1;
        h.position.y = (1 - f * f) * 10 + 14 * inC(e);
        h.scale.set(1 + q * 0.6, 1 - q, 1);
        h.rotation.x = 0;
      } else {
        const k = settle(t - s + 0.12, 2.0, 8);
        h.visible = t > s - 0.12 && e < 1;
        h.position.y = (1 - k) * -3.0;
        h.rotation.x = (1 - k) * 1.5 - 1.6 * e;
        h.scale.setScalar(Math.max(0.01, Math.min(1, k * 1.2) * (1 - e)));
      }
    });
  };
  word(S.clear, N.clear, N.ask2, false, t);
  word(S.stopw, N.stop, 49.53, true, t3);
  S.dm.uniforms.uEm.value.copy(col("#ff2410", 0.16 + 0.5 * bump(t - N.stop, 0.02, 0.2)));
  if (t > N.stop && a < 0.6) {
    G.uShockC.value.copy(col(C.hot));
    const s = t - N.stop;
    G.uShock.value.set(XF, ZL, 1 + 32 * s, 1.0 * Math.exp(-s * 2.4) * night);
  }
  // Everyone else.
  G.uGrow.value.set(XF, ZL, w2 > 0 ? 0.8 + 20 * w2 + 60 * w2 * w2 : -1);
  G.uClear.value.set(X8, -8, 17, 1 - smoother(prog(t, 50.45, 51.2)));
  G.uFlat.value = smooth(prog(t, 51.3, N.flat + 0.75));
  G.uLogo.value = smooth(prog(t, N.flat, 53.85));
  G.uLogoC.value.set(XF, ZL, 7, 0);
  {
    const p1 = t - 51.0,
      p2 = t - N.play;
    if (p1 > 0 && t < N.solid) G.uPulse.value.set(XF, ZL, 1 + 55 * p1, 1);
    if (p2 > 0) {
      const again = t > 58.75 ? t - 58.75 : p2;
      G.uPulse.value.set(XF, ZL, 1 + 50 * again, 1);
    }
  }
  // Thousands of wallets click together into one sign, and the rest gather round to watch.
  G.uEdge.value = t > N.link ? 0.02 + outC(prog(t, N.link + 0.1, N.link + 0.9)) : 0;
  if (t > N.solid - 0.18) {
    const f = prog(t, N.solid - 0.18, N.solid),
      m = smoother(prog(t, N.solid + 0.2, N.solid + 0.9)),
      s = mix(7.05, 2.12, m),
      a = t - N.solid,
      beat = bump(t - 58.8, 0.05, 0.16);
    S.fin.visible = true;
    S.fin.position.set(XF - 24.3 * m, mix(mix(-9, 1.2, f * f), -0.45, m) + (a > 0 ? 1.4 * kick(a, 3, 6) : 0), ZL - 11.2 * m);
    S.fin.scale.setScalar(s);
    S.fbars.forEach((b, i) => {
      b.scale.setScalar(0.78 * (1 + 0.1 * beat));
      b.position.z = 1.0 + 2.2 * (hopY(t, 56.0 + i * 0.125, 56.35 + i * 0.125, 0.5) + hopY(t, 58.45 + i * 0.125, 58.8 + i * 0.125, 0.5));
    });
    S.fname.userData.l.forEach((h, i) => {
      const k = settle(t - N.solid - 0.52 - i * 0.055, 1.9, 7.5);
      h.visible = t > N.solid + 0.52 + i * 0.055;
      const up = Math.abs(1 - k); // a letter bounces on the ground, never through it
      h.position.z = up * 6;
      h.scale.setScalar(Math.max(0.01, clamp(k * 1.4)));
      h.rotation.x = up * -0.9;
    });
    ripple(0, t, N.solid, XF, ZL, "#8fc4ee", 62, 0.6, 1.3);
    ripple(1, t, 56.4, XF - 24.3, ZL - 11.2, "#8fc4ee", 70, 0.4, 2.0);
    ripple(3, t, 58.8, XF - 24.3, ZL - 11.2, "#8fc4ee", 70, 0.5, 2.0);
  }
}

/** An AI agent with three payments to make. It asks the same contract, and listens. */
function agent(t, small, night) {
  const X = mix(X8 + 5.15, XF, smoother(prog(t, R.done, A + 5.3))), // the light starts under its feet
    Z = ZL,
    a = t - A,
    no = smooth(prog(t, R.no - 0.12, R.no + 0.06)) * (1 - smooth(prog(t, R.done - 0.35, R.done))),
    yes = kick(t - R.a1, 2.6, 5),
    hm = smooth(prog(t, R.a2 - 0.05, R.a2 + 0.12)) * (1 - smooth(prog(t, R.no - 0.25, R.no - 0.08))),
    asks = smooth(prog(t, R.tap - 0.3, R.tap)) * (1 - smooth(prog(t, R.no - 0.2, R.no))),
    joy = hopY(t, A + 5.0, A + 5.42, 1.0) + hopY(t, A + 5.46, A + 5.8, 0.5);
  // It drops in, lands on its hands' width of air, and stays afloat.
  const fall = prog(t, R.land - 0.34, R.land),
    down = t - R.land,
    y =
      11 * (1 - fall * fall) -
      0.42 * Math.max(0, kick(down, 1.9, 6)) +
      (down > 0 ? 0.07 * Math.sin(t * 2.6) * smooth(prog(down, 0.5, 1)) : 0) +
      joy,
    q = down > 0 ? 0.16 * Math.exp(-down * 8) * Math.cos(down * 30) : -0.08 * fall;
  // The head: looks at the page, nods, wonders, and then shakes: no.
  const shake =
      t > R.no
        ? Math.sin(2 * Math.PI * 2.35 * (t - R.no)) * smooth(prog(t, R.no, R.no + 0.08)) * (1 - smooth(prog(t, R.no + 0.95, R.no + 1.35)))
        : 0,
    look = asks * (1 - no);
  if (fall > 0) {
    at3(S.bot, X, y * 1, Z);
    S.bot.scale.set(small * (1 + 0.6 * q), small * (1 - q), small * (1 + 0.6 * q));
    S.bot.rotation.y = -0.2 - 0.12 * look + 0.1 * no;
    S.head.position.set(0, 3.55 + 0.05 * Math.sin(t * 2.6 + 0.7) - 0.16 * Math.max(0, yes), 0);
    S.head.rotation.set(0.06 + 0.34 * Math.max(0, yes) - 0.05 * no, -0.34 * look + 0.5 * shake, -0.17 * hm + 0.05 * shake);
    S.torso.position.set(0, 1.18, -0.05);
    S.torso.rotation.y = 0.12 * shake;
    const wave = smooth(prog(t, R.done + 0.05, R.done + 0.3)),
      up = Math.max(no, 0);
    S.hands.forEach((h) => {
      const s = h.userData.s,
        stop = s < 0 ? up : 0; // the hand nearest the scam goes up
      h.position.set(
        s * (1.72 + 0.14 * wave) - 0.25 * stop,
        1.12 + 0.07 * Math.sin(t * 2.6 + 1.4 + s) + 1.0 * stop + 1.15 * wave * (s > 0 ? 1 : 0.6) + 0.14 * yes,
        0.35 + 1.15 * stop,
      );
      h.rotation.set(0, 0, s * -0.12 + s * wave * (-0.35 + 0.35 * Math.sin(t * 17)));
      h.scale.setScalar(1 + 0.25 * stop + 0.12 * bump(t - R.no, 0.03, 0.12));
    });
    // The eyes: on, a blink, wide, narrow.
    const on = smooth(prog(t, R.land + 0.02, R.land + 0.12)) * (1 - bump(t - R.land - 0.16, 0.02, 0.03)),
      blink = [A + 1.42, A + 2.42, A + 4.6].reduce((k, b) => k * (1 - 0.92 * Math.sin(Math.PI * prog(t, b, b + 0.13))), 1);
    S.eyes.forEach((e) => {
      const s = e.userData.s;
      e.scale.set(1 + 0.1 * no, Math.max(0.05, (0.12 + 0.88 * on) * blink * mix(1, 0.62, no) * (1 + 0.12 * hm * s)), 1);
      e.rotation.z = s * -0.36 * no;
      e.position.x = s * (0.46 + 0.05 * no) - 0.16 * look;
    });
    S.eyem.uniforms.uCol.value.copy(col(C.blue)).lerp(col("#ff5a3c"), no);
    S.eyem.uniforms.uEm.value.copy(col("#3fa4ff", 0.9 * on)).lerp(col("#ff2410", 1.1), no);
    const ping = asks * (0.5 + 0.5 * Math.sin(t * 21));
    S.tipm.uniforms.uEm.value.copy(col("#3fa4ff", 0.35 + 1.5 * ping)).lerp(col("#ff2410", 1.1), no);
    at3(S.botglow, X, 3.2, Z - 2.2);
    S.botglow.material.uniforms.uC.value.copy(col("#4aa8ff")).lerp(col("#ff3a20"), no);
    S.botglow.material.uniforms.uK.value =
      night * small * smooth(prog(down, 0, 0.2)) * (0.2 + 0.12 * asks + 0.2 * no + 0.5 * bump(t - R.no, 0.02, 0.18));
    S.occ[5].set(X, Z, 1.5, 0.6 * fall * small);
  }
  // It asks: light runs along the floor to the phone.
  if (asks > 0) wire(0, X - 0.6, -0.6, X8 - 3.4, -0.6, 0.9, "#8fd0ff", 1.1 * asks, t * 1.9, 3);
  // Each answer jumps out of its row on the page.
  S.says.forEach((g, i) => {
    const at = [R.a1, R.a2, R.no][i],
      u = prog(t, at - 0.2, at + 0.06),
      e = smooth(u),
      b = t - at - 0.06,
      off = inC(prog(t, R.done + 0.12 - i * 0.07, R.done + 0.5 - i * 0.07)),
      from = V3(X8 - 3.9, 3.2, 3).add(px(195, [330, 443, 557][i]));
    if (u <= 0 || off >= 1) return;
    const k = b > 0 ? kick(b, 3.1, 7) : 0,
      last = i === 2 ? 1 : 0;
    at3(
      g,
      mix(from.x, X8 + 0.12 + 0.14 * last * no, e) + 0.06 * Math.sin(t * 1.3 + i) + 0.35 * k,
      mix(from.y, 4.95 - i * 1.6, e) + 0.55 * Math.sin(Math.PI * u) + 0.03 * Math.sin(t * 1.9 + i * 2) - 9 * off,
      mix(3.3, 3.5 + 0.35 * last * no, e) + 0.9 * Math.sin(Math.PI * u),
    );
    g.scale.setScalar(mix(0.42, 1 + 0.06 * last * no - 0.05 * (1 - last) * no, e) * (1 + 0.05 * bump(b, 0.02, 0.09)));
    g.rotation.set(0.5 * off, 0.13 * e + (1 - e) * 0.5 + 0.1 * k, last * 0.03 * shake);
    g.userData.m.uniforms.uEm.value.copy(col(g.userData.ink, 0.03 + 0.26 * bump(b, 0.02, 0.14) + 0.1 * last * no));
  });
  if (t > R.no) {
    const s = t - R.no;
    G.uShockC.value.copy(col(C.hot));
    G.uShock.value.set(X, Z, 1 + 26 * s, 0.9 * Math.exp(-s * 2.8) * night);
  }
  // Its own light: white on the shell, then red.
  const k = smooth(prog(a, 0.1, 0.7));
  light(1, X - 1, 7.4, 8.5, 6.5, "#fff1e2", 1.25 * k);
  light(2, X + 3.4, 4.4, 5.2, 5, no > 0.02 ? C.hot : "#4aa8ff", (1.2 + 1.8 * no) * k);
  light(3, X8 - 1.5, 4.0, 8.0, 5, "#fff4e4", 0.8 * k);
  light(4, X - 2.6, 3.0, 5.4, 4, no > 0.02 ? C.hot : "#4aa8ff", (0.7 + 1.2 * no) * k);
  G.uRimR.value.copy(col("#4aa8ff", 0.7)).lerp(col(C.hot, 0.8), no);
}

// ---------- words on top ----------
const ws = (s, at) => s.split(" ").map((w, i) => [w, at[i]]);
export const CAP2 = [
  {
    film: true,
    at: 13.48,
    end: 15.5,
    y: 826,
    size: 96,
    ink: C.ink,
    words: ws("Scam protection for Stellar wallets.", [0, 0.35, 0.87, 0.98, 1.32]),
  },
  {
    film: true,
    at: 15.74,
    end: 18.62,
    y: 806,
    size: 84,
    ink: C.ink,
    words: ws("Stop a scammer once, <br> warn every wallet that checks.", [0, 0.28, 0.33, 0.74, 0, 1.13, 1.46, 1.8, 2.17, 2.36]),
  },
  {
    at: 16.1,
    end: 18.25,
    y: 96,
    left: 800,
    size: 108,
    ink: C.ink,
    words: ws("Everyday payments <br> go straight through.", [0, 0.44, 0, 0.82, 0.96, 1.3]),
  },
  {
    at: 18.6,
    end: 20.6,
    y: 78,
    size: 108,
    ink: C.ink,
    words: ws("Families already pay <br> this pharmacy.", [0, 0.58, 0.88, 0, 1.1, 1.3]),
  },
  {
    at: 21.45,
    end: 24.72,
    y: 62,
    size: 84,
    ink: "#fff",
    words: ws(
      "Before money moves, the app asks <br> a shared contract on Stellar.",
      [0, 0.2, 0.42, 1.12, 1.27, 1.5, 0, 1.8, 1.86, 2.2, 2.76, 2.88],
    ),
  },
  { at: 25.54, end: 28.1, y: 64, size: 84, ink: "#fff", words: ws("The contract on Stellar answers:", [0, 0.08, 0.24, 0.32, 0.46]) },
  { at: 28.5, end: 30.85, y: 70, size: 112, ink: "#fff", words: ws("A warning is hard to fake.", [0.03, 0.09, 0.6, 0.73, 0.95, 1.04]) },
  {
    at: 31.1,
    end: 35.05,
    y: 62,
    size: 84,
    ink: "#fff",
    words: ws(
      "Only a real payment counts, <br> blocked by a family with money at stake.",
      [0, 0.36, 0.42, 0.72, 1.08, 0, 1.83, 2.22, 2.35, 2.4, 2.84, 3.0, 3.26, 3.38],
    ),
  },
  {
    at: 36.3,
    end: 37.82,
    y: 270,
    left: 880,
    size: 128,
    ink: C.ink,
    words: ws("Her daughter <br> shares <br> the warning.", [0.1, 0.2, 0, 0.55, 0, 0.93, 1.01]),
  },
  {
    at: 39.62,
    end: 42.55,
    y: 250,
    left: 930,
    size: 116,
    ink: C.ink,
    words: ws(
      "The link asks <br> the network, <br> not the person <br> who sent it.",
      [0, 0.07, 0.35, 0, 0.77, 0.86, 0, 1.6, 1.77, 1.84, 0, 2.27, 2.36, 2.65],
    ),
  },
  {
    at: 42.92,
    end: 44.36,
    y: 330,
    left: 1060,
    size: 124,
    ink: C.ink,
    words: ws("A different <br> wallet <br> asks too.", [0.05, 0.1, 0, 0.44, 0, 0.68, 1.0]),
  },
  { at: 44.42, end: 46.95, y: 62, left: 800, glide: 115, size: 104, ink: C.ink, words: ws("The pharmacy:", [0, 0.1]) },
  { film: true, at: 50.13, end: 50.45, y: 62, left: 815, size: 104, ink: C.ink, words: ws("The scammer:", [0, 0.12]), stay: 52.5 },
  {
    film: true,
    at: A + 0.38,
    end: A + 2.22,
    y: 44,
    left: 590,
    size: 96,
    ink: "#fff",
    words: ws("An AI agent asks first, too.", [0, 0.13, 0.51, 0.91, 1.25, 1.53]),
  },
  {
    film: true,
    at: A + 2.42,
    end: A + 4.7,
    y: 54,
    left: 590,
    size: 78,
    ink: "#fff",
    words: ws("And it refuses to pay the scammer.", [0, 0.14, 0.23, 0.84, 0.93, 1.16, 1.23]),
  },
  {
    at: 50.45,
    end: 52.75,
    y: 64,
    size: 112,
    ink: C.ink,
    words: ws("One block warns <br> every wallet that checks.", [0, 0.25, 0.5, 0, 0.8, 1.0, 1.15, 1.25]),
  },
];
/** The small print, whenever nothing bright sits under it. */
export function noteAt(t) {
  let n = smooth(prog(t, 5.3, 5.8));
  for (const [a, b] of [
    [7.95, 9.85],
    [15.95, 17.3],
    [20.55, 21.5],
    [35.35, 38.1],
    [39.5, 44.75],
    [52.6, 54.9],
  ])
    n *= 1 - smooth(prog(t, a, a + 0.2)) * (1 - smooth(prog(t, b, b + 0.3)));
  return n;
}
/** The last picture: where to go. */
export function titles(t) {
  if (t < N.link - 0.1) return "";
  const P = N.play,
    k = (at, f = 1.7, d = 8) => settle(t - at, f, d),
    inn = (at) => `opacity:${smooth(prog(t, at, at + 0.12)).toFixed(3)};transform:translateY(${((1 - k(at)) * 60).toFixed(2)}px)`,
    press = bump(t - 58.78, 0.06, 0.12);
  return (
    `<div class="url" style="${inn(N.link)}">stellar-pause.vercel.app</div>` +
    `<div class="try" style="opacity:${smooth(prog(t, P, P + 0.1)).toFixed(3)};transform:translateX(-50%) scale(${(Math.max(0.01, 0.6 + 0.4 * k(P + 0.02, 1.9, 8)) * (1 - 0.05 * press)).toFixed(4)})">Play it yourself</div>` +
    `<div class="sub">${[
      ["About a minute.", P + 0.8],
      ["No wallet.", P + 1.85],
      ["No sign-up.", P + 2.56],
    ]
      .map(([s, at]) => `<span style="${inn(at)}">${s}</span>`)
      .join(" ")}</div>`
  );
}
