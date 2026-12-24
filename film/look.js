// How the film looks: one shader for every solid thing, plus glows, and the
// camera work of each frame (motion blur, focus, soft shadows, bloom, grain).
import * as T from "three";

export const col = (hex, k = 1) => {
  const c = new T.Color(hex);
  return new T.Vector3(c.r * k, c.g * k, c.b * k);
};
export const C = {
  ink: "#141311",
  cream: "#efece6",
  blue: "#7cc7ff",
  red: "#d2412f",
  hot: "#ff4a34",
  amber: "#f2c14e",
  green: "#1f9d68",
  white: "#ffffff",
};

// Shared by every material: lights, the wave of daylight, the camera.
export const G = {
  uPass: { value: 0 }, // 0 picture, 1 seen from the sun, 2 mirrored in the floor
  uCam: { value: new T.Vector3() },
  uLP: { value: Array.from({ length: 6 }, () => new T.Vector4(0, 0, 0, 1)) }, // xyz, reach
  uLC: { value: Array.from({ length: 6 }, () => new T.Vector3()) },
  uWave: { value: new T.Vector4(0, 0, -1, 6) }, // x, z, radius, softness of the edge
  uWaveGlow: { value: 1 },
  uSky: { value: 0 }, // 0 night, 1 day, far away
  uSunM: { value: new T.Matrix4() },
  uSunD: { value: new T.Vector3(-0.62, 0.62, 0.55).normalize() },
  uSunT: { value: null },
  uSun: { value: 1 },
  uMirror: { value: null },
  uRes: { value: new T.Vector2(1, 1) },
  uJit: { value: new T.Vector2() },
  uMirrorK: { value: 1 },
  uShock: { value: new T.Vector4(0, 0, -1, 0) }, // x, z, radius, strength
  uShockC: { value: col(C.blue) },
  uRimL: { value: col(C.red, 0) },
  uRimR: { value: col(C.blue, 0) },
  uTop: { value: 0.9 },
  uVP: { value: new T.Matrix4() },
  uV: { value: new T.Matrix4() },
  uLens: { value: new T.Vector2(0, 10) },
  uClear: { value: new T.Vector4(0, 0, 1, 0) },
  uGrow: { value: new T.Vector3(0, 0, -1) },
  uFlat: { value: 0 },
  uEdge: { value: 0 },
  uLogo: { value: 0 },
  uLogoC: { value: new T.Vector4(0, 0, 7, 0) }, // the whole network lies down and becomes the logo
  uStep: { value: 0 },
  uPulse: { value: new T.Vector4(0, 0, -1, 0) },
  uSweep: { value: -2 },
  uRoad: { value: new T.Vector2(0, 0) },
  uFill: { value: 0.1 },
  uFog: { value: 0.012 },
  uTime: { value: 0 },
};

