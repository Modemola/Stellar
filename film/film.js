// The film, second by second. Everything on screen is a function of time, so
// any moment can be drawn on its own.
import * as T from "three";
import { TTFLoader } from "three/addons/loaders/TTFLoader.js";
import { Font } from "three/addons/loaders/FontLoader.js";
import { C, Film, G, HORIZON, col, glow, solid, sparks } from "./look.js";
import {
  BAR1,
  BAR2,
  BX,
  M,
  ORB,
  S,
  TZ,
  V3,
  XC,
  ZC,
  add,
  bump,
  clamp,
  clock,
  halo,
  inC,
  kick,
  letters,
  light,
  mesh,
  mix,
  outC,
  outQ,
  path,
  phone,
  prog,
  props,
  px,
  root,
  sceneAt,
  setFont,
  settle,
  sheet,
  slab,
  smooth,
  smoother,
  touch,
  world,
} from "./kit.js";
import { CAP2, buildRest, footage2, noteAt, poseRest, titles } from "./scenes.js";

export { M };
let film, rec, ui;

function build() {
  const floor = mesh(
    new T.PlaneGeometry(1800, 1800),
    solid({ color: "#111", uniforms: { uOcc: { value: Array.from({ length: 7 }, () => new T.Vector4(0, 0, 1, 0)) } } }, { FLOOR: 1 }),
    world,
  );
  floor.rotation.x = -Math.PI / 2;
  floor.frustumCulled = false;
  world.userData.floor = floor;
  S.occ = floor.material.uniforms.uOcc.value;
  const sky = mesh(
    new T.SphereGeometry(300, 32, 16),
    glow(
      "float h = max(vUv.y, 0.0); vec3 top = mix(vec3(0.005, 0.005, 0.007), vec3(0.23, 0.55, 0.90), uT * uT); float s = mix(smoothstep(0.0, 0.62, h), smoothstep(0.015, 0.36, h) * 0.92, uT); vec3 d = normalize(vec3(-0.62, 0.0, 0.0)); gl_FragColor = vec4(mix(horizon(uT), top, s), 1.0);",
      {},
      { blending: T.NoBlending, head: HORIZON },
    ),
  );
  sky.material.side = T.BackSide;
  sky.material.transparent = false;
  sky.renderOrder = -10;
  sky.userData.noShadow = true;
  S.sky = sky;

  S.ada = add(phone());
  S.tolu = add(phone());

  // The caller's words, on both sides of Ada's phone.
  const words = (hex, em) => solid({ color: hex, rough: 0.42, glow: hex, glowK: em, rim: C.hot, rimK: 0.25, fres: 2 });
  S.wm = words("#f4f1ec", 0.5);
  S.wm2 = words("#f4f1ec", 0.5);
  const fit = (size, max, ...l) => size * Math.min(1, max / Math.max(...l.map((s) => letters(s, size, { mat: S.wm }).userData.w))),
    Z2 = fit(1.5, 4.4, "while", "I’m on", "line.");
  const side = (lines, size, right, mat, max, lead = 1.2) => {
    size = fit(size, max, ...lines);
    const g = new T.Group();
    lines.forEach((s, i) => {
      const l = letters(s, size, { mat, left: right, right: !right });
      l.position.y = ((lines.length - 1) / 2 - i) * size * lead - size * 0.34;
      g.add(l);
    });
    root.add(g);
    return g;
  };
  S.w = [
    { l: side(["Do it"], 1.7, false, S.wm, 4.2), r: side(["now,"], 1.7, true, S.wm, 4.2), a: M.call + 0.02, b: M.now, out: M.line - 0.04 },
    {
      l: side(["while", "I’m on"], Z2, false, S.wm, 4.3),
      r: side(["the", "line."], Z2, true, S.wm, 4.3),
      a: M.line,
      b: M.line + 0.38,
      out: M.dont - 0.06,
    },
    {
      l: side(["And", "don’t", "tell"], 1.7, false, S.wm2, 3.6),
      r: side(["your", "family."], 1.7, true, S.wm2, 3.62, 1.42),
      a: M.dont,
      b: M.your,
      out: M.turn,
    },
  ];
  S.rings = halo(
    C.hot,
    0,
    30,
    "float d = r * 15.0; float s = 0.0; for (int i = 0; i < 5; i++) { float q = uT * 1.05 - float(i) * 0.62; float rr = 1.7 + mod(q, 3.1) * 3.6; float a = smoothstep(0.0, 0.25, mod(q, 3.1)) * pow(1.0 - mod(q, 3.1) / 3.1, 1.6); s += a * (exp(-pow((d - rr) / 0.05, 2.0)) + 0.22 * exp(-pow((d - rr) / 0.45, 2.0))); } s += 0.22 * exp(-d * d * 0.05); gl_FragColor = vec4(uC * uK * s * smoothstep(0.0, 1.2, vY), 1.0);",
    {},
  );

  // The money.
  S.gold = solid(
    { color: "#f3b93a", rough: 0.24, metal: 0.82, shine: 1.4, rim: "#ffd98a", rimK: 0.35, fres: 2.4, glow: "#e08a12", glowK: 0.1 },
    { GRAD: 1 },
  );
  S.money = add(letters("$900", 2.3, { mat: S.gold, depth: 0.55, ls: -0.02 }));
  S.money.userData.l.forEach((h) => h.children[0].geometry.translate(0, -2.3 * 0.36, 0));
  S.mglow = halo("#ffa928", 0, 9);
  S.trail = add(
    sparks(
      700,
      `
    float te = uA + aS.x * (uB - uA); float age = uT - te; float u = clamp((te - ${5.08}) / ${(M.slam - 5.08).toFixed(3)}, 0.0, 1.0); float life = 0.35 + aS.y * 1.5;
    vec3 o = vec3(1.6 + ${(XC - 1.6).toFixed(2)} * pow(u, 2.4) - 2.0 + (aS.w - 0.5) * 5.0, mix(2.2, 1.75, u) + (aS.z - 0.5) * 1.8, mix(5.2, 3.0, smoothstep(0.0, 1.0, u)) + (fract(aS.y * 7.3) - 0.5) * 1.0);
    vec3 v = vec3(5.0 + 34.0 * u * aS.z, (aS.w - 0.35) * 4.2, (fract(aS.z * 5.1) - 0.5) * 5.0); float dr = (1.0 - exp(-age * 2.6)) / 2.6;
    p = o + v * dr + vec3(0.0, -1.1 * age * age, 0.0); p.y = max(p.y, 0.05); size = 0.035 + 0.075 * aS.w * aS.w; vA = step(0.0, age) * pow(max(1.0 - age / life, 0.0), 1.3) * 2.6;`,
      { uA: { value: 5.08, type: "float" }, uB: { value: M.slam, type: "float" } },
      3,
    ),
  );
  S.trail.userData.noShadow = true;
  S.burst = add(
    sparks(
      260,
      `float age = uT; vec3 v = normalize(vec3(aS.x - 0.5, aS.y - 0.42, aS.z * 0.9 + 0.12)) * (3.0 + 13.0 * aS.w); p = uO + v * (1.0 - exp(-age * 3.4)) / 3.4 + vec3(0.0, -2.0 * age * age, 0.0); size = 0.03 + 0.06 * aS.x; vA = step(0.0, age) * pow(max(1.0 - age / (0.4 + aS.y * 0.7), 0.0), 1.4) * 3.0;`,
      { uO: { value: V3(0, 0, 0), type: "vec3" } },
      5,
    ),
  );
  S.burst.userData.noShadow = true;

  // Lamps along the road to the scammer: they make the speed visible, and turn red.
  S.lamps = [];
  for (let i = 0; i < 9; i++) {
    const x = 9 + i * 4.6,
      k = i / 8,
      m = mesh(
        new T.PlaneGeometry(1.5, 5.2 + (i % 2) * 1.6),
        new T.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          side: T.DoubleSide,
          blending: T.CustomBlending,
          blendSrc: T.OneFactor,
          blendDst: T.OneFactor,
          uniforms: { uEm: { value: new T.Vector3() }, uStep: G.uStep },
          vertexShader: "varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
          fragmentShader:
            "precision highp float; varying vec2 v; uniform vec3 uEm; uniform float uStep; void main(){ float x = (v.x - 0.5) * 1.5, w = 0.0008 + uStep * uStep * 0.6; float k = (exp(-x * x / (2.0 * w)) * 2.0 * sqrt(0.0008 / w) + exp(-abs(x) * 9.0) * 0.16 * smoothstep(0.75, 0.4, abs(x))) * smoothstep(0.0, 0.06, v.y) * pow(1.0 - v.y, 1.4) * 1.5; gl_FragColor = vec4(uEm * k, 1.0); }",
        }),
      );
    m.userData.noShadow = true;
    m.position.set(x, (5.2 + (i % 2) * 1.6) / 2, ZC - 3.6);
    m.userData.c = new T.Vector3().lerpVectors(col("#ffb13a", 2.2), col(C.hot, 2.4), k);
    S.lamps.push(m);
  }
  // The two bars of the logo.
  S.barm = solid({ color: C.blue, rough: 0.22, glow: "#3fa4ff", glowK: 0.2, rim: "#aedcff", rimK: 0.28, fres: 2.6 });
  const bar = new T.CapsuleGeometry(0.75, 3.25, 14, 40);
  bar.translate(0, 2.375, 0);
  S.bars = [mesh(bar, S.barm), mesh(bar, S.barm)];
  S.bglow = halo("#4aa8ff", 0, 15);
  S.grit = add(
    sparks(
      420,
      `float age = uT; float a = aS.x * 6.2832; float sp = 4.0 + 17.0 * aS.y * aS.y; float dr = (1.0 - exp(-age * 5.0)) / 5.0; p = vec3(uO.x + (aS.w > 0.5 ? 1.4 : -1.4) + cos(a) * (0.75 + sp * dr), 0.06 + (1.0 + 9.0 * aS.z * aS.z) * dr - 1.5 * age * age, uO.z + sin(a) * (0.75 + sp * dr)); size = 0.03 + 0.09 * aS.w * aS.z; vA = step(0.0001, age) * 1.7 * uF;`,
      { uO: { value: V3(BX, 0, ZC), type: "vec3" }, uF: { value: 1, type: "float" } },
      9,
    ),
  );
  S.grit.material.uniforms.uC.value = col("#9ad4ff");
  S.grit.userData.noShadow = true;

  // The scammer: the same red circle as on the call.
  S.orb = mesh(
    new T.SphereGeometry(1.2, 56, 40),
    solid({ color: C.red, rough: 0.3, glow: "#ff2c18", glowK: 0.75, rim: "#ffb09a", rimK: 0.9, fres: 2.6 }),
  );
  S.oglow = halo(C.hot, 0, 13);
  S.orings = halo(
    C.hot,
    0,
    16,
    "float d = r * 8.0, s = 0.0; for (int i = 0; i < 3; i++) { float q = mod(uT * 0.9 + float(i) * 0.5, 1.5) / 1.5; s += pow(1.0 - q, 1.5) * smoothstep(0.0, 0.1, q) * (exp(-pow((d - 1.3 - q * 5.0) / 0.045, 2.0)) + 0.2 * exp(-pow((d - 1.3 - q * 5.0) / 0.35, 2.0))); } gl_FragColor = vec4(uC * uK * s, 1.0);",
  );

  S.dust = add(
    sparks(
      420,
      `vec3 q = fract(aS.xyz + vec3(0.004, 0.011, 0.007) * uT * (0.4 + aS.w) - uO / vec3(34.0, 11.0, 24.0)); p = uO + (q - vec3(0.5, 0.0, 0.5)) * vec3(34.0, 11.0, 24.0); p.y = q.y * 11.0; size = 0.018 + 0.03 * aS.w * aS.w; vA = 0.35 * (0.3 + aS.x) * smoothstep(0.0, 0.1, q.y);`,
      { uO: { value: V3(0, 0, 0), type: "vec3" } },
      11,
    ),
  );
  S.dust.material.uniforms.uC.value = col("#ffd9c8");
  S.dust.userData.noShadow = true;

  // The wall of light that runs outward from Tolu's thumb.
  S.wall = mesh(
    new T.CylinderGeometry(1, 1, 1, 128, 1, true),
    glow("float h = vUv.y * 0.5 + 0.5; gl_FragColor = vec4(uC * uK * (pow(1.0 - h, 3.0) + 0.9 * exp(-h * 26.0)), 1.0);", {
      uC: { value: V3(0.55, 0.8, 1.0) },
    }),
  );
  S.wall.geometry.translate(0, 0.5, 0);
  S.wall.userData.noShadow = true;
  S.wall.frustumCulled = false;

  // Every other wallet, asleep until the warning reaches it.
  const wg = slab(1.36, 2.0, 0.26, 0.1, 0.035, 4);
  wg.translate(0, 1.0, 0);
  const inst = new T.InstancedBufferGeometry();
  inst.setAttribute("position", wg.attributes.position);
  inst.setAttribute("normal", wg.attributes.normal);
  inst.setAttribute("uv", wg.attributes.uv);
  const I = [],
    J = [];
  let s = 4242;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = -4; i < 48; i++)
    for (let j = -22; j < 8; j++) {
      const x = i * 2.6 + (rnd() - 0.5) * 0.5,
        z = j * 3.4 + (rnd() - 0.5) * 0.7,
        near = x > BX - 62;
      if (!near && (z > -2 || z < -44)) continue;
      if (z > (x < XC - 9 ? -1.4 : -2.6) && z < 7.6 && x < ORB + 18) continue;
      if (Math.hypot(x - BX, z - TZ) < 5.2 || (z > 0 && Math.abs(x) < 9)) continue;
      if (z > 7 && x < BX - 40) continue;
      if (z > 7 && z < 19 && x > BX - 3 && x < ORB + 5) continue;
      I.push(x, z, (rnd() - 0.5) * 0.22, rnd());
      J.push(0.92 + rnd() * 0.2, z > 0 ? 0.0 : 1.0);
    }
  inst.setAttribute("aI", new T.InstancedBufferAttribute(new Float32Array(I), 4));
  inst.setAttribute("aJ", new T.InstancedBufferAttribute(new Float32Array(J), 2));
  inst.instanceCount = I.length / 4;
  S.wallets = mesh(inst, solid({ color: "#222", rough: 0.4 }, { INST: 1 }));
  S.wallets.frustumCulled = false;
  const bg = new T.IcosahedronGeometry(0.19, 3),
    bi = new T.InstancedBufferGeometry();
  bg.scale(1, 1, 0.55);
  for (const k of ["position", "normal", "uv"]) bi.setAttribute(k, bg.attributes[k]);
  bi.setAttribute("aI", inst.attributes.aI);
  bi.setAttribute("aJ", inst.attributes.aJ);
  bi.instanceCount = inst.instanceCount;
  S.badges = mesh(bi, solid({ color: "#e0301e", rough: 0.35, glow: "#ff2a14", glowK: 0.25 }, { INST: 1, BADGE: 1 }));
  S.badges.frustumCulled = false;
  S.badges.userData.noShadow = true;
}

