// The film's building blocks: time, solid letters, phones, wallets, light.
import * as T from "three";
import { mergeGeometries, toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { C, G, col, glow, solid } from "./look.js";

// ---------- time ----------
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)),
  mix = (a, b, k) => a + (b - a) * k,
  prog = (t, a, b) => clamp((t - a) / (b - a));
export const smooth = (x) => {
    x = clamp(x);
    return x * x * (3 - 2 * x);
  },
  smoother = (x) => {
    x = clamp(x);
    return x * x * x * (x * (6 * x - 15) + 10);
  };
export const outC = (x) => 1 - Math.pow(1 - clamp(x), 3),
  outQ = (x) => 1 - Math.pow(1 - clamp(x), 5),
  inC = (x) => clamp(x) ** 3;
/** Something with weight arriving: overshoots, then settles. */
export const settle = (t, f = 2.2, d = 7) => (t <= 0 ? 0 : 1 - Math.exp(-d * t) * Math.cos(2 * Math.PI * f * t));
export const kick = (t, f = 9, d = 7) => (t <= 0 ? 0 : Math.exp(-d * t) * Math.sin(2 * Math.PI * f * t));
export const bump = (t, up, down) => (t <= 0 ? 0 : t < up ? smooth(t / up) : Math.exp(-(t - up) / down));
/** Smooth path through keys [t, ...numbers]; speed carries through each key. */
export function path(keys, t) {
  const n = keys.length;
  if (t <= keys[0][0]) return keys[0].slice(1);
  if (t >= keys[n - 1][0]) return keys[n - 1].slice(1);
  let i = 0;
  while (keys[i + 1][0] < t) i++;
  const a = keys[i],
    b = keys[i + 1],
    h = b[0] - a[0],
    u = (t - a[0]) / h,
    z = keys[i - 1],
    y = keys[i + 2];
  return a.slice(1).map((v, j) => {
    const k = j + 1,
      s = (b[k] - a[k]) / h,
      sl = (p, q) => (q[k] - p[k]) / (q[0] - p[0]);
    const m = (l, r) => (l * r <= 0 ? 0 : (2 * l * r) / (l + r)); // never overshoots
    const ma = z ? m(sl(z, a), s) : 0,
      mb = y ? m(s, sl(b, y)) : 0,
      u2 = u * u,
      u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * v + (u3 - 2 * u2 + u) * h * ma + (-2 * u3 + 3 * u2) * b[k] + (u3 - u2) * h * mb;
  });
}
export const V3 = (x, y, z) => new T.Vector3(x, y, z);

// ---------- the moments that everything hangs on ----------
export const M = {
  call: 0.28,
  now: 0.59,
  line: 0.93,
  dont: 2.44,
  your: 3.01,
  turn: 3.92,
  press: 4.72,
  slam: 6.25,
  slam2: 6.375,
  her: 6.95,
  rise: 7.95,
  block: 8.72,
  wave: 8.76,
  tap: 8.98,
  end: 11.6,
};
/**
 * Twice the picture slows down to let the voice finish: before the tap, and
 * under the name. Once it holds still, for the agent. M and N are scene time; the voices, the captions marked
 * `film` and the finished film run on film time. sound.py has the same three.
 */
export const AGENT = { from: 52.5, to: 57.5, by: 5, soft: 0 };
const WAITS = [{ from: 8.05, to: 9.6, by: 1 }, { from: 13.9, to: 18.3, by: 2 }, AGENT];
const eased = (u, r = 0.3) => (u < r ? (u * u) / (2 * r) : u > 1 - r ? 1 - r - ((1 - u) * (1 - u)) / (2 * r) : u - r / 2) / (1 - r);
export const sceneAt = (film) => WAITS.reduce((t, w) => t - w.by * eased(prog(film, w.from, w.to), w.soft), film);
/** The film's own time, for what must not slow down with the scene. */
export const clock = { film: 0 };
export const XC = 52,
  ZC = 3,
  BAR1 = XC + 4.95,
  BAR2 = XC + 7.75,
  BX = XC + 6.35,
  ORB = XC + 11.95,
  TZ = 13.2; // where the money stops, the bars, the scammer, Tolu

export const world = new T.Scene(),
  root = new T.Group();
world.add(root);
world.userData.root = root;
export const add = (o, p = root) => (p.add(o), o),
  mesh = (g, m, p) => add(new T.Mesh(g, m), p);
export const S = {};
let font;
export const setFont = (f) => (font = f);