const VERT = /* glsl */ `
#ifdef INST
attribute vec4 aI; attribute vec2 aJ;
uniform vec4 uWave, uClear, uPulse; varying float vLit; varying float vSeed;
#ifdef BIG
uniform vec3 uGrow; uniform float uFlat, uLogo, uEdge; uniform vec4 uLogoC; varying vec3 vIn;
#endif
#endif
varying vec3 vW, vN; varying vec2 vUv; varying vec3 vL;
void main(){
  vec3 p = position, n = normal; vL = position; vUv = uv;
  #ifdef INST
  // Each wallet: x, z, turn, seed. It hops when the wave of daylight reaches it.
  float d = length(aI.xy - uWave.xy), k = (uWave.z - d) / 7.0;
  vLit = clamp(k * 2.2, 0.0, 1.0); vSeed = aI.w;
  float hop = k > 0.0 ? exp(-k * 2.4) * sin(min(k * 5.2, 12.0)) : 0.0;
  float k2 = (uPulse.z - length(aI.xy - uPulse.xy)) / 6.0; hop += k2 > 0.0 ? 0.8 * exp(-k2 * 2.0) * sin(min(k2 * 5.0, 9.4)) : 0.0;
  float grow = mix(aJ.y, 1.0, k > 0.0 ? 1.0 - exp(-k * 5.0) * cos(k * 7.0) : 0.0);
  float flat_ = 0.0;
  #ifdef BIG
  float kg = (uGrow.z - length(aI.xy - uGrow.xy)) / 7.0; grow = mix(aJ.y, 1.0, kg > 0.0 ? 1.0 - exp(-kg * 5.0) * cos(kg * 7.0) : 0.0);
  vec2 lq = (aI.xy - vec2(0.0, 0.9) - uLogoC.xy) / uLogoC.z, tq = abs(lq) - 1.6; float ll = length(lq);
  vIn.x = step(length(max(tq, 0.0)) + min(max(tq.x, tq.y), 0.0), 2.5); vIn.y = step(length(vec2(abs(lq.x) - 1.09, max(abs(lq.y) - 1.27, 0.0))), 0.60);
  vIn.z = smoothstep(0.0, 1.0, uLogo * 2.0 - ll * 0.17); flat_ = smoothstep(0.0, 1.0, uFlat * 2.0 - ll * 0.12); grow *= 1.0 - smoothstep(0.0, 1.0, uLogo * 1.8 - 0.12 * ll) * (1.0 - vIn.x);
  if (uEdge > 0.0) { float el = length((aI.xy - uLogoC.xy - vec2(0.0, 1.0)) / vec2(53.0, 35.0)), e0 = 2.1 - 1.05 * uEdge; grow = smoothstep(e0, e0 + 0.3, el); }
  #endif
  #ifdef BADGE
  float bk = k - 0.42 - aI.w * 0.25; p = p * (bk > 0.0 ? 1.0 - exp(-bk * 6.0) * cos(bk * 9.0) : 0.0) + vec3(0.58, 1.86, 0.10);
  #ifdef BIG
  p = (p - vec3(0.58, 1.86, 0.10)) * (1.0 - vIn.z) + vec3(0.58, 1.86, 0.10 - 0.3 * vIn.z);
  #endif
  #endif
  if (abs(aI.x - uClear.x) < uClear.z && aI.y > uClear.y) grow *= 1.0 - uClear.w;
  p *= aJ.x * grow;
  float a = mix(-0.2 - hop * 0.55, -1.5708, flat_), ca = cos(a), sa = sin(a);
  p.y += 0.0; p.yz = mat2(ca, sa, -sa, ca) * p.yz; n.yz = mat2(ca, sa, -sa, ca) * n.yz;
  float b = aI.z * (1.0 - flat_), cb = cos(b), sb = sin(b);
  p.xz = mat2(cb, -sb, sb, cb) * p.xz; n.xz = mat2(cb, -sb, sb, cb) * n.xz;
  p += vec3(aI.x, 0.06 + max(hop, 0.0) * 1.5, aI.y);
  #endif
  vec4 w = modelMatrix * vec4(p, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * n);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAG = /* glsl */ `
precision highp float;
uniform vec2 uRoad; uniform float uSweep, uFill, uPass, uSky, uSun, uMirrorK, uTop, uFog, uWaveGlow, uTime;
uniform vec3 uCam, uSunD, uRimL, uRimR, uShockC;
uniform vec4 uLP[6]; uniform vec3 uLC[6];
uniform vec4 uShock;
#ifndef INST
uniform vec4 uWave;
#else
uniform vec4 uWave; varying float vLit; varying float vSeed;
#ifdef BIG
varying vec3 vIn;
#endif
#endif
uniform mat4 uSunM; uniform highp sampler2D uSunT; uniform sampler2D uMirror; uniform vec2 uRes, uJit;
uniform vec3 uCol, uCol2, uEm; uniform float uRough, uMetal, uFres, uOpacity, uShine;
#ifdef SCREEN
uniform sampler2D uMap; uniform float uGain;
#endif
#ifdef FLOOR
uniform vec4 uOcc[7]; // x, z, half width, strength
#endif
varying vec3 vW, vN; varying vec2 vUv; varying vec3 vL;