// ---------- the real app, on the phones ----------
let clip0;
const shots = {};
/** What each phone shows at this second: [moment in the footage]. */
function footage(t) {
  const m = rec.marks,
    send = rec.taps.filter((x) => x.sel === "#btn-send")[1],
    block = rec.taps.find((x) => x.sel === "#g-block");
  const ada = t < M.turn + 0.2 ? m.lastline + 0.2 + t * 0.9 : t < M.press + 0.18 ? send.t - (M.press - t) : send.t + 0.2;
  const tolu = t < M.block ? block.t - (M.block - t) : t < M.block + 0.05 ? block.t - 0.02 : m.blocked + 1.1 + 1.3 * (t - M.block - 0.05);
  return { ada, tolu };
}
const frameAt = (t, name = "story") => {
  const f = rec.clips[name];
  let a = 0,
    b = f.length - 1;
  while (a < b) {
    const c = (a + b + 1) >> 1;
    if (f[c].t <= t) a = c;
    else b = c - 1;
  }
  return f[a].file;
};

// ---------- one moment ----------
const off = () => {
  for (const k of ["ada", "tolu", "rings", "money", "mglow", "burst", "trail", "bglow", "grit", "orb", "oglow", "orings", "wall"])
    S[k].visible = false;
  for (const o of props) o.visible = false;
  S.wallets.visible = S.badges.visible = true;
  G.uFog.value = 0.012;
  G.uFlat.value = G.uLogo.value = G.uEdge.value = 0;
  G.uGrow.value.z = -1;
  for (const b of S.bars) b.visible = false;
  for (const l of S.lamps) l.visible = false;
  for (const w of S.w) w.l.visible = w.r.visible = false;
  for (const o of S.occ) o.w = 0;
  for (const c of G.uLC.value) c.set(0, 0, 0);
  G.uRoad.value.y = 0;
  G.uShock.value.w = 0;
  G.uSweep.value = -2;
};
const PRESS = px(195, 756),
  BLOCK = px(118, 431),
  HOME = V3(0, 3.4, 0);