// ---------- making things ----------
/** Rounded edges smooth, flat faces flat. */
export function crease(g, a) {
  g = toCreasedNormals(g, a);
  const p = g.attributes.position,
    n = g.attributes.normal,
    A = V3(),
    B = V3(),
    D = V3();
  for (let i = 0; i < p.count; i += 3) {
    A.fromBufferAttribute(p, i);
    B.fromBufferAttribute(p, i + 1).sub(A);
    D.fromBufferAttribute(p, i + 2).sub(A);
    B.cross(D).normalize();
    if (Math.abs(B.z) > 0.9995) for (let j = 0; j < 3; j++) n.setXYZ(i + j, 0, 0, Math.sign(B.z));
  }
  return g;
}
export function letters(text, size, o = {}) {
  // solid letters, one group each, centred
  const g = new T.Group(),
    k = size / font.data.resolution;
  let x = 0;
  g.userData.l = [];
  for (const ch of text) {
    const gl = font.data.glyphs[ch] || font.data.glyphs[" "],
      adv = gl.ha * k + (o.ls ?? -0.028) * size;
    if (ch !== " ") {
      let geo = new T.ExtrudeGeometry(font.generateShapes(ch, size), {
        depth: o.depth ?? size * 0.2,
        bevelEnabled: true,
        bevelThickness: size * 0.022,
        bevelSize: size * 0.012,
        bevelOffset: -size * 0.012,
        bevelSegments: 3,
        curveSegments: 10,
      });
      geo.deleteAttribute("uv");
      geo = crease(geo, 0.62);
      geo.computeBoundingBox();
      const b = geo.boundingBox,
        cx = (b.min.x + b.max.x) / 2;
      geo.translate(-cx, 0, -(o.depth ?? size * 0.2) / 2);
      const h = new T.Group();
      h.position.x = h.userData.x = x + cx;
      h.add(new T.Mesh(geo, o.mat));
      g.add(h);
      g.userData.l.push(h);
    }
    x += adv;
  }
  const w = (g.userData.w = x - (o.ls ?? -0.028) * size);
  for (const h of g.userData.l) h.position.x = h.userData.x -= o.left ? 0 : o.right ? w : w / 2;
  return g;
}
export function slab(w, h, r, depth, bevel, seg = 8, bs = 4) {
  const s = new T.Shape(),
    x = -w / 2,
    y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0);
  s.lineTo(x + w, y + h - r);
  s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2);
  s.lineTo(x + r, y + h);
  s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
  s.lineTo(x, y + r);
  s.absarc(x + r, y + r, r, Math.PI, 1.5 * Math.PI);
  const g = new T.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: bs,
    curveSegments: seg,
  });
  g.translate(0, 0, -depth / 2);
  return crease(g, 0.7);
}
export const PW = 2.7725,
  PH = 6; // a phone, as tall as 844 points of the app
export const px = (x, y) => V3((x / 390 - 0.5) * PW, (0.5 - y / 844) * PH, 0.2);
export function phone(body = "#1b1b1d", metal = 0.75) {
  const g = new T.Group(),
    r = 0.33;
  g.body = mesh(
    slab(PW + 0.2, PH + 0.2, r + 0.1, 0.2, 0.05, 10),
    solid({ color: body, rough: 0.28, metal, rim: "#8fb4d8", rimK: 0.05, fres: 3 }),
    g,
  );
  const s = new T.ShapeGeometry(slabShape(PW, PH, r), 14),
    uv = s.attributes.uv,
    p = s.attributes.position;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / PW + 0.5, p.getY(i) / PH + 0.5);
  g.mat = solid({ color: "#050505", rough: 0.08, uniforms: { uMap: { value: null }, uGain: { value: 1 } } }, { SCREEN: 1 });
  g.glass = mesh(s, g.mat, g);
  g.glass.position.z = 0.156;
  g.mark = new T.Group();
  g.add(g.mark);
  const mm = solid({ color: C.blue, rough: 0.25, glow: "#3fa4ff", glowK: 0.9 });
  for (const x of [-0.27, 0.27]) {
    const b = mesh(slab(0.3, 1.0, 0.149, 0.03, 0.01), mm, g.mark);
    b.position.set(x, 0.35, -0.165);
  }
  g.touch = mesh(
    new T.PlaneGeometry(1, 1),
    glow(
      "float a = smoothstep(1.0, 0.94, r) * (0.10 + 0.9 * smoothstep(0.80, 0.88, r)); gl_FragColor = vec4(vec3(1.0), a * uK);",
      {},
      { blending: T.NormalBlending },
    ),
    g,
  );
  g.touch.userData.noShadow = true;
  return g;
}
function slabShape(w, h, r) {
  const s = new T.Shape(),
    x = -w / 2,
    y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0);
  s.lineTo(x + w, y + h - r);
  s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2);
  s.lineTo(x + r, y + h);
  s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
  s.lineTo(x, y + r);
  s.absarc(x + r, y + r, r, Math.PI, 1.5 * Math.PI);
  return s;
}
export const halo = (
  hex,
  k,
  size,
  body = "gl_FragColor = vec4(uC * uK * (exp(-r * r * 5.0) + 0.25 * exp(-r * r * 1.6)) * smoothstep(1.0, 0.6, r) * smoothstep(0.0, 1.8, vY), 1.0);",
  o = { face: true },
) => {
  const m = mesh(new T.PlaneGeometry(1, 1), glow(body, { uC: { value: col(hex) }, uK: { value: k } }, o));
  m.scale.setScalar(size);
  m.userData.noShadow = true;
  m.frustumCulled = false;
  return m;
};