vec3 horizon(float s){ vec3 n = vec3(0.0062, 0.0058, 0.0060), d = vec3(1.05, 0.46, 0.22), c = vec3(0.95, 0.86, 0.74); return s < 0.5 ? mix(n, d, s * 2.0 * s * 2.0) : mix(d, c, s * 2.0 - 1.0); }
float box(vec3 r, vec3 d, vec3 u, vec2 h, float s){ // a studio light seen in a reflection
  float k = dot(r, d); if (k < 0.02) return 0.0;
  vec3 t = normalize(cross(u, d)), b = cross(d, t); vec2 q = vec2(dot(r, t), dot(r, b)) / k; q = sqrt(q * q + 0.2 * s * s) - h; // rounded, so a soft light has no crease
  return (1.0 - smoothstep(-s, s, q.x)) * (1.0 - smoothstep(-s, s, q.y));
}
vec3 envNight(vec3 r, float g){
  float s = 0.05 + g * 0.9; vec3 c = vec3(0.012, 0.012, 0.014) + vec3(0.02) * smoothstep(-0.2, 0.9, r.y);
  c += vec3(1.0, 0.98, 0.95) * uTop * box(r, normalize(vec3(0.0, 0.92, 0.4)), vec3(0.0, 0.0, 1.0), vec2(1.4, 0.16), s);
  c += vec3(0.9, 0.95, 1.0) * uTop * 0.3 * box(r, normalize(vec3(-0.35, 0.25, 0.9)), vec3(0.0, 1.0, 0.0), vec2(0.1, 0.8), s);
  c += vec3(1.0, 0.93, 0.82) * uFill * pow(max(dot(r, normalize(vec3(0.15, 0.35, 0.93))), 0.0), 2.0);
  c += vec3(1.0, 0.97, 0.9) * 1.5 * step(-1.5, uSweep) * box(r, normalize(vec3(uSweep, 0.18, 0.9)), vec3(0.25, 1.0, 0.0), vec2(0.055, 1.6), 0.05 + g * 0.35);
  c += uRimL * box(r, normalize(vec3(-1.0, 0.15, 0.1)), vec3(0.0, 1.0, 0.0), vec2(0.35, 1.2), s + 0.45);
  c += uRimR * box(r, normalize(vec3(1.0, 0.15, 0.1)), vec3(0.0, 1.0, 0.0), vec2(0.35, 1.2), s + 0.45);
  return c;
}
const vec3 DAYLOW = vec3(0.80, 0.755, 0.67), DAYHI = vec3(0.93, 0.93, 0.92);
vec3 envDay(vec3 r, float g){
  vec3 c = mix(DAYLOW * 0.72, DAYHI, smoothstep(-0.35 - g, 0.55 + g, r.y));
  c += vec3(1.0, 0.98, 0.95) * uShine * box(r, normalize(vec3(-0.75, 0.32, 0.58)), vec3(0.0, 1.0, 0.0), vec2(0.10, 0.85), 0.05 + g * 0.6);
  c += vec3(1.0, 0.95, 0.86) * 1.5 * box(r, normalize(vec3(0.3, 0.8, 0.55)), vec3(0.0, 0.0, 1.0), vec2(0.7, 0.25), 0.06 + g);
  return c;
}
float sunlight(vec3 p, vec3 n){
  vec4 q = uSunM * vec4(p + n * 0.05, 1.0); vec2 u = q.xy * 0.5 + 0.5; if (any(lessThan(u, vec2(0.002))) || any(greaterThan(u, vec2(0.998)))) return 1.0;
  float z = q.z * 0.5 + 0.5 - 0.0009, s = 0.0; vec2 e = vec2(1.2 / 2048.0);
  s += step(z, texture2D(uSunT, u + uJit * e).r); s += step(z, texture2D(uSunT, u + uJit.yx * vec2(-1.0, 1.0) * e * 1.7).r); s += step(z, texture2D(uSunT, u - uJit * e * 1.3).r);
  return s / 3.0;
}
void main(){
  vec3 P = vW, N = normalize(vN); float mir = step(1.5, uPass);
  if (uPass > 0.5 && uPass < 1.5) { gl_FragColor = vec4(gl_FragCoord.z, 0.0, 0.0, 1.0); return; }
  if (mir > 0.5) { P.y = -P.y; N.y = -N.y; if (P.y < 0.0) discard; }
  vec3 cam = uCam; if (mir > 0.5) cam.y = -cam.y;
  vec3 V = normalize(cam - P); float dist = length(cam - P);
  vec3 A = uCol; 
  #ifdef GRAD
  A *= 0.80 + 0.42 * smoothstep(-0.9, 0.9, vL.y);
  #endif
  float rough = uRough, metal = uMetal; vec3 em = uEm;
  float wd = length(P.xz - uWave.xy), day = uWave.z < 0.0 ? 0.0 : smoothstep(uWave.z, uWave.z - uWave.w, wd);
  float front = uWave.z < 0.0 ? 0.0 : exp(-pow((wd - uWave.z + uWave.w * 0.45) / (uWave.w * 0.42), 2.0)) * uWaveGlow;
  #if defined(INST) && !defined(BADGE)
  // The face of a wallet: the pause sign, asleep in the dark, awake in the light.
  vec2 f = vL.xy - vec2(0.0, 1.0); vec2 q = vec2(abs(f.x) - 0.155, f.y); float bd = length(vec2(q.x, max(abs(q.y) - 0.19, 0.0))) - 0.085;
  float ic = (1.0 - smoothstep(-0.012, 0.012, bd)) * step(0.0, vL.z);
  A = mix(vec3(0.030, 0.029, 0.028), vec3(0.98, 0.97, 0.95), vLit); rough = mix(0.32, 0.5, vLit);
  A = mix(A, mix(vec3(0.085, 0.09, 0.1), vec3(0.075, 0.38, 0.9), vLit), ic);
  #ifdef BIG
  A = mix(A, mix(vec3(0.0075, 0.007, 0.0065), vec3(0.20, 0.57, 1.0), vIn.y), vIn.z * vIn.x);
  #endif
  em = vec3(0.12, 0.45, 1.0) * ic * exp(-pow((vLit - 0.55) * 3.2, 2.0)) * 2.4 * step(0.001, vLit);
  #endif
  #ifdef FLOOR
  rough = 0.5; vec2 g2 = abs(fract(P.xz / vec2(2.6, 3.4) + 0.5) - 0.5) * vec2(2.6, 3.4); float fw = clamp(dist * 0.0016, 0.012, 0.2);
  float ln = max(1.0 - smoothstep(0.012, 0.012 + fw, g2.x), 1.0 - smoothstep(0.012, 0.012 + fw, g2.y)) * exp(-dist * 0.028);
  float ao = 1.0; for (int i = 0; i < 7; i++) { vec2 d = max(abs(P.xz - uOcc[i].xy) - vec2(uOcc[i].z, 0.12), 0.0); ao *= 1.0 - uOcc[i].w * exp(-dot(d, d) * 2.2); }
  #endif
  vec3 R = reflect(-V, N); float nv = max(dot(N, V), 0.0), fr = pow(1.0 - nv, 5.0);
  vec3 F = mix(vec3(0.04), A, metal); F += (max(vec3(1.0 - rough), F) - F) * fr;
  // Night: a few coloured lights and a dark studio.
  vec3 nd = vec3(0.0), ns = vec3(0.0), night = vec3(0.0); float sh = exp2(10.0 * (1.0 - rough) + 1.0);
  #ifndef SCREEN
  if (day < 1.0) { // in full daylight none of this shows
  for (int i = 0; i < 6; i++) { vec3 l = uLP[i].xyz - P; float d2 = dot(l, l); l *= inversesqrt(d2); float at = 1.0 / (1.0 + d2 / (uLP[i].w * uLP[i].w));
    nd += uLC[i] * at * max((dot(N, l) + 0.25) / 1.25, 0.0); ns += uLC[i] * at * pow(max(dot(N, normalize(l + V)), 0.0), sh) * (sh + 8.0) * 0.04 * step(0.0, dot(N, l)); }
  night = A * (1.0 - metal) * (nd + 0.02 + 0.05 * (N.y * 0.5 + 0.5)) + F * (ns + envNight(R, rough));
  #ifdef FLOOR
  float rz = abs(P.z - 3.3), road = (1.0 - smoothstep(0.05, 0.05 + fw, abs(rz - 1.9))) * step(0.42, fract(P.x / 2.3)) + 0.5 * (1.0 - smoothstep(0.02, 0.02 + fw, rz));
  vec3 roadC = mix(vec3(1.0, 0.55, 0.14), vec3(1.0, 0.14, 0.07), smoothstep(12.0, 44.0, P.x)) * road * uRoad.y * step(5.0, P.x) * (1.0 - smoothstep(44.0, 52.0, P.x)) * (0.12 + 1.3 * exp(-pow((P.x - uRoad.x) / 10.0, 2.0)));
  night = roadC + vec3(0.022, 0.021, 0.021) * (nd + 0.05) * ao + F * ns * 0.35; night += ln * (vec3(0.010, 0.011, 0.013) + nd * 0.045);
  if (mir < 0.5 && uMirrorK > 0.0) { vec2 u = gl_FragCoord.xy / uRes; float blur = 0.004 + 0.02 * clamp(dist * 0.02, 0.0, 1.0);
    vec3 m = texture2D(uMirror, u + uJit * vec2(blur * 0.45, blur * 1.7)).rgb; night += m * (0.13 + 0.55 * pow(1.0 - nv, 3.0)) * uMirrorK; }
  #endif
  night += em;
  }
  #endif
  // Day: a sun with a shadow, a warm sky, light coming back off the ground.
  vec3 c = night;
  #ifndef SCREEN
  if (day > 0.001) {
    vec3 DA = A;
    #ifdef FLOOR
    DA = mix(vec3(0.80, 0.725, 0.61), vec3(0.65, 0.58, 0.48), ln * 0.6) * mix(1.0, ao, 0.55);
    #endif
    float s = uSun > 0.5 ? sunlight(P, N) : 1.0; float nl = max(dot(N, uSunD), 0.0);
    vec3 amb = mix(DAYLOW * 0.62, vec3(0.58, 0.70, 0.86), N.y * 0.5 + 0.5);
    vec3 H = normalize(uSunD + V); vec3 sun = vec3(1.06, 0.93, 0.76);
    vec3 dc = DA * (1.0 - metal) * (amb * 0.60 + sun * nl * s * 0.92) + F * (envDay(R, rough) * mix(0.55, 1.0, metal) + sun * s * nl * pow(max(dot(N, H), 0.0), sh) * (sh + 8.0) * 0.02);
    c = mix(c, dc * 1.12 + em, day);
  }
  #endif
  #ifdef SCREEN
  vec3 m = texture2D(uMap, vUv).rgb * uGain; c = m + F * mix(envNight(R, 0.06) * 0.55, envDay(R, 0.06) * 0.12, day);
  #endif
  c += uCol2 * pow(1.0 - nv, uFres > 0.0 ? uFres : 1.0) * step(0.001, uFres);
  // The leading edge of the wave, and the shock of the two bars landing.
  c += front * mix(vec3(0.30, 0.62, 1.0), vec3(1.0, 0.97, 0.9), 0.55) *
  #ifdef FLOOR
    0.95;
  float sd = length(P.xz - uShock.xy); c += uShockC * uShock.w * (exp(-pow((sd - uShock.z) / 0.28, 2.0)) + 0.35 * exp(-pow((sd - uShock.z * 0.72) / 0.5, 2.0))) / (1.0 + uShock.z * 0.12);
  #else
    0.4 * (0.4 + max(N.y, 0.0));
  #endif
  vec3 fn = horizon(uSky); float fk = 1.0 - exp(-max(dist - 14.0, 0.0) * uFog * mix(1.0, 0.95, uSky) * (1.0 + 7.0 * uSky * (1.0 - uSky)));
  #ifdef NOFOG
  fk *= 0.12; c *= 0.62; // the name stays black in daylight
  #endif
  c = mix(c, fn, fk * (mir > 0.5 ? 0.6 : 1.0));
  gl_FragColor = vec4(c, uOpacity);
}`;

const all = [];
export function solid(o = {}, defines = {}) {
  const m = new T.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    defines,
    uniforms: {
      ...G,
      uCol: { value: col(o.color || "#888") },
      uCol2: { value: o.rim ? col(o.rim, o.rimK ?? 1) : new T.Vector3() },
      uFres: { value: o.fres ?? (o.rim ? 2.5 : 0) },
      uEm: { value: o.glow ? col(o.glow, o.glowK ?? 1) : new T.Vector3() },
      uRough: { value: o.rough ?? 0.4 },
      uMetal: { value: o.metal ?? 0 },
      uOpacity: { value: 1 },
      uShine: { value: o.shine ?? 15 }, // how strongly it mirrors the sun's window by day
      ...(o.uniforms || {}),
    },
  });
  all.push(m);
  return m;
}

/** Light without a body: halos, rings, the touch. Added on top of the picture. */
export const HORIZON = `vec3 horizon(float s){ vec3 n = vec3(0.0062, 0.0058, 0.0060), d = vec3(1.05, 0.46, 0.22), c = vec3(0.95, 0.86, 0.74); return s < 0.5 ? mix(n, d, s * 2.0 * s * 2.0) : mix(d, c, s * 2.0 - 1.0); }`;
export function glow(body, uniforms = {}, o = {}) {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: o.depthTest ?? true,
    blending: o.blending ?? T.AdditiveBlending,
    side: T.DoubleSide,
    uniforms: { uK: { value: 1 }, uC: { value: col(C.red) }, uT: { value: 0 }, ...uniforms },
    vertexShader: `varying vec2 vUv; varying float vY; void main(){ vUv = uv * 2.0 - 1.0; vY = ${o.face ? "modelMatrix[3].y + position.y * length(modelMatrix[1].xyz)" : "(modelMatrix * vec4(position, 1.0)).y"}; ${o.face ? "vec4 q = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0); vec2 s = vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz)); q.xy += position.xy * s; gl_Position = projectionMatrix * q;" : "gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);"} }`,
    fragmentShader: `precision highp float; varying vec2 vUv; varying float vY; uniform float uK, uT; uniform vec3 uC; ${
      o.head ||
      Object.keys(uniforms)
        .filter((k) => !/^u[KCT]$/.test(k))
        .map((k) => `uniform float ${k};`)
        .join(" ")
    } void main(){ float r = length(vUv); ${body} }`,
  });
}

/** Sparks and dust: where each one is depends only on the film's own clock. */
export function sparks(n, vertex, uniforms = {}, seed = 1) {
  const g = new T.BufferGeometry(),
    a = new Float32Array(n * 4);
  let s = (seed * 7919) % 2147483647;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < n * 4; i++) a[i] = rnd();
  g.setAttribute("position", new T.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute("aS", new T.BufferAttribute(a, 4));
  const m = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: {
      uRes: G.uRes,
      uVP: G.uVP,
      uV: G.uV,
      uLens: G.uLens,
      uStep: G.uStep,
      uT: { value: 0 },
      uK: { value: 1 },
      uC: { value: col(C.amber) },
      ...uniforms,
    },
    vertexShader: `attribute vec4 aS; uniform mat4 uVP, uV; uniform vec2 uLens; uniform vec2 uRes; uniform float uT, uK, uStep; varying float vA; ${Object.keys(
      uniforms,
    )
      .filter((k) => !/^u[KCT]$/.test(k))
      .map((k) => `uniform ${uniforms[k].type} ${k};`)
      .join(" ")}
      void main(){ vec3 p = vec3(0.0); float size = 0.05; vA = 1.0; ${vertex} vec4 eye = uV * vec4(p, 1.0); gl_Position = uVP * vec4(p, 1.0); float coc = 1.7 * uLens.x * abs(-eye.z - uLens.y) / uLens.y, s0 = size; size = sqrt(size * size + coc * coc + uStep * uStep); vA *= pow(s0 / size, 1.6); vA *= smoothstep(1.5, 5.0, -eye.z); gl_PointSize = clamp(size * uRes.y * projectionMatrix[1][1] * 0.5 / max(-eye.z, 0.1), 0.0, 90.0); }`,
    fragmentShader: `precision highp float; uniform vec3 uC; uniform float uK; varying float vA; void main(){ float r = length(gl_PointCoord * 2.0 - 1.0); gl_FragColor = vec4(uC * uK * vA * exp(-r * r * 3.5) * step(r, 1.0), 1.0); }`,
  });
  const p = new T.Points(g, m);
  p.frustumCulled = false;
  return p;
}

// ---------- the camera ----------
const HALT = (i, b) => {
  let f = 1,
    r = 0;
  while (i > 0) {
    f /= b;
    r += f * (i % b);
    i = Math.floor(i / b);
  }
  return r;
};
export class Film {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    const r = (this.r = new T.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true, alpha: false }));
    r.setPixelRatio(1);
    r.setSize(w, h);
    r.outputColorSpace = T.LinearSRGBColorSpace;
    r.autoClear = false;
    r.setClearColor(0, 1);
    const rt = (w, h, type = T.HalfFloatType, depth = true, filter = T.LinearFilter) =>
      new T.WebGLRenderTarget(w, h, { type, depthBuffer: depth, minFilter: filter, magFilter: filter, generateMipmaps: false });
    this.one = rt(w, h);
    this.sum = rt(w, h, T.FloatType, false, T.NearestFilter);
    this.mir = rt(w >> 1, h >> 1);
    this.sun = rt(2048, 2048, T.FloatType, true, T.NearestFilter);
    this.bl = [2, 4, 8, 16, 32].map((k) => [
      rt(Math.ceil(w / k), Math.ceil(h / k), T.HalfFloatType, false),
      rt(Math.ceil(w / k), Math.ceil(h / k), T.HalfFloatType, false),
    ]);
    G.uMirror.value = this.mir.texture;
    G.uSunT.value = this.sun.texture;
    G.uRes.value.set(w, h);
    this.cam = new T.PerspectiveCamera(35, w / h, 0.1, 400);
    this.sunCam = new T.OrthographicCamera(-40, 40, 40, -40, 1, 160);
    this.flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new T.Mesh(new T.PlaneGeometry(2, 2));
    this.qs = new T.Scene();
    this.qs.add(this.quad);
    this.quad.frustumCulled = false;
    const pass = (f, u) =>
      new T.ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        uniforms: u,
        vertexShader: "varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
        fragmentShader: `precision highp float; varying vec2 v; ${f}`,
      });
    this.add = pass(
      "uniform sampler2D a; uniform float k; void main(){ gl_FragColor = vec4(min(texture2D(a, v).rgb, vec3(14.0)) * k, 1.0); }",
      { a: { value: null }, k: { value: 1 } },
    );
    this.add.transparent = true;
    this.add.blending = T.CustomBlending;
    this.add.blendSrc = T.OneFactor;
    this.add.blendDst = T.OneFactor;
    this.down = pass(
      "uniform sampler2D a; uniform vec2 p; uniform float th; void main(){ vec3 c = vec3(0.0); for (int i = 0; i < 4; i++) { vec2 o = vec2(i % 2 == 0 ? -1.0 : 1.0, i < 2 ? -1.0 : 1.0); c += texture2D(a, v + o * p * 0.75).rgb; } c *= 0.25; float l = max(c.r, max(c.g, c.b)); c *= th > 0.0 ? smoothstep(th, th * 2.2, l) : 1.0; gl_FragColor = vec4(c, 1.0); }",
      { a: { value: null }, p: { value: new T.Vector2() }, th: { value: 0 } },
    );
    this.blur = pass(
      "uniform sampler2D a; uniform vec2 d; void main(){ vec3 c = texture2D(a, v).rgb * 0.227; c += (texture2D(a, v + d * 1.385).rgb + texture2D(a, v - d * 1.385).rgb) * 0.316; c += (texture2D(a, v + d * 3.231).rgb + texture2D(a, v - d * 3.231).rgb) * 0.0703; gl_FragColor = vec4(c, 1.0); }",
      { a: { value: null }, d: { value: new T.Vector2() } },
    );
    this.last = pass(
      `uniform sampler2D a, b0, b1, b2, b3, b4; uniform float bloom, vig, seed, fade, ca, flash, sky; uniform vec2 res;
      float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      void main(){ vec2 o = (v - 0.5) * ca; vec3 c = vec3(texture2D(a, v + o).r, texture2D(a, v).g, texture2D(a, v - o).b);
        vec3 b = texture2D(b0, v).rgb * 0.30 + texture2D(b1, v).rgb * 0.26 + texture2D(b2, v).rgb * 0.24 + texture2D(b3, v).rgb * 0.22 + texture2D(b4, v).rgb * 0.18; c += b * bloom;
        c += flash; vec2 q = (v - 0.5) * vec2(1.0, 0.82); c *= 1.0 - vig * smoothstep(0.12, 0.85, length(q) * 1.25);
        c = mix(c, 0.72 + 0.28 * (1.0 - exp(-(c - 0.72) / 0.28)), step(0.72, c)); c *= fade;
        c = mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
        c += (h(gl_FragCoord.xy + seed * 71.0) + h(gl_FragCoord.yx + seed * 37.0 + 11.0) - 1.0) * mix(0.011, 0.006, sky); gl_FragColor = vec4(c, 1.0); }`,
      {
        a: { value: null },
        b0: { value: null },
        b1: { value: null },
        b2: { value: null },
        b3: { value: null },
        b4: { value: null },
        bloom: { value: 0.5 },
        vig: { value: 0.5 },
        seed: { value: 0 },
        fade: { value: 1 },
        ca: { value: 0 },
        flash: { value: 0 },
        sky: { value: 0 },
        res: { value: new T.Vector2(w, h) },
      },
    );
  }
  put(m, target, clear = true) {
    this.quad.material = m;
    this.r.setRenderTarget(target);
    if (clear) this.r.clear();
    this.r.render(this.qs, this.flat);
  }

  /** One frame: `n` moments inside it, averaged. pose(t) moves the world and
   * returns the camera: { p, t, fov, roll, focus, lens, ... }. */
  frame(t, n, world, pose, shutter = 0.6 / 60) {
    const r = this.r,
      skip = [5, 7, 11, 13].find((k) => n % k) ?? 1;
    let c;
    G.uStep.value =
      (1.1 *
        pose(t - shutter / 2)
          .p.clone()
          .distanceTo(pose(t + shutter / 2).p)) /
      n; // how far the camera moves between two moments
    r.setRenderTarget(this.sum);
    r.clear();
    for (let i = 0; i < n; i++) {
      const jx = HALT(i + 1, 2) - 0.5,
        jy = HALT(i + 1, 3) - 0.5,
        li = (i * skip) % n,
        la = 2.399963 * li,
        lr = Math.sqrt((li + 0.5) / n); // a sunflower over the lens, in shuffled order
      c = pose(t + ((i + 0.5) / n - 0.5) * shutter);
      const cam = this.cam;
      cam.fov = c.fov;
      cam.aspect = this.w / this.h;
      cam.position.copy(c.p);
      cam.up.set(Math.sin(c.roll || 0), Math.cos(c.roll || 0), 0);
      cam.lookAt(c.t);
      cam.setViewOffset(this.w, this.h, jx, jy, this.w, this.h);
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      G.uV.value.copy(cam.matrixWorldInverse);
      G.uVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      G.uLens.value.set(c.lens || 0, c.focus || 10);
      if (c.lens) {
        // a real lens: things away from the focus go soft
        const f = c.focus,
          x = Math.cos(la) * lr * c.lens,
          y = Math.sin(la) * lr * c.lens,
          right = new T.Vector3().setFromMatrixColumn(cam.matrixWorld, 0),
          up = new T.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
        cam.position.addScaledVector(right, x).addScaledVector(up, y);
        cam.updateMatrixWorld();
        const near = cam.near,
          k = near / f,
          e = cam.projectionMatrix.elements;
        e[8] += (-x * k) / (near / e[0]);
        e[9] += (-y * k) / (near / e[5]);
        cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
      }
      G.uCam.value.copy(cam.position);
      G.uJit.value.set(jx * 2, jy * 2);
      if (G.uWave.value.z > 0) {
        const s = this.sunCam,
          d = G.uSunD.value,
          k = 0.012,
          f = c.sunAt || c.t;
        s.position.copy(f).addScaledVector(d, 80);
        s.position.x += Math.cos(la) * lr * 80 * k;
        s.position.z += Math.sin(la) * lr * 80 * k;
        const w = c.sunSize || 40;
        s.left = s.bottom = -w;
        s.right = s.top = w;
        s.lookAt(f);
        s.updateProjectionMatrix();
        s.updateMatrixWorld();
        G.uSunM.value.multiplyMatrices(s.projectionMatrix, s.matrixWorldInverse);
        G.uPass.value = 1;
        G.uSunT.value = null;
        r.setRenderTarget(this.sun);
        r.setClearColor(0xffffff, 1);
        r.clear();
        r.setClearColor(0, 1);
        world.traverse((o) => {
          if (o.userData.noShadow) {
            o.userData.v = o.visible;
            o.visible = false;
          }
        });
        r.render(world, s);
        world.traverse((o) => {
          if (o.userData.noShadow) o.visible = o.userData.v;
        });
        G.uSunT.value = this.sun.texture;
      }
      G.uMirrorK.value = c.mirror ?? 1;
      if (G.uMirrorK.value > 0) {
        // the floor's reflection: the world upside down
        G.uPass.value = 2;
        G.uMirror.value = null;
        const root = world.userData.root,
          fl = world.userData.floor;
        root.scale.y = -1;
        root.updateMatrixWorld(true);
        fl.visible = false;
        const hid = (world.userData.noMirror || []).filter((o) => o.visible);
        hid.forEach((o) => (o.visible = false));
        r.setRenderTarget(this.mir);
        r.clear();
        r.render(world, cam);
        root.scale.y = 1;
        root.updateMatrixWorld(true);
        fl.visible = true;
        hid.forEach((o) => (o.visible = true));
        G.uMirror.value = this.mir.texture;
      }
      G.uPass.value = 0;
      r.setRenderTarget(this.one);
      r.clear();
      r.render(world, cam);
      this.add.uniforms.a.value = this.one.texture;
      this.add.uniforms.k.value = 1 / n;
      this.put(this.add, this.sum, false);
    }
    let src = this.sum.texture,
      sw = this.w,
      sh = this.h;
    this.bl.forEach(([a, b], i) => {
      this.down.uniforms.a.value = src;
      this.down.uniforms.p.value.set(1 / sw, 1 / sh);
      this.down.uniforms.th.value = i ? 0 : (c.bloomAt ?? 0.72);
      this.put(this.down, a);
      this.blur.uniforms.a.value = a.texture;
      this.blur.uniforms.d.value.set(1 / a.width, 0);
      this.put(this.blur, b);
      this.blur.uniforms.a.value = b.texture;
      this.blur.uniforms.d.value.set(0, 1 / a.height);
      this.put(this.blur, a);
      src = a.texture;
      sw = a.width;
      sh = a.height;
    });
    const u = this.last.uniforms;
    u.a.value = this.sum.texture;
    this.bl.forEach(([a], i) => (u["b" + i].value = a.texture));
    u.bloom.value = c.bloom ?? 0.6;
    u.vig.value = c.vig ?? 0.55;
    u.seed.value = Math.round(t * 60) % 97;
    u.fade.value = c.fade ?? 1;
    u.ca.value = c.ca ?? 0;
    u.flash.value = c.flash ?? 0;
    u.sky.value = G.uSky.value;
    this.put(this.last, null);
    r.getContext().finish();
  }
}