function moneyAt(t) {
  // from the button, out of the phone, and off to the scammer
  if (t < 5.08) {
    const u = outC(prog(t, M.press, 5.12));
    return V3(mix(0, 1.6, u * u), mix(HOME.y + PRESS.y, 2.25, u), mix(0.3, 5.2, u));
  }
  const u = prog(t, 5.08, M.slam),
    x = 1.6 + (XC - 1.6) * Math.pow(u, 2.4);
  return V3(x + (t > M.slam ? 0.42 * kick(t - M.slam, 5.5, 8) : 0), mix(2.25, 1.62, smooth(u)), mix(5.2, ZC, smooth(u)));
}
const pose = (film) => {
  clock.film = film;
  const t = sceneAt(film);
  return t < 11.35 ? opening(t) : poseRest(t, opening, off);
};
function opening(t) {
  off();
  G.uClear.value.w = 0;
  const night = 1 - prog(t, M.wave, M.wave + 0.9),
    still = t > M.slam2 + 0.06 ? M.slam2 + 0.06 + (Math.min(t, M.block) - M.slam2 - 0.06) * 0.02 + Math.max(0, t - M.block) * 1 : t; // time itself stops at the bars

  // Ada's phone, and the call closing in on her.
  const spin = smoother(prog(t, M.turn, M.turn + 0.5)),
    hit = (at, k = 1) => kick(t - at, 7, 9) * k;
  G.uWaveGlow.value = 1;
  S.dust.visible = true;
  S.ada.visible = t < 6;
  S.ada.position.set(0, HOME.y + 0.05 * Math.sin(t * 1.7), 0);
  S.ada.rotation.set(
    0.03 * Math.sin(t * 1.3) + 0.05 * hit(M.press),
    -0.16 + 0.12 * Math.sin(t * 0.9 + 0.4) + spin * (2 * Math.PI + 0.16),
    0.02 * Math.sin(t * 1.1) + hit(M.call, 0.03) + hit(M.now, 0.03) + hit(M.your, 0.04),
  );
  const press = bump(t - M.press + 0.06, 0.06, 0.12);
  S.ada.position.z = -0.25 * press;
  const tk = (p, at, ph, t) => {
    const d = t - at;
    ph.touch.visible = d > -0.26 && d < 0.32;
    ph.touch.position.set(p.x, p.y, 0.2);
    ph.touch.scale.setScalar(d < 0 ? mix(1.5, 0.84, outC((d + 0.26) / 0.26)) : mix(0.84, 1.7, outC(d / 0.32)));
    ph.touch.material.uniforms.uK.value = d < 0 ? smooth((d + 0.26) / 0.12) * 0.85 : 0.85 * (1 - smooth(d / 0.32));
  };
  tk(px(322, 760), M.press, S.ada, t);
  tk(px(172, 440), M.block, S.tolu, t);
  for (const [i, w] of S.w.entries()) {
    const close = i === 2 ? mix(0, 0.62, smooth(prog(t, w.a, w.out))) : 0.12 * prog(t, w.a, w.out),
      gone = i === 2 ? outC(prog(t, w.out, w.out + 0.28)) : smooth(prog(t, w.out, w.out + 0.2));
    for (const [g, at, sgn] of [
      [w.l, w.a, -1],
      [w.r, w.b, 1],
    ]) {
      const a = t - at,
        k = settle(a, 2.6, 11);
      g.visible = a > -0.001 && gone < 1;
      g.position.set(
        sgn * (1.86 + (1 - k) * 1.1 - close * 0.42 + (i === 2 ? gone * 16 : 0)),
        HOME.y + 0.05,
        -0.5 + (1 - outC(a / 0.14)) * 6.5 - (i === 2 ? 0 : gone * 9),
      );
      g.rotation.y = -sgn * (0.24 + 0.1 * close + (1 - k) * 0.5);
      const s = i === 2 ? 1 + 0.05 * close : 1 - gone;
      g.scale.setScalar(Math.max(0.001, s));
    }
  }
  S.wm.uniforms.uEm.value.copy(col("#fffaf4", 0.56));
  S.wm2.uniforms.uEm.value.copy(col("#fffaf4", 0.56));
  S.rings.visible = t < 5.3;
  S.rings.position.set(0, HOME.y + 1.05, -2.6);
  S.rings.material.uniforms.uT.value = t * 1.0 + 2.2;
  S.rings.material.uniforms.uK.value =
    (0.85 +
      0.8 * bump(t - M.call, 0.04, 0.2) +
      0.8 * bump(t - M.now, 0.04, 0.2) +
      1.0 * bump(t - M.dont, 0.04, 0.25) +
      1.1 * bump(t - M.your, 0.04, 0.3)) *
    (1 - smooth(prog(t, M.turn, M.turn + 0.4)));

  // The money.
  const mp = moneyAt(t),
    out = prog(t, M.press, M.press + 0.34),
    back = t > M.wave ? inC(prog(t, M.wave + 0.02, M.wave + 0.42)) : 0;
  S.money.visible = t > M.press && back < 1;
  S.money.scale.setScalar(Math.max(0.01, 0.06 + 0.94 * settle(out * 0.34, 2.1, 9)));
  const sp = clamp((t > M.slam ? 0 : Math.pow(prog(t, 5.08, M.slam), 1.4)) + back * 1.4),
    stopK = t > M.slam ? kick(t - M.slam, 5, 7) : 0;
  S.money.position.copy(mp);
  S.money.position.x -= back * 70;
  S.money.position.y += 0.07 * Math.sin((still - M.slam) * 2) * (t > M.slam ? 1 : 0);
  S.money.rotation.set(
    0.25 * (1 - out),
    mix(-1.2, 0.0, outC(prog(t, M.press, 5.3))) + 0.12 * smooth(prog(t, 5.1, 5.4)) * (1 - prog(t, 5.7, 6.2)),
    -0.1 * sp - 0.13 * stopK,
  );
  S.money.userData.l.forEach((h, i) => {
    h.position.x = h.userData.x + (i - 1.5) * (0.35 * sp * sp) - (i - 1.5) * 0.16 * stopK * 1.4;
    h.rotation.y = 0.16 * kick(t - M.slam - 0.02 * (3 - i), 4, 5);
  });
  S.mglow.position.copy(S.money.position);
  S.mglow.position.z -= 0.8;
  S.mglow.visible = S.money.visible;
  S.mglow.material.uniforms.uK.value = (0.14 + 0.3 * bump(t - M.press, 0.03, 0.18) + 0.16 * sp) * (1 - prog(t, 6.3, 6.6) * 0.5);
  S.burst.visible = t > M.press && t < 6;
  S.burst.material.uniforms.uT.value = t - M.press;
  S.burst.material.uniforms.uO.value.set(0, HOME.y + PRESS.y, 0.35);
  S.trail.visible = t > 5.08 && t < M.wave + 0.4;
  S.trail.material.uniforms.uT.value = Math.min(still, M.slam2 + 0.2);
  S.trail.material.uniforms.uK.value = 1 - prog(t, M.wave, M.wave + 0.3);

  for (const m of S.lamps) {
    m.visible = t > 4.9 && t < 6.6;
    const d = S.money.position.x - m.position.x;
    m.material.uniforms.uEm.value.copy(m.userData.c).multiplyScalar(0.1 + 1.0 * Math.exp(-Math.pow((d + 1.5) / (d > -1.5 ? 9 : 5), 2)));
  }
  G.uRoad.value.set(mp.x, t > 5 && t < 6.6 ? smooth(prog(t, 5.05, 5.4)) * (1 - smooth(prog(t, 6.3, 6.6))) : 0);
  // Two bars, one beat apart.
  [
    [M.slam, BAR1],
    [M.slam2, BAR2],
  ].forEach(([at, x], i) => {
    const b = S.bars[i],
      f = prog(t, at - 0.15, at),
      a = t - at,
      sq = a > 0 ? 0.2 * Math.exp(-a * 11) * Math.cos(a * 46) : 0;
    b.visible = t > at - 0.15;
    b.position.set(x, a < 0 ? (1 - f * f) * 26 : 0, ZC);
    b.scale.set(1 + sq * 0.7, 1 - sq, 1 + sq * 0.7);
  });
  const flashB = bump(t - M.slam, 0.016, 0.12) + bump(t - M.slam2, 0.016, 0.16),
    blockK = bump(t - M.block, 0.03, 0.25);
  S.barm.uniforms.uEm.value.copy(col("#3fa4ff", 0.16 + 1.1 * flashB + 0.8 * blockK));
  S.bglow.visible = t > M.slam - 0.02 && night > 0;
  S.bglow.position.set(BX, 2.4, ZC - 1.2);
  S.bglow.scale.setScalar(16);
  S.bglow.material.uniforms.uK.value = (0.24 + 1.0 * flashB) * night;
  S.grit.visible = t > M.slam && night > 0.02;
  S.grit.material.uniforms.uT.value = Math.max(0, still - M.slam2 + 0.06);
  S.grit.material.uniforms.uF.value = night;
  const rip = t - 10.62;
  G.uPulse.value.set(BX, ZC, rip > 0 ? 1 + 42 * rip : -1, 1);
  G.uShock.value.set(
    BX,
    ZC,
    Math.max(0, 1.0 + 34 * (still - M.slam2 + 0.05)),
    t > M.slam2 && night > 0 ? (0.35 + 0.9 * Math.exp(-(t - M.slam2) * 3)) * night : 0,
  );
  if (rip > 0) G.uShock.value.set(BX, ZC, 1 + 42 * rip, 0.5 * Math.exp(-rip * 1.6));

  // The scammer.
  const shut = smooth(prog(t, M.block + 0.05, M.block + 0.5)),
    pulse = 1 + 0.045 * Math.sin(still * 7);
  S.orb.visible = S.oglow.visible = t > 4.6;
  S.orb.position.set(ORB, mix(2.35, 0.42, shut), ZC);
  S.orb.scale.setScalar(pulse * mix(1, 0.34, shut));
  S.oglow.position.copy(S.orb.position);
  S.oglow.material.uniforms.uK.value = 0.6 * (1 - shut) * night;
  S.orings.visible = t > 4.6 && night > 0;
  S.orings.position.copy(S.orb.position);
  S.orings.material.uniforms.uT.value = still;
  S.orings.material.uniforms.uK.value = 0.9 * (1 - shut) * night;
  S.orb.material.uniforms.uEm.value.copy(col("#ff2c18", mix(0.75, 0.1, shut)));

  // Tolu's phone, and the wave of daylight that starts at her thumb.
  const rise = settle(t - M.rise, 0.9, 7.5),
    sink = (1.2 * smoother(prog(t, M.wave + 0.15, M.wave + 0.6)) + 6 * smoother(prog(t, M.wave + 0.8, M.wave + 1.35))) / 7.2;
  S.tolu.visible = t > M.rise && sink < 1;
  S.tolu.position.set(BX, mix(-3.6, 3.15, rise) - sink * 7.2, TZ - 0.12 * bump(t - M.block + 0.05, 0.05, 0.1));
  S.tolu.rotation.set(-0.04 + (1 - rise) * -0.5, 0.1 * Math.cos((t - M.rise) * 1.1) - 0.05, 0);
  const w = t - M.wave;
  G.uWave.value.set(BX, TZ, w > 0 ? 0.8 + 15 * w + 10.5 * w * w : -1, 5 + 5 * clamp(w * 0.6));
  G.uWaveGlow.value = 1.15 * (1 - 0.8 * smooth(prog(w, 1.2, 2.6)));
  const day = smooth(prog(w, 0.12, 0.95));
  G.uSky.value = day;
  S.sky.material.uniforms.uT.value = day;

  const wl = G.uWave.value.z;
  S.wall.visible = wl > 0 && w < 2.4;
  S.wall.position.set(BX, 0, TZ);
  S.wall.scale.set(Math.max(0.1, wl), 3.2 + 4 * clamp(w * 1.4), Math.max(0.1, wl));
  S.wall.material.uniforms.uK.value = 1.5 * smooth(prog(w, 0, 0.08)) * (1 - smooth(prog(w, 0.6, 2.3)));
  for (const p of [S.ada, S.tolu]) p.mat.uniforms.uGain.value = p === S.ada && t < M.turn + 0.25 ? 1.12 : mix(0.74, 0.97, day);
  G.uFill.value = t < M.press ? 0.05 : 0.42;
  G.uSweep.value =
    t > M.slam2 + 0.3 && t < M.block
      ? mix(-1.1, 1.3, smooth(prog(t, 6.75, 8.0)))
      : t > M.press && t < 5.9
        ? mix(-1.0, 1.4, prog(t, 4.85, 5.7))
        : -2;
  // Light.
  light(0, mp.x * (t > M.press ? 1 : 0) - 5, 9, 12, 14, "#fff2e6", t < M.press ? 0.2 : 0.85);
  light(1, 0, 3.4, 2.4, 3.2, t < M.turn + 0.2 ? "#ff6a50" : "#fff4e4", S.ada.visible ? (t < M.turn + 0.2 ? 0.5 : 1.1) : 0);
  light(
    2,
    t < 4.6 ? 0 : ORB,
    t < 4.6 ? 4.4 : S.orb.position.y,
    t < 4.6 ? -2.0 : ZC + 0.6,
    5.5,
    C.hot,
    t < 4.6 ? 2.3 * (0.7 + 0.5 * S.rings.material.uniforms.uK.value) : 4.2 * (1 - shut),
  );
  light(3, BX, 2.6, ZC + 1.4, 5, "#3fa4ff", (t > M.slam ? 1.5 + 6 * flashB : 0) * night);
  light(4, S.money.position.x + 1, 2.2, S.money.position.z - 1.4, 5.5, "#ffb638", S.money.visible ? 1.5 + 2.5 * sp : 0);
  light(5, BX, 4, TZ + 2.5, 3.5, "#fff4e4", S.tolu.visible ? 1.2 * rise * (1 - sink) : 0);
  G.uRimL.value.copy(col(C.hot, t < 4.6 ? 1.6 : 0.25));
  G.uRimR.value.copy(t < 4.6 ? col(C.hot, 1.6) : col(C.hot, 1.4));
  G.uTop.value = t < 4.6 ? 0.55 : 1.1;
  if (t > M.slam) {
    G.uRimL.value.copy(col("#ffb638", 0.4));
    G.uRimR.value.copy(col("#4aa8ff", 0.7));
  }
  const O = S.occ;
  O[0].set(0, 0, 1.4, S.ada.visible ? 0.35 : 0);
  O[1].set(BAR1, ZC, 0.3, S.bars[0].visible && t > M.slam ? 0.75 : 0);
  O[2].set(BAR2, ZC, 0.3, S.bars[1].visible && t > M.slam2 ? 0.75 : 0);
  O[3].set(S.money.position.x, S.money.position.z, 2.6, S.money.visible ? 0.45 : 0);
  O[4].set(ORB, ZC, 0.15, S.orb.visible ? 0.5 : 0);
  O[5].set(BX, TZ, 1.3, S.tolu.visible ? 0.6 * rise : 0);
  O[6].set(0, 0, 1, 0);

  // The camera follows the money.
  const base = t < M.press ? V3(0, HOME.y + PRESS.y, 0.3) : moneyAt(Math.min(t, M.slam)),
    by = HOME.y - base.y; // keys are relative to it
  const punch =
    0.32 *
    (bump(t - M.call - 0.02, 0.05, 0.16) + bump(t - M.now, 0.05, 0.16) + bump(t - M.dont, 0.05, 0.18) + 1.3 * bump(t - M.your, 0.05, 0.22));
  const q = path(
    [
      // t, position, target, field of view
      [0, -3.4, 1.0, 12.9, 0, 2.5, 0, 34],
      [0.86, -2.3, 1.5, 12.3, 0, 2.42, 0, 34],
      [1.1, 3.0, 3.3, 11.9, 0.1, 2.4, 0, 34],
      [2.36, 4.3, 3.5, 11.3, 0.15, 2.35, 0, 34],
      [2.62, -0.9, 1.9, 11.6, 0, 2.4, 0, 34],
      [M.turn - 0.05, 0.1, 2.3, 10.3, 0, 2.3, 0, 34],
      [M.press - 0.22, 0.55, 0.35, 3.55, 0.02, 0.22, 0, 34],
      [M.press + 0.03, 0.42, 0.3, 3.3, 0.02, 0.2, 0, 34],
      [5.0, -0.8, 0.75, 9.4, 0.3, 0.3, 0, 38],
      [5.32, -6.6, 1.5, 9.2, 3.2, 0.3, 0, 40],
      [5.75, -10.2, 1.7, 9.0, 5.2, 0.55, -0.4, 43],
      [6.2, -9.6, 1.9, 9.6, 5.4, 0.9, 0, 45],
      [M.slam + 0.16, -9.0, 1.9, 10.6, 5.2, 1.0, 0, 42],
      [6.72, -4.2, 1.8, 15.6, 3.9, 1.15, 0, 38],
      [7.1, 2.4, 1.6, 17.7, 4.95, 1.3, 0, 35],
      [M.rise, 4.4, 1.85, 18.4, 4.95, 1.4, 0, 35],
      [M.rise + 0.42, 6.2, 2.6, 17.6, 6.35, 2.55, 0, 35],
      [M.block + 0.04, 6.4, 2.7, 16.9, 6.35, 2.6, 0, 35],
      [9.3, 6.1, 2.6, 21.6, 6.35, 2.7, 0, 36],
      [9.95, 3.4, 2.7, 19.0, 6.35, 2.7, 0, 38],
      [10.7, 8.6, 5.2, 20.0, 6.35, 2.2, 0, 45],
      [11.9, 17.5, 6.9, 16.5, 6.9, 1.7, 0, 48],
    ],
    t,
  );
  const sh = (a, i) => a * (Math.sin(t * 71 + i * 2.1) + 0.6 * Math.sin(t * 113 + i * 4.7)),
    amp = 0.26 * bump(t - M.slam, 0.01, 0.09) + 0.3 * bump(t - M.slam2, 0.01, 0.1) + 0.05 * bump(t - M.press, 0.02, 0.15) + 0.018 * sp;
  const p = V3(base.x + q[0] + sh(amp, 0), base.y + q[1] + sh(amp, 1), base.z + q[2] - punch),
    tg = V3(base.x + q[3] + sh(amp * 0.6, 2), base.y + q[4] + sh(amp * 0.6, 3), base.z + q[5]);
  p.lerp(tg, 0.03 * smooth(prog(clock.film, 8.2, 9.8)) * (1 - smooth(prog(clock.film, 9.85, 10.55)))); // closer, while her daughter decides
  S.mglow.position.addScaledVector(V3(S.money.position.x - p.x, 0, S.money.position.z - p.z).normalize(), 4.8); // behind the numbers, seen from here
  for (const m of S.lamps) m.rotation.y = Math.atan2(p.x - m.position.x, p.z - m.position.z);
  S.sky.position.copy(p);
  S.dust.visible = night > 0;
  S.dust.material.uniforms.uO.value.copy(tg).setY(0);
  S.dust.material.uniforms.uT.value = still;
  S.dust.material.uniforms.uK.value = night * (0.6 + 0.4 * prog(t, 0, 1));
  const near =
    t < M.press + 0.1
      ? p.distanceTo(V3(0, base.y, 0.3))
      : t < M.rise + 0.1
        ? p.distanceTo(V3(tg.x, tg.y, ZC))
        : mix(p.distanceTo(V3(BX, 3, TZ)), p.distanceTo(V3(BX, 3, ZC)), smooth(prog(t, 9.1, 9.8)));
  return {
    p,
    t: tg,
    fov: q[6],
    roll:
      0.012 * Math.sin(t * 0.8) * night +
      path(
        [
          [0, 0.035],
          [0.86, 0.02],
          [1.1, -0.045],
          [2.36, -0.03],
          [2.62, 0.012],
          [3.87, 0],
        ],
        t,
      )[0] +
      sh(amp * 0.02, 4),
    focus: near,
    lens: t < 3.9 ? 0.03 : t < M.rise ? 0.045 : mix(0.05, 0.16, smooth(prog(t, M.wave + 0.2, 10))),
    mirror: night,
    bloom: mix(0.8, 0.35, day),
    bloomAt: mix(0.86, 1.2, day),
    vig: mix(0.75, 0.3, day) + (t < M.turn ? 0.25 * smooth(prog(t, M.dont, M.turn)) : 0),
    ca: 0.0006 + 0.006 * (bump(t - M.slam, 0.01, 0.1) + bump(t - M.slam2, 0.01, 0.12)),
    flash: 0.015 * flashB,
    sunAt: V3(BX, 0, 2),
    sunSize: 46,
    speed: sp,
  };
}