/** A finger on the glass: a ring closes in, then lets go. */
export function touch(ph, at, p, t) {
  const d = t - at;
  ph.touch.visible = d > -0.26 && d < 0.32;
  if (!ph.touch.visible) return;
  ph.touch.position.set(p.x, p.y, 0.2);
  ph.touch.scale.setScalar(d < 0 ? mix(1.5, 0.84, outC((d + 0.26) / 0.26)) : mix(0.84, 1.7, outC(d / 0.32)));
  ph.touch.material.uniforms.uK.value = d < 0 ? smooth((d + 0.26) / 0.12) * 0.85 : 0.85 * (1 - smooth(d / 0.32));
}
/** Wallets by the hundred: I holds x, z, turn, seed; J holds size and whether it stands from the start. */
export function field(I, J, geo, defs = {}, parent = root) {
  const inst = new T.InstancedBufferGeometry();
  for (const k of ["position", "normal", "uv"]) inst.setAttribute(k, geo.attributes[k]);
  inst.setAttribute("aI", new T.InstancedBufferAttribute(new Float32Array(I), 4));
  inst.setAttribute("aJ", new T.InstancedBufferAttribute(new Float32Array(J), 2));
  inst.instanceCount = I.length / 4;
  const tiles = mesh(inst, solid({ color: "#222", rough: 0.4 }, { INST: 1, ...defs }), parent),
    bg = new T.IcosahedronGeometry(0.19, defs.BIG ? 1 : 3),
    bi = new T.InstancedBufferGeometry();
  bg.scale(1, 1, 0.55);
  for (const k of ["position", "normal", "uv"]) bi.setAttribute(k, bg.attributes[k]);
  bi.setAttribute("aI", inst.attributes.aI);
  bi.setAttribute("aJ", inst.attributes.aJ);
  bi.instanceCount = inst.instanceCount;
  const badges = mesh(bi, solid({ color: "#e0301e", rough: 0.35, glow: "#ff2a14", glowK: 0.25 }, { INST: 1, BADGE: 1, ...defs }), parent);
  tiles.frustumCulled = badges.frustumCulled = false;
  badges.userData.noShadow = true;
  return {
    tiles,
    badges,
    get visible() {
      return tiles.visible;
    },
    set visible(v) {
      tiles.visible = badges.visible = v;
    },
  };
}
/** Words or a picture on a flat surface. */
export function sheet(w, h, tex) {
  const p = mesh(
    new T.PlaneGeometry(w, h),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { m: { value: tex }, uK: { value: 1 }, uG: { value: 1 } },
      vertexShader: "varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader:
        "precision highp float; varying vec2 v; uniform sampler2D m; uniform float uK, uG; void main(){ vec4 c = texture2D(m, v); gl_FragColor = vec4(c.rgb * uG, c.a * uK); }",
    }),
  );
  p.userData.noShadow = true;
  return p;
}
export function label(w, h, draw, res = 200) {
  const c = document.createElement("canvas");
  c.width = Math.round(w * res);
  c.height = Math.round(h * res);
  draw(c.getContext("2d"), c.width, c.height);
  const tx = new T.CanvasTexture(c);
  tx.colorSpace = T.SRGBColorSpace;
  tx.anisotropy = 8;
  return sheet(w, h, tx);
}
/** Everything in view is hidden first; each scene then shows what it needs. */
export const props = [];
export const prop = (o, p = root) => {
  p.add(o);
  props.push(o);
  o.visible = false;
  return o;
};
export const light = (i, x, y, z, reach, hex, k) => {
  G.uLP.value[i].set(x, y, z, reach);
  G.uLC.value[i].copy(col(hex, k));
};
export const BAR = new T.CapsuleGeometry(0.75, 3.25, 14, 40);
BAR.translate(0, 2.375, 0);