// ---------- words on top ----------
const NOTE =
  "The story is made up. The app on the phones is real, filmed on Stellar testnet. Most of the families counted are our own test runs.";
const CAP = [
  // at, until, line, word times
  {
    at: M.her,
    end: M.rise - 0.08,
    y: 92,
    size: 118,
    ink: "#fff",
    words: [
      ["Her", 0],
      ["money", 0.17],
      ["didn’t", 0.48],
      ["leave.", 0.74],
    ],
  },
  {
    film: true,
    at: 8.4,
    end: 9.74,
    y: 96,
    left: 60,
    size: 102,
    ink: "#fff",
    words: [
      ["Her", 0],
      ["<br>", 0],
      ["daughter", 0.2],
    ],
  },
  {
    film: true,
    at: 8.4,
    end: 9.74,
    y: 96,
    left: 1470,
    size: 102,
    ink: "#fff",
    words: [
      ["blocks", 0.58],
      ["<br>", 0],
      ["it.", 1.0],
    ],
  },
  {
    at: M.tap + 0.24,
    end: 11.45,
    y: 74,
    size: 116,
    ink: C.ink,
    words: [
      ["One", 0],
      ["tap", 0.05],
      ["warns", 0.3],
      ["<br>", 0],
      ["every", 0.59],
      ["wallet", 0.87],
      ["that", 1.18],
      ["checks.", 1.34],
    ],
  },
];
function overlay(film) {
  const scene = sceneAt(film);
  const day = G.uSky.value;
  let h = "";
  for (const c of [...CAP, ...CAP2]) {
    const t = c.film ? film : scene;
    if (t > c.at - 0.05 && t < (c.stay ?? c.end) + 0.25) {
      const end = c.stay ?? c.end,
        o = 1 - smooth(prog(t, end, end + 0.2));
      h +=
        `<div class="cap" style="top:${c.y}px;${c.left ? `text-align:left;left:${c.left + (c.glide ?? 0) * (1 - smooth(prog(t, c.at + 0.12, c.at + 0.5)))}px;` : ""}font-size:${c.size}px;color:${c.stay && day < 0.5 ? "#fff" : c.ink};opacity:${o}">` +
        c.words
          .map(([w, d]) => {
            const a = prog(t, c.at + d - 0.04, c.at + d + 0.3),
              k = outQ(a);
            return w === "<br>"
              ? w
              : `<span><b style="transform:translateY(${((1 - k) * 105).toFixed(2)}%) rotate(${((1 - k) * 5).toFixed(2)}deg)">${w}</b></span>`;
          })
          .join(" ") +
        "</div>";
    }
  }
  const n = noteAt(scene);
  if (n > 0)
    h += `<div id="note" style="opacity:${(n * 0.92).toFixed(3)};color:${day > 0.5 ? "#4c483f" : "#a5a19a"}"><span style="background:rgba(247,242,233,${(0.9 * smooth(prog(scene, 50.7, 51.0)) * (1 - prog(scene, 53, 54))).toFixed(3)});border-radius:20px;padding:7px 18px">${NOTE}</span></div>`;
  ui.innerHTML = h + titles(scene);
}

// ---------- the way in ----------
const cache = new Map();
async function texture(file) {
  if (cache.has(file)) {
    const v = cache.get(file);
    cache.delete(file);
    cache.set(file, v);
    return v;
  }
  const b = await createImageBitmap(await (await fetch("footage/" + file)).blob(), { imageOrientation: "flipY" }),
    x = new T.Texture(b);
  x.flipY = false;
  x.colorSpace = T.SRGBColorSpace;
  x.anisotropy = 8;
  x.minFilter = T.LinearMipmapLinearFilter;
  x.generateMipmaps = true;
  x.needsUpdate = true;
  cache.set(file, x);
  if (cache.size > 12) {
    const [k, v] = cache.entries().next().value;
    v.dispose();
    v.image.close?.();
    cache.delete(k);
  }
  return x;
}
const still = async (file) => {
  const x = new T.Texture(await createImageBitmap(await (await fetch(file)).blob(), { imageOrientation: "flipY" }));
  x.flipY = false;
  x.colorSpace = T.SRGBColorSpace;
  x.anisotropy = 8;
  x.needsUpdate = true;
  return x;
};
window.load = async (w, h) => {
  film = new Film(w, h);
  document.body.prepend(film.r.domElement);
  ui = document.getElementById("ui");
  ui.style.transform = `scale(${w / 1920})`;
  rec = await (await fetch("footage/rec.json")).json();
  setFont(new Font(new TTFLoader().parse(await (await fetch("schibsted-grotesk-900.ttf")).arrayBuffer())));
  await document.fonts.load("800 40px SG");
  build();
  buildRest(await still("card.png"));
  world.userData.noMirror = [S.plate];
  return 60;
};
/** Draw only the wallets that can be seen, or can throw a shadow into view. */
function simpler(m, geo) {
  const g = new T.InstancedBufferGeometry(),
    n = m.geometry.attributes.aI.array.length;
  for (const k of ["position", "normal", "uv"]) g.setAttribute(k, geo.attributes[k]);
  g.setAttribute("aI", new T.InstancedBufferAttribute(new Float32Array(n), 4));
  g.setAttribute("aJ", new T.InstancedBufferAttribute(new Float32Array(n / 2), 2));
  const o = new T.Mesh(g, m.material);
  o.frustumCulled = false;
  m.add(o);
  return o;
}
function cull(tiles, badges, views, only = false) {
  const g = tiles.geometry,
    all = (g.userData.all ??= { I: g.attributes.aI.array.slice(), J: g.attributes.aJ.array.slice() }),
    total = all.J.length / 2,
    k = [0, 0];
  if (!tiles.userData.far) {
    const s = slab(1.36, 2.0, 0.26, 0.1, 0.035, 3, 1),
      b = new T.IcosahedronGeometry(0.19, 1);
    s.translate(0, 1.0, 0);
    b.scale(1, 1, 0.55);
    tiles.userData.far = simpler(tiles, s);
    badges.userData.far = simpler(badges, b);
    badges.userData.far.userData.noShadow = true;
    badges.userData.far.geometry.setAttribute("aI", tiles.userData.far.geometry.attributes.aI);
    badges.userData.far.geometry.setAttribute("aJ", tiles.userData.far.geometry.attributes.aJ);
  }
  const to = [g, tiles.userData.far.geometry]; // beyond 30 steps a wallet is small enough for a simpler shape
  for (let i = 0; i < total; i++) {
    const x = all.I[i * 4],
      z = all.I[i * 4 + 1];
    if (only && !all.J[i * 2 + 1]) continue;
    const d = Math.min(...views.map((v) => v(x, z)));
    if (d === Infinity) continue;
    const w = d > 30 ? 1 : 0,
      A = to[w].attributes.aI.array,
      B = to[w].attributes.aJ.array,
      n = k[w]++;
    for (let j = 0; j < 4; j++) A[n * 4 + j] = all.I[i * 4 + j];
    B[n * 2] = all.J[i * 2];
    B[n * 2 + 1] = all.J[i * 2 + 1];
  }
  to.forEach((g) => (g.attributes.aI.needsUpdate = g.attributes.aJ.needsUpdate = true));
  g.instanceCount = badges.geometry.instanceCount = k[0];
  tiles.userData.far.geometry.instanceCount = badges.userData.far.geometry.instanceCount = k[1];
}
const seen = (c) => {
  const f = c.t.clone().sub(c.p).normalize(),
    s = f.clone().cross(new T.Vector3(0, 1, 0));
  if (s.lengthSq() < 0.02) return (x, z) => Math.hypot(x - c.p.x, 1 - c.p.y, z - c.p.z);
  s.normalize();
  const w = Math.tan((c.fov * Math.PI) / 360) * 1.778;
  return (x, z) => {
    const X = x - c.p.x,
      Y = 1 - c.p.y,
      Z = z - c.p.z,
      d = X * f.x + Y * f.y + Z * f.z;
    return d > -4 && Math.abs(X * s.x + Z * s.z) < Math.max(d, 0) * w + 9 ? Math.hypot(X, Y, Z) : Infinity;
  };
};
/** How far the quickest edge travels while the shutter is open, in pixels. */
const V = new T.Vector3(),
  eye = new T.PerspectiveCamera(35, 16 / 9, 0.1, 400);
function edges(t) {
  const c = pose(t),
    out = new Map();
  eye.fov = c.fov;
  eye.position.copy(c.p);
  eye.up.set(Math.sin(c.roll || 0), Math.cos(c.roll || 0), 0);
  eye.lookAt(c.t);
  eye.updateProjectionMatrix();
  eye.updateMatrixWorld();
  world.updateMatrixWorld(true);
  const see = (key, v) => {
    const d = V.copy(v).applyMatrix4(eye.matrixWorldInverse).z;
    V.applyMatrix4(eye.projectionMatrix);
    if (d < -0.3) out.set(key, [V.x * 960, V.y * 540]);
  };
  const walk = (o) => {
    if (!o.visible) return;
    if (o.isMesh && !o.userData.noShadow && !o.geometry.isInstancedBufferGeometry && o !== S.floor && o !== S.sky && o !== S.wall) {
      const g = o.geometry;
      g.boundingBox ?? g.computeBoundingBox();
      const b = g.boundingBox;
      if (b.max.x < 60)
        for (const [i, x, y] of [
          [0, b.min.x, b.min.y],
          [1, b.max.x, b.min.y],
          [2, b.min.x, b.max.y],
          [3, b.max.x, b.max.y],
        ])
          see(o.id * 4 + i, new T.Vector3(x, y, (b.min.z + b.max.z) / 2).applyMatrix4(o.matrixWorld));
    }
    o.children.forEach(walk);
  };
  walk(world);
  for (let i = 0; i < 40; i++) see(-1 - i, new T.Vector3(c.t.x + ((i % 8) - 3.5) * 5, 1, c.t.z - 4 - Math.floor(i / 8) * 7));
  return { out, c };
}
function moments(t, sh) {
  const a = edges(t - sh / 2),
    b = edges(t + sh / 2);
  let far = 0;
  const inside = ([x, y]) => Math.abs(x) < 1000 && Math.abs(y) < 580;
  for (const [k, p] of a.out) {
    const q = b.out.get(k);
    if (q && (inside(p) || inside(q))) far = Math.max(far, Math.hypot(p[0] - q[0], p[1] - q[1]));
  }
  const n = Math.min(28, Math.max(b.c.n || 8, Math.ceil(far / 2.8)));
  const views = [a.c, b.c].map(seen);
  if (S.wallets.visible) cull(S.wallets, S.badges, views);
  if (S.big.visible) cull(S.big.tiles, S.big.badges, views, sceneAt(t) < 49.7);
  if (S.side.visible) cull(S.side.tiles, S.side.badges, views);
  return n;
}
window.draw = async (t, n = 0) => {
  const scene = sceneAt(t),
    f = scene < 11.35 ? footage(scene) : footage2(scene, rec, t); // which phone shows which moment of the recording
  for (const [name, at] of Object.entries(f))
    S[name].mat.uniforms.uMap.value = await texture(Array.isArray(at) ? frameAt(at[1], at[0]) : frameAt(at));
  const shutter = (t > 5 && t < M.slam2 ? 0.8 : 0.6) / 60,
    m = moments(t, shutter);
  pose(t);
  film.frame(t, n || m, world, pose, shutter);
  overlay(t);
};
window.ready = true;
