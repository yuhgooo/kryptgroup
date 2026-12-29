// The living brain: the person's notes as a 3D web of glowing gold stars and curved threads circling the orb.
// Pure layout() can be tested in Node; brain() draws with WebGL2 and manages pooled labels in #names.

import { EVEN, glide, pace, ROUND } from './pace.js';

const TAU = Math.PI * 2;
const INNER_R = 0.64;        // stay comfortably outside the 0.62 rule even after rounding
const OUTER_R = 0.96;
const AMBIENT_COUNT = 720;
const MAX_LABELS = 24;
const MAX_BEAMS = 8;
const WAKE_TIME = 3.0;       // seconds for the web to ignite outward from the orb
const USE_TIME = 4.0;        // seconds a read/write beam and star flare last and return to rest
const HOVER_PX = 26;
const FOV = 3.6;             // mild perspective so near stars read slightly larger than far ones
const FIT_SCALE = 0.90;      // compensates for max perspective magnification so the whole web stays inside rx/ry
const LINK_SEGS = 12;
const BEAM_SEGS = 20;
const NOTE_FLOATS = 12;      // x, y, z, vis, size, bright, seed, tintR, tintG, tintB, flare, hover
const LINK_FLOATS = 14;      // ax, ay, az, bx, by, bz, kind, vis, bow, seed, r, g, b, emphasis
const BEAM_FLOATS = 10;      // tx, ty, tz, dir, life, strength, seed, r, g, b

// ── Deterministic hashing and layout ──

// FNV-1a with Murmur3 finalizer for even avalanche across short folder/note names.
function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Pure gold/amber/bone palette matching orb.js (always r >= g >= b, never pink, purple, or green).
const TINTS = [
  [1.00, 0.58, 0.12], // classic gold
  [1.00, 0.50, 0.08], // rich amber
  [1.00, 0.78, 0.42], // warm bone-gold
  [1.00, 0.68, 0.24], // champagne
  [0.98, 0.52, 0.10], // deep amber
  [1.00, 0.62, 0.16], // honey
  [0.96, 0.55, 0.11], // bronze
  [1.00, 0.72, 0.30], // pale gold
];
const READ_GOLD = [1.00, 0.80, 0.44];  // pale warm gold (~#ffe2a0 after filmic rolloff)
const WRITE_AMBER = [1.00, 0.54, 0.09]; // deeper amber (~#ffab2e after filmic rolloff)

function folderTint(folder) {
  if (!folder) return TINTS[2]; // bone-gold for root notes
  return TINTS[hash(`tint:${folder}`) % TINTS.length];
}

// Build an orthonormal basis (u, v, dir) around unit vector dir.
function basis(dir) {
  const ref = Math.abs(dir[1]) < 0.8 ? [0, 1, 0] : [1, 0, 0];
  const ux = ref[1] * dir[2] - ref[2] * dir[1];
  const uy = ref[2] * dir[0] - ref[0] * dir[2];
  const uz = ref[0] * dir[1] - ref[1] * dir[0];
  const ul = Math.hypot(ux, uy, uz) || 1;
  const u = [ux / ul, uy / ul, uz / ul];
  const v = [
    dir[1] * u[2] - dir[2] * u[1],
    dir[2] * u[0] - dir[0] * u[2],
    dir[0] * u[1] - dir[1] * u[0],
  ];
  return [u, v];
}

// Deterministic region center for a named folder, pure function of folder name so other changes never shift it.
function folderCenter(folder) {
  const a = (hash(`az:${folder}`) / 4294967296) * TAU;
  const y = ((hash(`el:${folder}`) / 4294967296) * 2 - 1) * 0.56;
  const ring = Math.sqrt(Math.max(0.01, 1 - y * y));
  return [Math.cos(a) * ring, y, Math.sin(a) * ring];
}

function notePoint(name, folder, dup = 0) {
  const key = dup ? `${name}#${dup}` : name;
  const rng = makeRng(hash(`note:${key}`));
  if (!folder) {
    // Root notes spread smoothly around the orb like primary anchors.
    const a = (hash(`raz:${key}`) / 4294967296) * TAU;
    const y = ((hash(`rel:${key}`) / 4294967296) * 2 - 1) * 0.62;
    const ring = Math.sqrt(Math.max(0.01, 1 - y * y));
    const r = INNER_R + 0.08 + rng() * (OUTER_R - INNER_R - 0.08);
    return [Math.cos(a) * ring * r, y * r, Math.sin(a) * ring * r];
  }
  const dir = folderCenter(folder);
  const [u, v] = basis(dir);
  const cone = 0.36;
  const ang = rng() * TAU;
  const spread = Math.sqrt(rng()) * cone;
  const cs = Math.cos(spread), sn = Math.sin(spread);
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const x = dir[0] * cs + (u[0] * ca + v[0] * sa) * sn;
  const y = dir[1] * cs + (u[1] * ca + v[1] * sa) * sn;
  const z = dir[2] * cs + (u[2] * ca + v[2] * sa) * sn;
  const l = Math.hypot(x, y, z) || 1;
  const r = INNER_R + 0.02 + (OUTER_R - INNER_R - 0.02) * rng();
  return [x / l * r, y / l * r, z / l * r];
}

// Pure layout: Float32Array of x, y, z per note, inside the unit ball and never nearer than 0.62 to the middle.
export function layout(notes) {
  const list = Array.isArray(notes) ? notes : [];
  const out = new Float32Array(list.length * 3);
  const seen = new Map();
  for (let i = 0; i < list.length; i++) {
    const n = list[i] ?? {};
    const name = String(n.name ?? i);
    const folder = typeof n.folder === 'string' ? n.folder : '';
    const dup = seen.get(name) ?? 0;
    seen.set(name, dup + 1);
    const [x, y, z] = notePoint(name, folder, dup);
    out[i * 3] = x;
    out[i * 3 + 1] = y;
    out[i * 3 + 2] = z;
  }
  return out;
}

// Ambient constellation: 720 tiny points in an ellipsoidal shell with 2-3 fine neighbour threads each.
function buildAmbient(seed = 42) {
  const rng = makeRng(seed);
  const pts = new Float32Array(AMBIENT_COUNT * 4); // x, y, z, seed
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < AMBIENT_COUNT; i++) {
    const baseY = 1 - (i + 0.5) / AMBIENT_COUNT * 2;
    const jitterY = (rng() + rng() - 1) * 0.22;
    const rawY = Math.max(-0.92, Math.min(0.92, baseY * 0.85 + jitterY));
    const y = Math.sign(rawY) * Math.pow(Math.abs(rawY), 1.08);
    const ang = i * golden + (rng() - 0.5) * 0.42;
    const ring = Math.sqrt(Math.max(0.01, 1 - y * y));
    const shell = rng() < 0.20 ? 0.60 + rng() * 0.10 : 0.68 + Math.pow(rng(), 0.72) * 0.27;
    pts[i * 4] = Math.cos(ang) * ring * shell;
    pts[i * 4 + 1] = y * shell;
    pts[i * 4 + 2] = Math.sin(ang) * ring * shell;
    pts[i * 4 + 3] = rng();
  }

  const deg = new Uint8Array(AMBIENT_COUNT);
  const seen = new Set();
  const lines = [];
  const near = [];
  for (let i = 0; i < AMBIENT_COUNT; i++) {
    const want = rng() < 0.55 ? 3 : 2;
    if (deg[i] >= want) continue;
    near.length = 0;
    const ax = pts[i * 4], ay = pts[i * 4 + 1], az = pts[i * 4 + 2];
    for (let j = 0; j < AMBIENT_COUNT; j++) {
      if (i === j || deg[j] >= 4) continue;
      const dx = ax - pts[j * 4], dy = ay - pts[j * 4 + 1], dz = az - pts[j * 4 + 2];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < 0.17) near.push([d2, j]);
    }
    near.sort((a, b) => a[0] - b[0]);
    for (let k = 0; k < near.length && deg[i] < want; k++) {
      const j = near[k][1];
      const key = i < j ? i * AMBIENT_COUNT + j : j * AMBIENT_COUNT + i;
      if (seen.has(key)) continue;
      seen.add(key);
      deg[i]++;
      deg[j]++;
      lines.push(
        ax, ay, az,
        pts[j * 4], pts[j * 4 + 1], pts[j * 4 + 2],
        rng(),
        0.55 + rng() * 0.55,
      );
    }
  }
  return { points: pts, lines: new Float32Array(lines), lineCount: lines.length / 8 };
}

function titleOf(name) {
  const s = String(name ?? '').replace(/\/+$/, '');
  const idx = s.lastIndexOf('/');
  return idx >= 0 ? s.slice(idx + 1) : s;
}

// Mood table: turning speed, impulse pace, ambient brightness, star brightness, warm tint shift.
const GOLD = [1.0, 0.56, 0.10];
const MOODS = {
  idle:      { turn: 0.052, impulse: 1.0,  amb: 1.0,  stars: 1.0,  tint: GOLD, rate: 120 },
  listening: { turn: 0.068, impulse: 1.35, amb: 1.12, stars: 1.12, tint: [1.0, 0.62, 0.16], rate: 120 },
  thinking:  { turn: 0.145, impulse: 2.9,  amb: 1.28, stars: 1.24, tint: [1.0, 0.58, 0.12], rate: 120 },
  talking:   { turn: 0.082, impulse: 1.65, amb: 1.10, stars: 1.16, tint: [1.0, 0.60, 0.14], rate: 120 },
  happy:     { turn: 0.105, impulse: 1.9,  amb: 1.22, stars: 1.30, tint: [1.0, 0.66, 0.18], rate: 120 },
  alarm:     { turn: 0.125, impulse: 2.4,  amb: 1.15, stars: 1.28, tint: [1.0, 0.48, 0.10], rate: 120 },
  sleepy:    { turn: 0.015, impulse: 0.32, amb: 0.55, stars: 0.62, tint: [0.95, 0.48, 0.09], rate: 30 },
};

// ── Shared GLSL helpers ──

const GL_PROJ = `
uniform vec2 uView;      // canvas CSS pixels
uniform vec2 uCenter;    // orb center CSS pixels
uniform vec2 uRadii;     // rx, ry CSS pixels
uniform float uOrb;      // orb visible radius CSS pixels
uniform float uYaw;
uniform float uPitch;
uniform float uTime;     // wraps every ROUND seconds
uniform float uPulse;    // accumulated impulse clock, wraps every ROUND seconds
uniform float uWake;     // 0..WAKE_TIME
uniform float uLevel;    // 0..1
uniform float uCalm;     // 0 or 1
uniform float uAmb;      // mood ambient gain
uniform float uStars;    // mood star gain
uniform float uImpulse;  // mood impulse strength
uniform float uLinkGain; // gentle density balance for large vaults
uniform vec3 uMoodTint;
${EVEN}

vec4 project3(vec3 p) {
  float cy = cos(uYaw), sy = sin(uYaw);
  float x1 = p.x * cy + p.z * sy;
  float z1 = -p.x * sy + p.z * cy;
  float cx = cos(uPitch), sx = sin(uPitch);
  float y2 = p.y * cx - z1 * sx;
  float z2 = p.y * sx + z1 * cx;
  float k = ${FOV.toFixed(1)} / (${FOV.toFixed(1)} - z2);
  vec2 screen = vec2(uCenter.x + x1 * uRadii.x * ${FIT_SCALE.toFixed(2)} * k, uCenter.y - y2 * uRadii.y * ${FIT_SCALE.toFixed(2)} * k);
  return vec4(screen, z2, k);
}

// Keep every shader colour firmly inside warm gold/amber/bone (never pink, purple, or green).
vec3 keepGold(vec3 c) {
  float r = max(c.r, 0.0);
  float g = clamp(c.g, r * 0.50, r * 0.85);
  float b = clamp(c.b, 0.0, g * 0.68);
  return vec3(r, g, b);
}

vec2 toClip(vec2 px) {
  return vec2(px.x / uView.x * 2.0 - 1.0, 1.0 - px.y / uView.y * 2.0);
}

float orbOcc(vec2 px, float z) {
  float d = length(px - uCenter);
  float behind = 1.0 - smoothstep(-0.22, 0.10, z);
  float inside = 1.0 - smoothstep(uOrb * 0.80, uOrb * 1.06, d);
  return 1.0 - behind * inside * 0.97;
}

float wakeWave(float r, float seed) {
  float front = (uWake / ${WAKE_TIME.toFixed(1)}) * 1.28;
  float d = r + seed * 0.08 - 0.08;
  float show = smoothstep(d - 0.06, d + 0.14, front);
  float endFade = 1.0 - smoothstep(${(WAKE_TIME - 0.45).toFixed(1)}, ${WAKE_TIME.toFixed(1)}, uWake);
  float fd = (front - d) * 8.5;
  float flash = exp(-fd * fd) * smoothstep(0.0, 0.2, uWake) * endFade;
  return show * (1.0 + flash * 1.5);
}

float wakeAlpha(float r, float seed) {
  float front = (uWake / ${WAKE_TIME.toFixed(1)}) * 1.28;
  float d = r + seed * 0.08 - 0.08;
  return smoothstep(d - 0.06, d + 0.12, front);
}

// Travelling comet impulse along u in 0..1.
float comet(float u, float seed, float speed, float every) {
  float phase = fract(uPulse * even(speed / every) + seed * 7.31);
  float head = phase * (1.0 + every * 0.35) - 0.15;
  float dir = fract(seed * 19.7) < 0.5 ? u : (1.0 - u);
  float d = head - dir;
  float tail = exp(-max(d, 0.0) * 7.2) * smoothstep(-0.04, 0.02, d);
  float nose = exp(-d * d * 260.0);
  return clamp(max(tail * 0.72, nose), 0.0, 1.0) * (1.0 - uCalm);
}
`;

// ── Additive HDR Layer Shaders (output linear light into offscreen FBO) ──

const AMB_LINE = [`#version 300 es
layout(location=0) in vec2 corner;
layout(location=1) in vec3 a;
layout(location=2) in vec3 b;
layout(location=3) in float seed;
layout(location=4) in float bright;
out float vCross;
out float vAlong;
out float vHeat;
out vec3 vColor;
${GL_PROJ}
void main() {
  vec4 pa = project3(a), pb = project3(b);
  vec2 d = pb.xy - pa.xy;
  float len = length(d);
  vec2 dir = len > 0.01 ? d / len : vec2(1.0, 0.0);
  vec2 perp = vec2(-dir.y, dir.x);
  float hw = 1.45; // >= 1.2 px visible anti-aliased stroke so lines never crawl
  vec2 px = mix(pa.xy, pb.xy, corner.x) + perp * (corner.y * hw);
  float z = mix(pa.z, pb.z, corner.x);
  float r = length(mix(a, b, corner.x));
  float depth = mix(0.24, 0.90, clamp(z * 0.5 + 0.5, 0.0, 1.0));
  float occ = orbOcc(px, z);
  float orbSoft = mix(0.28, 1.0, smoothstep(uOrb * 0.45, uOrb * 1.15, length(px - uCenter)));
  float imp = comet(corner.x, seed, 0.45, 3.0) * (0.45 + 0.75 * smoothstep(0.55, 0.98, fract(seed * 41.3)));
  float wk = wakeWave(r, seed);
  float wa = wakeAlpha(r, seed);
  vCross = corner.y;
  vAlong = corner.x;
  vHeat = (0.145 * bright + imp * 0.55 * uImpulse) * depth * occ * orbSoft * wa * wk * uAmb * (1.0 + uLevel * 0.28);
  vec3 baseCol = mix(vec3(0.92, 0.40, 0.07), uMoodTint, 0.58);
  vColor = mix(baseCol, vec3(1.0, 0.78, 0.42), clamp(imp * 0.7, 0.0, 0.7));
  gl_Position = vec4(toClip(px), 0.0, 1.0);
}`, `#version 300 es
precision highp float;
in float vCross;
in float vAlong;
in float vHeat;
in vec3 vColor;
out vec4 color;
void main() {
  float line = exp(-vCross * vCross * 5.2);
  float tip = smoothstep(0.0, 0.05, vAlong) * (1.0 - smoothstep(0.95, 1.0, vAlong));
  color = vec4(vColor * (vHeat * line * tip), 0.0);
}`];

const AMB_DOT = [`#version 300 es
layout(location=0) in vec2 corner;
layout(location=1) in vec4 pt; // x, y, z, seed
out vec2 vUv;
out float vHeat;
out vec3 vColor;
${GL_PROJ}
void main() {
  vec4 p = project3(pt.xyz);
  float zNorm = clamp(p.z * 0.5 + 0.5, 0.0, 1.0);
  float occ = orbOcc(p.xy, p.z);
  float orbSoft = mix(0.32, 1.0, smoothstep(uOrb * 0.44, uOrb * 1.12, length(p.xy - uCenter)));
  float tw = mix(0.76 + 0.24 * swing(uTime, 0.9 + pt.w * 2.2, pt.w * 25.0), 1.0, uCalm);
  float size = mix(1.7, 2.8, zNorm) * (0.76 + pt.w * 0.50) * p.w * 0.92;
  vec2 local = corner * vec2(2.0, 1.0) - vec2(1.0, 0.0);
  vec2 px = p.xy + local * size;
  float r = length(pt.xyz);
  float wk = wakeWave(r, pt.w);
  float wa = wakeAlpha(r, pt.w);
  vUv = local;
  vHeat = mix(0.22, 0.65, zNorm) * occ * orbSoft * tw * wa * wk * uAmb * (1.0 + uLevel * 0.26);
  vColor = mix(uMoodTint, vec3(1.0, 0.80, 0.46), pt.w * 0.35);
  gl_Position = vec4(toClip(px), 0.0, 1.0);
}`, `#version 300 es
precision highp float;
in vec2 vUv;
in float vHeat;
in vec3 vColor;
out vec4 color;
void main() {
  float d2 = dot(vUv, vUv);
  float dotCore = exp(-d2 * 13.0) + exp(-d2 * 3.4) * 0.24;
  color = vec4(vColor * (vHeat * dotCore), 0.0);
}`];

// Curved link threads (real links + faint same-folder links) evaluated smoothly on the GPU.
const LINK_SHADER = [`#version 300 es
layout(location=0) in vec3 a;
layout(location=1) in vec3 b;
layout(location=2) in vec4 meta;  // kind (0 folder, 1 real), vis, bow, seed
layout(location=3) in vec4 tint;  // r, g, b, emphasis (hover/active)
out float vCross;
out float vAlong;
out float vHeat;
out vec3 vColor;
${GL_PROJ}
vec3 curveAt(vec3 p0, vec3 p2, vec3 ctrl, float u) {
  float s = 1.0 - u;
  return s * s * p0 + 2.0 * s * u * ctrl + u * u * p2;
}
void main() {
  int seg = gl_VertexID / 2;
  float side = (gl_VertexID & 1) == 0 ? -1.0 : 1.0;
  float u = float(seg) / ${LINK_SEGS}.0;
  vec3 mid = (a + b) * 0.5;
  float ml = length(mid);
  vec3 outDir = ml > 0.001 ? mid / ml : vec3(0.0, 1.0, 0.0);
  // Bow outward so threads arch gracefully around the orb, clamped inside the fit ellipsoid.
  vec3 ctrl = mid + outDir * meta.z;
  float cr = length(ctrl);
  if (cr > 0.96) ctrl *= 0.96 / cr;
  vec3 p3 = curveAt(a, b, ctrl, u);
  vec3 p3n = curveAt(a, b, ctrl, min(1.0, u + 0.04));
  vec3 p3p = curveAt(a, b, ctrl, max(0.0, u - 0.04));
  if (length(p3) > 0.97) p3 *= 0.97 / length(p3);
  vec4 sp = project3(p3);
  vec4 spn = project3(p3n);
  vec4 spp = project3(p3p);
  vec2 tang = spn.xy - spp.xy;
  float tl = length(tang);
  vec2 dir = tl > 0.001 ? tang / tl : vec2(1.0, 0.0);
  vec2 perp = vec2(-dir.y, dir.x);
  float isReal = meta.x;
  float emp = tint.w;
  float hw = mix(1.25, 1.65, isReal) + emp * 1.35;
  vec2 px = sp.xy + perp * (side * hw);
  float depth = mix(0.28, 1.0, clamp(sp.z * 0.5 + 0.5, 0.0, 1.0));
  float occ = orbOcc(px, sp.z);
  float imp = comet(u, meta.w, mix(0.45, 0.92, isReal), mix(3.4, 2.2, isReal)) * mix(0.32, 1.0, isReal);
  float imp2 = isReal > 0.5 ? comet(u, fract(meta.w + 0.43), 1.38, 3.6) * 0.65 : 0.0;
  float pulse = clamp(imp + imp2, 0.0, 1.35);
  float wa = wakeAlpha(max(length(a), length(b)), meta.w);
  float wakeDraw = smoothstep(u - 0.04, u + 0.06, clamp((uWake / ${WAKE_TIME.toFixed(1)}) * 1.5 - length(mid) * 0.45, 0.0, 1.2));
  float baseA = mix(0.11, 0.28, isReal) * mix(uLinkGain, 1.0, emp);
  float empBoost = emp * mix(0.55, 0.95, isReal);
  vCross = side;
  vAlong = u;
  vHeat = (baseA + empBoost + pulse * (0.58 * mix(uLinkGain, 1.0, emp) + emp * 0.55) * uImpulse) * depth * occ * meta.y * wa * wakeDraw * (1.0 + uLevel * 0.30);
  vec3 col = mix(tint.rgb, uMoodTint, 0.30);
  vColor = mix(col, vec3(1.0, 0.84, 0.52), clamp(pulse * 0.55 + emp * 0.42, 0.0, 0.85));
  gl_Position = vec4(toClip(px), 0.0, 1.0);
}`, `#version 300 es
precision highp float;
in float vCross;
in float vAlong;
in float vHeat;
in vec3 vColor;
out vec4 color;
void main() {
  float core = exp(-vCross * vCross * 5.8);
  float halo = exp(-vCross * vCross * 1.6) * 0.18;
  float tip = smoothstep(0.0, 0.04, vAlong) * (1.0 - smoothstep(0.96, 1.0, vAlong));
  color = vec4(vColor * (vHeat * (core + halo) * tip), 0.0);
}`];

// Crisp film-grade note stars: pinpoint white-gold core, delicate halo, hairline ring, subtle hub flare.
const NOTE_SHADER = [`#version 300 es
layout(location=0) in vec2 corner;
layout(location=1) in vec3 pos;
layout(location=2) in vec4 shape; // vis, size, bright, seed
layout(location=3) in vec3 tint;
layout(location=4) in vec2 state; // flare (0..1 from use), hover (0..1)
out vec2 vUv;
out float vHeat;
out float vFlare;
out float vHover;
out float vHub;
out vec3 vTint;
${GL_PROJ}
void main() {
  vec4 p = project3(pos);
  float zNorm = clamp(p.z * 0.5 + 0.5, 0.0, 1.0);
  float occ = orbOcc(p.xy, p.z);
  float breath = mix(0.92 + 0.08 * swing(uTime, 1.1 + shape.w * 1.4, shape.w * 17.0), 1.0, uCalm);
  float wakeR = length(pos);
  float wk = wakeWave(wakeR, shape.w);
  float wa = wakeAlpha(wakeR, shape.w);
  float sz = shape.y * mix(0.76, 1.14, zNorm) * p.w * clamp(1.0 + state.x * 0.52 + state.y * 0.34 + uLevel * 0.06, 1.0, 1.6);
  vec2 local = corner * vec2(2.0, 1.0) - vec2(1.0, 0.0);
  vec2 px = p.xy + local * sz;
  vUv = local;
  vHeat = shape.x * shape.z * mix(0.45, 1.15, zNorm) * occ * breath * wa * wk * uStars * (1.0 + state.x * 1.15 + state.y * 0.72 + uLevel * 0.24);
  vFlare = state.x;
  vHover = state.y;
  vHub = clamp((shape.y - 11.5) / 8.0, 0.0, 1.0);
  vTint = keepGold(mix(tint, uMoodTint, 0.22));
  gl_Position = vec4(toClip(px), 0.0, 1.0);
}`, `#version 300 es
precision highp float;
in vec2 vUv;
in float vHeat;
in float vFlare;
in float vHover;
in float vHub;
in vec3 vTint;
out vec4 color;
void main() {
  float d = length(vUv);
  if (d > 1.02) discard;
  float core = exp(-d * d * 80.0) * 1.75;
  float inner = exp(-d * d * 22.0) * 0.52;
  float halo = exp(-d * d * 4.5) * (0.12 + vFlare * 0.28 + vHover * 0.16);
  // Hairline circular ring around every note star.
  float ringR = 0.44 + vHover * 0.10;
  float rd = (d - ringR) / 0.028;
  float ring = exp(-rd * rd) * (0.34 + vHover * 0.58 + vFlare * 0.48);
  // Delicate second outer ring on hubs, hovered, and active notes.
  float outerR = 0.72 + vFlare * 0.16;
  float od = (d - outerR) / 0.022;
  float outer = exp(-od * od) * (vHub * 0.18 + vHover * 0.44 + vFlare * 0.62);
  // Razor-fine 4-point optical glint on bright/hovered/active stars.
  float sp = (exp(-vUv.y * vUv.y * 420.0) * exp(-abs(vUv.x) * 4.2) + exp(-vUv.x * vUv.x * 420.0) * exp(-abs(vUv.y) * 4.2));
  float glint = sp * (0.08 + vHub * 0.26 + vHover * 0.55 + vFlare * 0.90);

  float intensity = vHeat * (core + inner + halo + ring + outer + glint);
  // White-hot center rolls smoothly into warm tint toward the halo and ring.
  vec3 col = vTint * (halo + ring * 0.85 + outer * 0.85) + vec3(1.0, 0.88, 0.62) * (inner + glint * 0.9) + vec3(1.0, 0.96, 0.86) * core;
  color = vec4(col * (intensity / max(core + inner + halo + ring + outer + glint, 0.001)), 0.0);
}`];

// Curved luminous beams between the orb rim and active/hovered notes.
const BEAM_SHADER = [`#version 300 es
layout(location=0) in vec3 target;
layout(location=1) in vec4 info;   // dir (-1 read note->orb, +1 write orb->note, 0 hover), life, strength, seed
layout(location=2) in vec3 tint;
out float vCross;
out float vAlong;
out float vHeat;
out float vDir;
out float vLife;
out vec3 vColor;
${GL_PROJ}
vec3 beamAt(vec3 p0, vec3 p2, vec3 ctrl, float u) {
  float s = 1.0 - u;
  return s * s * p0 + 2.0 * s * u * ctrl + u * u * p2;
}
void main() {
  int seg = gl_VertexID / 2;
  float side = (gl_VertexID & 1) == 0 ? -1.0 : 1.0;
  float u = float(seg) / ${BEAM_SEGS}.0; // 0 = orb edge, 1 = note
  float tl = length(target);
  vec3 nDir = tl > 0.001 ? target / tl : vec3(1.0, 0.0, 0.0);
  vec3 start = nDir * 0.34;
  vec3 mid = (start + target) * 0.5;
  vec3 perp3 = normalize(cross(nDir, abs(nDir.y) < 0.8 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 ctrl = mid + perp3 * (0.14 * (info.w * 2.0 - 1.0));
  if (length(ctrl) > 0.96) ctrl *= 0.96 / length(ctrl);
  vec3 p3 = beamAt(start, target, ctrl, u);
  vec3 p3n = beamAt(start, target, ctrl, min(1.0, u + 0.03));
  vec3 p3p = beamAt(start, target, ctrl, max(0.0, u - 0.03));
  if (length(p3) > 0.97) p3 *= 0.97 / length(p3);
  vec4 sp = project3(p3);
  vec4 spn = project3(p3n);
  vec4 spp = project3(p3p);
  vec2 tang = spn.xy - spp.xy;
  float sl = length(tang);
  vec2 d2 = sl > 0.001 ? tang / sl : vec2(1.0, 0.0);
  vec2 n2 = vec2(-d2.y, d2.x);
  float hw = info.z > 0.8 ? 5.6 : 3.2;
  vec2 px = sp.xy + n2 * (side * hw);
  vCross = side;
  vAlong = u;
  vHeat = info.y * info.z;
  vDir = info.x;
  vLife = info.y;
  vColor = keepGold(tint);
  gl_Position = vec4(toClip(px), 0.0, 1.0);
}`, `#version 300 es
precision highp float;
in float vCross;
in float vAlong;
in float vHeat;
in float vDir;
in float vLife;
in vec3 vColor;
out vec4 color;
void main() {
  float core = exp(-vCross * vCross * 22.0);
  float glow = exp(-vCross * vCross * 2.6) * 0.28;
  float energy = 0.38;
  if (abs(vDir) > 0.5) {
    float pos = vDir > 0.0 ? vAlong : (1.0 - vAlong);
    float age = 1.0 - vLife;
    float p1 = fract(age * 2.6 + 0.06);
    float p2 = fract(age * 2.6 + 0.56);
    float d1 = (pos - p1) * 5.2;
    float d2 = (pos - p2) * 6.0;
    float h1 = exp(-d1 * d1);
    float h2 = exp(-d2 * d2) * 0.72;
    energy = 0.34 + max(h1, h2) * 1.9;
  }
  float ends = smoothstep(0.0, 0.05, vAlong) * (1.0 - smoothstep(0.95, 1.0, vAlong));
  float a = vHeat * (core + glow) * energy * ends;
  vec3 hotCol = vDir > 0.0 ? vec3(1.0, 0.78, 0.34) : vec3(1.0, 0.89, 0.62);
  float hotMix = vDir > 0.0 ? clamp((core * energy - 0.45) * 0.5, 0.0, 0.55) : clamp((core * energy - 0.35) * 0.65, 0.0, 0.78);
  vec3 col = mix(vColor, hotCol, hotMix);
  color = vec4(col * a, 0.0);
}`];

// Filmic tone-mapping finish pass: valid premultiplied alpha (rgb <= a <= 1), incandescent amber->white burn.
const FINISH_SHADER = [`#version 300 es
layout(location=0) in vec2 corner;
out vec2 vUv;
void main() {
  vUv = corner * 0.5 + 0.5;
  gl_Position = vec4(corner, 0.0, 1.0);
}`, `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
out vec4 color;
void main() {
  vec3 light = max(texture(uTex, vUv).rgb, vec3(0.0));
  vec3 glow = 1.0 - exp(-light * 1.42);
  // Guarantee final output stays strictly warm gold/amber/bone (never pink, purple, or green) even where glows stack.
  float gr = max(glow.r, 0.0);
  float gg = clamp(glow.g, gr * 0.48, gr * 0.89);
  float gb = clamp(glow.b, 0.0, gg * 0.72);
  glow = vec3(gr, gg, gb);
  float peak = max(glow.r, max(glow.g, glow.b));
  color = vec4(glow, peak);
}`];

// ── WebGL helpers ──

function compile(gl, vertex, fragment) {
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      throw new Error(gl.getShaderInfoLog(sh) || 'shader compile failed');
    }
    gl.attachShader(prog, sh);
  }
  gl.linkProgram(prog);
  const locs = new Map();
  return {
    use: () => gl.useProgram(prog),
    at: (n) => {
      if (!locs.has(n)) locs.set(n, gl.getUniformLocation(prog, n));
      return locs.get(n);
    },
  };
}

// ── Public brain() controller ──

export function brain(canvas, names) {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    failIfMajorPerformanceCaveat: false,
  });
  if (!gl) return null;

  const amb = buildAmbient(42);
  let kit = null;
  let viewW = 1, viewH = 1, dpr = 1;

  const byName = new Map();
  let allNotes = [];
  let labelPool = [];
  let labelRank = [];
  let hoveredName = null;
  let hoverThread = { at: 0, go: 0 };

  let noteData = new Float32Array(64 * NOTE_FLOATS);
  let linkData = new Float32Array(128 * LINK_FLOATS);
  let beamData = new Float32Array((MAX_BEAMS + 1) * BEAM_FLOATS);
  let links = [];
  let linkCount = 0;
  let noteCount = 0;
  let beamDataCount = 0;

  const beams = Array.from({ length: MAX_BEAMS }, () => ({ active: false, rec: null, dir: 1, age: 0, seed: 0 }));
  let beamCursor = 0;

  let yaw = 0.25, pitch = 0.16;
  const spinV = { x: 0, y: 0 };
  const fitGoal = { x: 640, y: 360, orb: 180, rx: 460, ry: 300 };
  const fitNow = {
    x: { at: 640, go: 0 },
    y: { at: 360, go: 0 },
    orb: { at: 180, go: 0 },
    rx: { at: 460, go: 0 },
    ry: { at: 300, go: 0 },
  };
  let fitted = false;

  let moodGoal = MOODS.idle;
  const moodNow = {
    turn: { at: MOODS.idle.turn, go: 0 },
    impulse: { at: MOODS.idle.impulse, go: 0 },
    amb: { at: MOODS.idle.amb, go: 0 },
    stars: { at: MOODS.idle.stars, go: 0 },
    tr: { at: MOODS.idle.tint[0], go: 0 },
    tg: { at: MOODS.idle.tint[1], go: 0 },
    tb: { at: MOODS.idle.tint[2], go: 0 },
  };
  let voiceGoal = 0;
  let voiceNow = 0;
  let calmOn = false;
  let lit = false;              // nothing shows until wake() or start()
  let waking = 0;
  let maxRate = 120;
  let time = 12;
  let pulse = 12;
  let raf = 0;
  const due = pace();

  const proj = { sx: 0, sy: 0, z: 0, k: 1 };
  const labelOrder = [];
  const labelPlaced = [];
  let starX = new Float32Array(64);
  let starY = new Float32Array(64);
  let starR = new Float32Array(64);
  let starCount = 0;

  function projectNote(rec) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const x = rec.x.at, y = rec.y.at, z = rec.z.at;
    const x1 = x * cy + z * sy;
    const z1 = -x * sy + z * cy;
    const cx = Math.cos(pitch), sx = Math.sin(pitch);
    const y2 = y * cx - z1 * sx;
    const z2 = y * sx + z1 * cx;
    const k = FOV / (FOV - z2);
    proj.sx = fitNow.x.at + x1 * fitNow.rx.at * FIT_SCALE * k;
    proj.sy = fitNow.y.at - y2 * fitNow.ry.at * FIT_SCALE * k;
    proj.z = z2;
    proj.k = k;
    return proj;
  }

  function smooth(e0, e1, x) {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  }

  function orbOccJs(sx, sy, z) {
    const d = Math.hypot(sx - fitNow.x.at, sy - fitNow.y.at);
    const orb = fitNow.orb.at;
    return 1 - (1 - smooth(-0.22, 0.10, z)) * (1 - smooth(orb * 0.80, orb * 1.06, d)) * 0.97;
  }

  function makeTarget(w, h) {
    const deep = Boolean(gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float'));
    const tex = gl.createTexture();
    const fbo = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (deep) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) {
      gl.texParameteri(gl.TEXTURE_2D, k, v);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fbo, w, h };
  }

  function ensureTarget() {
    if (!kit || gl.isContextLost()) return;
    const w = Math.max(1, canvas.width), h = Math.max(1, canvas.height);
    if (kit.target && kit.target.w === w && kit.target.h === h) return;
    if (kit.target) {
      gl.deleteTexture(kit.target.tex);
      gl.deleteFramebuffer(kit.target.fbo);
    }
    kit.target = makeTarget(w, h);
  }

  function setup() {
    if (gl.isContextLost()) return;
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), gl.STATIC_DRAW);

    const screenQuad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, screenQuad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    const ambLineProg = compile(gl, AMB_LINE[0], AMB_LINE[1]);
    const ambDotProg = compile(gl, AMB_DOT[0], AMB_DOT[1]);
    const linkProg = compile(gl, LINK_SHADER[0], LINK_SHADER[1]);
    const noteProg = compile(gl, NOTE_SHADER[0], NOTE_SHADER[1]);
    const beamProg = compile(gl, BEAM_SHADER[0], BEAM_SHADER[1]);
    const finishProg = compile(gl, FINISH_SHADER[0], FINISH_SHADER[1]);

    const ambLineVao = gl.createVertexArray();
    gl.bindVertexArray(ambLineVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const ambLineBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, ambLineBuf);
    gl.bufferData(gl.ARRAY_BUFFER, amb.lines, gl.STATIC_DRAW);
    for (const [loc, size, off] of [[1, 3, 0], [2, 3, 3], [3, 1, 6], [4, 1, 7]]) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 32, off * 4);
      gl.vertexAttribDivisor(loc, 1);
    }

    const ambDotVao = gl.createVertexArray();
    gl.bindVertexArray(ambDotVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const ambDotBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, ambDotBuf);
    gl.bufferData(gl.ARRAY_BUFFER, amb.points, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 16, 0);
    gl.vertexAttribDivisor(1, 1);

    const linkVao = gl.createVertexArray();
    gl.bindVertexArray(linkVao);
    const linkBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, linkBuf);
    gl.bufferData(gl.ARRAY_BUFFER, linkData.byteLength, gl.DYNAMIC_DRAW);
    for (const [loc, size, off] of [[0, 3, 0], [1, 3, 3], [2, 4, 6], [3, 4, 10]]) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, LINK_FLOATS * 4, off * 4);
      gl.vertexAttribDivisor(loc, 1);
    }

    const noteVao = gl.createVertexArray();
    gl.bindVertexArray(noteVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const noteBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, noteBuf);
    gl.bufferData(gl.ARRAY_BUFFER, noteData.byteLength, gl.DYNAMIC_DRAW);
    for (const [loc, size, off] of [[1, 3, 0], [2, 4, 3], [3, 3, 7], [4, 2, 10]]) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, NOTE_FLOATS * 4, off * 4);
      gl.vertexAttribDivisor(loc, 1);
    }

    const beamVao = gl.createVertexArray();
    gl.bindVertexArray(beamVao);
    const beamBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, beamBuf);
    gl.bufferData(gl.ARRAY_BUFFER, beamData.byteLength, gl.DYNAMIC_DRAW);
    for (const [loc, size, off] of [[0, 3, 0], [1, 4, 3], [2, 3, 7]]) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, BEAM_FLOATS * 4, off * 4);
      gl.vertexAttribDivisor(loc, 1);
    }

    const finishVao = gl.createVertexArray();
    gl.bindVertexArray(finishVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, screenQuad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    gl.disable(gl.DEPTH_TEST);
    kit = {
      ambLineProg, ambDotProg, linkProg, noteProg, beamProg, finishProg,
      ambLineVao, ambDotVao, linkVao, noteVao, beamVao, finishVao,
      linkBuf, noteBuf, beamBuf,
      linkCap: linkData.byteLength,
      noteCap: noteData.byteLength,
      target: null,
    };
    ensureTarget();
  }

  function setShared(prog) {
    const u = prog.at;
    gl.uniform2f(u('uView'), viewW, viewH);
    gl.uniform2f(u('uCenter'), fitNow.x.at, fitNow.y.at);
    gl.uniform2f(u('uRadii'), fitNow.rx.at, fitNow.ry.at);
    gl.uniform1f(u('uOrb'), fitNow.orb.at);
    gl.uniform1f(u('uYaw'), yaw);
    gl.uniform1f(u('uPitch'), pitch);
    gl.uniform1f(u('uTime'), time % ROUND);
    gl.uniform1f(u('uPulse'), pulse % ROUND);
    gl.uniform1f(u('uWake'), waking);
    gl.uniform1f(u('uLevel'), voiceNow);
    gl.uniform1f(u('uCalm'), calmOn ? 1 : 0);
    gl.uniform1f(u('uAmb'), moodNow.amb.at);
    gl.uniform1f(u('uStars'), moodNow.stars.at);
    gl.uniform1f(u('uImpulse'), moodNow.impulse.at);
    gl.uniform1f(u('uLinkGain'), Math.max(0.38, Math.min(1.0, 1 / Math.sqrt(Math.max(1, linkCount / 36)))));
    gl.uniform3f(u('uMoodTint'), moodNow.tr.at, moodNow.tg.at, moodNow.tb.at);
  }

  // ── Label pool ──

  function ensureLabelPool() {
    if (!names || labelPool.length) return;
    for (let i = 0; i < MAX_LABELS; i++) {
      const el = document.createElement('div');
      el.className = 'name';
      el.style.opacity = '0';
      el.style.transform = 'translate3d(-9999px, -9999px, 0)';
      names.appendChild(el);
      labelPool.push({
        el,
        name: '',
        w: 60,
        h: 16,
        alpha: { at: 0, go: 0 },
        side: -1,      // 0 = right, 1 = left, 2 = below, -1 = none
        sideAge: 9,    // seconds kept on current side (hysteresis >= 1.0 s)
        tx: 0,
        ty: 0,
        px: 0,
        py: 0,
        pr: 0,
        z: -1,
        occ: 1,
        isHover: false,
        isUsing: false,
        rec: null,
      });
    }
  }

  function assignLabels() {
    if (!names) return;
    ensureLabelPool();
    const alive = allNotes.filter((n) => !n.leaving);
    const ranked = alive.slice().sort((a, b) => (b.score - a.score) || a.name.localeCompare(b.name));
    labelRank = ranked.slice(0, MAX_LABELS).map((n) => n.name);
  }

  function rectHitsCircle(x0, y0, x1, y1, cx, cy, r) {
    const nx = x0 > cx ? x0 : x1 < cx ? x1 : cx;
    const ny = y0 > cy ? y0 : y1 < cy ? y1 : cy;
    const dx = nx - cx, dy = ny - cy;
    return dx * dx + dy * dy < r * r;
  }

  function rectPos(side, sx, sy, sr, w, h) {
    const gap = Math.max(8, sr + 6);
    if (side === 0) return [sx + gap, sy - h * 0.5];       // right
    if (side === 1) return [sx - gap - w, sy - h * 0.5];   // left
    return [sx - w * 0.5, sy + gap + 1];                   // below
  }

  function slotFree(x0, y0, w, h, selfRec, orbCx, orbCy, orbR) {
    const x1 = x0 + w, y1 = y0 + h;
    if (x0 < 4 || x1 > viewW - 4 || y0 < 4 || y1 > viewH - 4) return false;
    // Never lie over the orb disc (hide rather than dim).
    if (rectHitsCircle(x0 - 2, y0 - 2, x1 + 2, y1 + 2, orbCx, orbCy, orbR + 6)) return false;
    // Never overlap another placed label.
    const px0 = x0 - 6, px1 = x1 + 6, py0 = y0 - 4, py1 = y1 + 4;
    for (let j = 0; j < labelPlaced.length; j++) {
      const o = labelPlaced[j];
      if (px0 < o.x1 && px1 > o.x0 && py0 < o.y1 && py1 > o.y0) return false;
    }
    // Never overlap another visible note's star core/ring.
    for (let j = 0; j < starCount; j++) {
      const other = allNotes[j];
      if (!other || other === selfRec || other.leaving || other.vis.at < 0.15) continue;
      if (rectHitsCircle(x0 - 1, y0 - 1, x1 + 1, y1 + 1, starX[j], starY[j], starR[j])) return false;
    }
    return true;
  }

  function updateLabels(dt) {
    if (!names || !labelPool.length) return;
    const orbCx = fitNow.x.at, orbCy = fitNow.y.at, orbR = fitNow.orb.at;

    // Precompute screen circles for all visible stars once per frame.
    if (starX.length < allNotes.length) {
      const cap = Math.max(64, allNotes.length * 2);
      starX = new Float32Array(cap);
      starY = new Float32Array(cap);
      starR = new Float32Array(cap);
    }
    starCount = allNotes.length;
    for (let i = 0; i < starCount; i++) {
      const n = allNotes[i];
      const p = projectNote(n);
      const hidden = p.z < 0 && Math.hypot(p.sx - orbCx, p.sy - orbCy) < orbR * 1.02;
      starX[i] = p.sx;
      starY[i] = p.sy;
      if (hidden || n.vis.at < 0.15) {
        starR[i] = 0;
      } else {
        const zNorm = Math.max(0, Math.min(1, p.z * 0.5 + 0.5));
        const boost = Math.min(1.6, 1 + n.flare.at * 0.52 + n.hover.at * 0.34);
        starR[i] = n.size * (0.76 + 0.38 * zNorm) * p.k * boost * 0.34 + 1;
      }
    }

    const hoverOut = hoveredName && !labelRank.includes(hoveredName) && byName.has(hoveredName);
    labelOrder.length = 0;

    for (let i = 0; i < MAX_LABELS; i++) {
      const slot = labelPool[i];
      let targetName = labelRank[i] ?? '';
      if (hoverOut && i === MAX_LABELS - 1) targetName = hoveredName;
      const rec = targetName ? byName.get(targetName) : null;
      if (!rec || !lit) {
        const a = glide(slot.alpha, 0, 14, dt);
        slot.el.style.opacity = a < 0.01 ? '0' : a.toFixed(3);
        continue;
      }
      if (slot.name !== rec.name) {
        slot.name = rec.name;
        slot.el.textContent = rec.title;
        slot.w = slot.el.offsetWidth || Math.max(28, rec.title.length * 7.2);
        slot.h = slot.el.offsetHeight || 16;
        slot.side = -1;
        slot.sideAge = 9;
      }
      const p = projectNote(rec);
      const isHover = rec.name === hoveredName;
      const isUsing = rec.useAge < USE_TIME;
      const zNorm = Math.max(0, Math.min(1, p.z * 0.5 + 0.5));
      const boost = Math.min(1.6, 1 + rec.flare.at * 0.52 + rec.hover.at * 0.34);
      slot.px = p.sx;
      slot.py = p.sy;
      slot.pr = rec.size * (0.76 + 0.38 * zNorm) * p.k * boost * 0.50 + 2;
      slot.z = p.z;
      slot.rec = rec;
      slot.isHover = isHover;
      slot.isUsing = isUsing;
      slot.occ = orbOccJs(p.sx, p.sy, p.z);
      slot.sideAge += dt;
      labelOrder.push(slot);
    }

    // Importance order: hovered, then active use(), then score, then frontmost.
    labelOrder.sort((a, b) =>
      (b.isHover - a.isHover) ||
      (b.isUsing - a.isUsing) ||
      (b.rec.score - a.rec.score) ||
      (b.z - a.z)
    );
    labelPlaced.length = 0;

    for (let i = 0; i < labelOrder.length; i++) {
      const s = labelOrder[i];
      const onOrb = Math.hypot(s.px - orbCx, s.py - orbCy) < orbR + 4;
      const wakeR = Math.hypot(s.rec.x.at, s.rec.y.at, s.rec.z.at);
      const wk = smooth(wakeR - 0.06, wakeR + 0.08, (waking / WAKE_TIME) * 1.28);

      // Hide labels whose star is on or behind the orb instead of dimming them across it.
      if (onOrb || s.occ < 0.5 || wk < 0.1) {
        s.alpha.at = 0;
        s.alpha.go = 0;
        s.el.style.opacity = '0';
        continue;
      }

      // Try current side first if within the 1 s anti-flicker window, then right -> left -> below.
      let chosen = -1, cx = 0, cy = 0;
      const canSwitch = s.side < 0 || s.sideAge >= 1.0;
      if (s.side >= 0) {
        const [x0, y0] = rectPos(s.side, s.px, s.py, s.pr, s.w, s.h);
        if (slotFree(x0, y0, s.w, s.h, s.rec, orbCx, orbCy, orbR)) {
          chosen = s.side; cx = x0; cy = y0;
        }
      }
      if (chosen < 0 && canSwitch) {
        for (let side = 0; side < 3; side++) {
          if (side === s.side) continue;
          const [x0, y0] = rectPos(side, s.px, s.py, s.pr, s.w, s.h);
          if (slotFree(x0, y0, s.w, s.h, s.rec, orbCx, orbCy, orbR)) {
            chosen = side; cx = x0; cy = y0;
            break;
          }
        }
      }
      if (chosen < 0) {
        // None free (or locked inside 1 s hysteresis): hide cleanly.
        s.alpha.at = 0;
        s.alpha.go = 0;
        s.el.style.opacity = '0';
        continue;
      }
      if (chosen !== s.side) {
        s.side = chosen;
        s.sideAge = 0;
      }
      s.tx = cx;
      s.ty = cy;
      labelPlaced.push({ x0: cx - 6, x1: cx + s.w + 6, y0: cy - 4, y1: cy + s.h + 4 });

      const zNorm = Math.max(0, Math.min(1, s.z * 0.5 + 0.5));
      const goalA = s.isHover
        ? s.rec.vis.at * wk
        : (0.42 + 0.56 * zNorm) * s.rec.vis.at * wk * (0.76 + 0.24 * s.rec.bright);
      const a = glide(s.alpha, goalA, 12, dt);
      const cls = s.isHover ? 'name on' : 'name';
      if (s.el.className !== cls) s.el.className = cls;
      s.el.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0)`;
      s.el.style.opacity = a < 0.01 ? '0' : Math.min(1, a).toFixed(3);
    }
  }

  // ── Updating the note graph ──

  function setNotes(list) {
    const items = Array.isArray(list) ? list : [];
    const pos = layout(items);
    const nowMs = Date.now();
    const keep = new Set();
    const records = new Array(items.length);

    const deg = new Int32Array(items.length);
    for (let i = 0; i < items.length; i++) {
      const ls = items[i]?.links;
      if (!Array.isArray(ls)) continue;
      for (const j of ls) {
        if (j >= 0 && j < items.length && j !== i) {
          deg[i]++;
          deg[j]++;
        }
      }
    }

    for (let i = 0; i < items.length; i++) {
      const item = items[i] ?? {};
      const name = String(item.name ?? i);
      const folder = typeof item.folder === 'string' ? item.folder : '';
      const tx = pos[i * 3], ty = pos[i * 3 + 1], tz = pos[i * 3 + 2];
      const tint = folderTint(folder);
      const ageDays = item.at ? Math.max(0, (nowMs - item.at) / 86_400_000) : 60;
      const recency = Math.exp(-ageDays / 24);
      const degree = deg[i];
      // Compact film-grade star scale (9.5..19.5 px half-quad; hairline ring sits at ~4.5..8.5 px radius).
      const size = Math.min(19.5, 9.5 + Math.sqrt(degree) * 2.8 + recency * 1.4);
      const bright = 0.68 + recency * 0.48 + Math.min(0.28, degree * 0.025);
      const score = degree * 1.4 + recency * 4.0;
      keep.add(name);

      let rec = byName.get(name);
      if (!rec) {
        rec = {
          name,
          title: titleOf(name),
          folder,
          x: { at: tx, go: 0 },
          y: { at: ty, go: 0 },
          z: { at: tz, go: 0 },
          tx, ty, tz,
          vis: { at: allNotes.length ? 0 : 1, go: 0 },
          hover: { at: 0, go: 0 },
          flare: { at: 0, go: 0 },
          useAge: USE_TIME,
          useKind: -1,
          size,
          bright,
          score,
          degree,
          tint,
          seed: makeRng(hash(`seed:${name}`))(),
          leaving: false,
          neighbours: new Set(),
        };
        byName.set(name, rec);
        allNotes.push(rec);
      } else {
        rec.title = titleOf(name);
        rec.folder = folder;
        rec.tx = tx;
        rec.ty = ty;
        rec.tz = tz;
        rec.size = size;
        rec.bright = bright;
        rec.score = score;
        rec.degree = degree;
        rec.tint = tint;
        rec.leaving = false;
        rec.neighbours.clear();
      }
      records[i] = rec;
    }

    for (const rec of allNotes) {
      if (!keep.has(rec.name)) {
        rec.leaving = true;
        rec.neighbours.clear();
      }
    }
    if (hoveredName && !keep.has(hoveredName)) hoveredName = null;

    links = [];
    const seenEdge = new Set();
    for (let i = 0; i < items.length; i++) {
      const ls = items[i]?.links;
      if (!Array.isArray(ls)) continue;
      const a = records[i];
      for (const j of ls) {
        if (j < 0 || j >= items.length || j === i) continue;
        const key = i < j ? `${i}:${j}` : `${j}:${i}`;
        if (seenEdge.has(key)) continue;
        seenEdge.add(key);
        const b = records[j];
        a.neighbours.add(b.name);
        b.neighbours.add(a.name);
        const rnd = makeRng(hash(`edge:${a.name}|${b.name}`));
        const dist = Math.hypot(a.tx - b.tx, a.ty - b.ty, a.tz - b.tz);
        links.push({
          a, b,
          kind: 1,
          bow: 0.08 + dist * 0.28 + rnd() * 0.08,
          seed: rnd(),
          r: (a.tint[0] + b.tint[0]) * 0.5,
          g: (a.tint[1] + b.tint[1]) * 0.5,
          bCol: (a.tint[2] + b.tint[2]) * 0.5,
        });
      }
    }

    const byFolder = new Map();
    for (const rec of records) {
      if (!rec.folder) continue; // only knit named folders together
      if (!byFolder.has(rec.folder)) byFolder.set(rec.folder, []);
      byFolder.get(rec.folder).push(rec);
    }
    for (const [folder, group] of byFolder) {
      if (group.length < 2) continue;
      const col = folderTint(folder);
      const degF = new Uint8Array(group.length);
      for (let i = 0; i < group.length; i++) {
        const a = group[i];
        const near = [];
        for (let j = 0; j < group.length; j++) {
          if (i === j) continue;
          const b = group[j];
          const dx = a.tx - b.tx, dy = a.ty - b.ty, dz = a.tz - b.tz;
          near.push([dx * dx + dy * dy + dz * dz, j]);
        }
        near.sort((p, q) => p[0] - q[0]);
        for (let k = 0; k < near.length && degF[i] < 2; k++) {
          const j = near[k][1];
          const b = group[j];
          if (a.neighbours.has(b.name) || degF[j] >= 3) continue;
          const pairKey = a.name < b.name ? `f:${a.name}|${b.name}` : `f:${b.name}|${a.name}`;
          if (seenEdge.has(pairKey)) continue;
          seenEdge.add(pairKey);
          degF[i]++;
          degF[j]++;
          const rnd = makeRng(hash(pairKey));
          const dist = Math.sqrt(near[k][0]);
          links.push({
            a, b,
            kind: 0,
            bow: 0.05 + dist * 0.16,
            seed: rnd(),
            r: col[0], g: col[1], bCol: col[2],
          });
        }
      }
    }

    ensureCapacities();
    assignLabels();
  }

  function ensureCapacities() {
    const needNotes = Math.max(64, allNotes.length) * NOTE_FLOATS;
    if (needNotes > noteData.length) noteData = new Float32Array(needNotes * 2);
    const needLinks = Math.max(128, links.length) * LINK_FLOATS;
    if (needLinks > linkData.length) linkData = new Float32Array(needLinks * 2);
  }

  // ── Simulation step ──

  function step(dt) {
    fitNow.x.at = glide(fitNow.x, fitGoal.x, 9, dt);
    fitNow.y.at = glide(fitNow.y, fitGoal.y, 9, dt);
    fitNow.orb.at = glide(fitNow.orb, fitGoal.orb, 9, dt);
    fitNow.rx.at = glide(fitNow.rx, fitGoal.rx, 9, dt);
    fitNow.ry.at = glide(fitNow.ry, fitGoal.ry, 9, dt);

    glide(moodNow.turn, moodGoal.turn, 5, dt);
    glide(moodNow.impulse, moodGoal.impulse, 6, dt);
    glide(moodNow.amb, moodGoal.amb, 6, dt);
    glide(moodNow.stars, moodGoal.stars, 6, dt);
    glide(moodNow.tr, moodGoal.tint[0], 6, dt);
    glide(moodNow.tg, moodGoal.tint[1], 6, dt);
    glide(moodNow.tb, moodGoal.tint[2], 6, dt);
    voiceNow += (voiceGoal - voiceNow) * (1 - Math.exp(-dt * (voiceGoal > voiceNow ? 18 : 8)));

    if (lit && waking < WAKE_TIME) waking = Math.min(WAKE_TIME, waking + dt);

    if (calmOn) {
      spinV.x = 0;
      spinV.y = 0;
    } else {
      yaw += moodNow.turn.at * dt + spinV.x * dt;
      pitch += spinV.y * dt;
      pitch = Math.max(-0.62, Math.min(0.62, pitch));
      const drag = Math.exp(-3.4 * dt);
      spinV.x *= drag;
      spinV.y *= drag;
      time += dt;
      pulse += dt * moodNow.impulse.at;
    }

    const hoverRec = hoveredName ? byName.get(hoveredName) : null;
    glide(hoverThread, hoverRec ? 1 : 0, 10, dt);

    let w = 0, aliveCount = 0, pruned = false;
    for (let i = 0; i < allNotes.length; i++) {
      const r = allNotes[i];
      glide(r.x, r.tx, 6.5, dt);
      glide(r.y, r.ty, 6.5, dt);
      glide(r.z, r.tz, 6.5, dt);
      const v = glide(r.vis, r.leaving ? 0 : 1, 7.5, dt);
      const isHov = r.name === hoveredName || (hoverRec && hoverRec.neighbours.has(r.name));
      const hovGoal = r.name === hoveredName ? 1 : isHov ? 0.45 : 0;
      const hv = glide(r.hover, hovGoal, 11, dt);
      let fl = 0;
      if (r.useAge < USE_TIME) {
        r.useAge = Math.min(USE_TIME, r.useAge + dt);
        const life = 1 - r.useAge / USE_TIME;
        fl = life * life;
      }
      r.flare.at = fl;
      const useCol = r.useKind > 0 ? WRITE_AMBER : READ_GOLD;
      const tr = r.tint[0] + (useCol[0] - r.tint[0]) * fl;
      const tg = r.tint[1] + (useCol[1] - r.tint[1]) * fl;
      const tb = r.tint[2] + (useCol[2] - r.tint[2]) * fl;

      if (r.leaving && v < 0.008) {
        byName.delete(r.name);
        pruned = true;
        continue;
      }
      allNotes[aliveCount++] = r;
      noteData[w++] = r.x.at;
      noteData[w++] = r.y.at;
      noteData[w++] = r.z.at;
      noteData[w++] = v;
      noteData[w++] = r.size;
      noteData[w++] = r.bright;
      noteData[w++] = r.seed;
      noteData[w++] = tr;
      noteData[w++] = tg;
      noteData[w++] = tb;
      noteData[w++] = fl;
      noteData[w++] = hv;
    }
    if (pruned) {
      allNotes.length = aliveCount;
      let lk = 0;
      for (let i = 0; i < links.length; i++) {
        const e = links[i];
        if (byName.has(e.a.name) && byName.has(e.b.name)) links[lk++] = e;
      }
      links.length = lk;
    }
    noteCount = aliveCount;

    let lw = 0, lc = 0;
    for (let i = 0; i < links.length; i++) {
      const e = links[i];
      const vis = Math.min(e.a.vis.at, e.b.vis.at);
      if (vis < 0.005) continue;
      const touched = hoverRec && (e.a === hoverRec || e.b === hoverRec);
      linkData[lw++] = e.a.x.at;
      linkData[lw++] = e.a.y.at;
      linkData[lw++] = e.a.z.at;
      linkData[lw++] = e.b.x.at;
      linkData[lw++] = e.b.y.at;
      linkData[lw++] = e.b.z.at;
      linkData[lw++] = e.kind;
      linkData[lw++] = vis;
      linkData[lw++] = e.bow;
      linkData[lw++] = e.seed;
      linkData[lw++] = e.r;
      linkData[lw++] = e.g;
      linkData[lw++] = e.bCol;
      linkData[lw++] = touched ? hoverThread.at : 0;
      lc++;
    }
    linkCount = lc;

    let bw = 0;
    for (let i = 0; i < MAX_BEAMS; i++) {
      const b = beams[i];
      if (!b.active || !b.rec) continue;
      b.age += dt;
      const life = Math.max(0, 1 - b.age / USE_TIME);
      if (life <= 0) {
        b.active = false;
        continue;
      }
      const ease = life * life * (3 - 2 * life);
      const bc = b.dir > 0 ? WRITE_AMBER : READ_GOLD;
      beamData[bw++] = b.rec.x.at;
      beamData[bw++] = b.rec.y.at;
      beamData[bw++] = b.rec.z.at;
      beamData[bw++] = b.dir;
      beamData[bw++] = ease;
      beamData[bw++] = 1.0;
      beamData[bw++] = b.seed;
      beamData[bw++] = bc[0];
      beamData[bw++] = bc[1];
      beamData[bw++] = bc[2];
    }
    if (hoverRec && hoverThread.at > 0.01) {
      beamData[bw++] = hoverRec.x.at;
      beamData[bw++] = hoverRec.y.at;
      beamData[bw++] = hoverRec.z.at;
      beamData[bw++] = 0;
      beamData[bw++] = hoverThread.at;
      beamData[bw++] = 0.62;
      beamData[bw++] = hoverRec.seed;
      beamData[bw++] = hoverRec.tint[0];
      beamData[bw++] = hoverRec.tint[1];
      beamData[bw++] = hoverRec.tint[2];
    }
    beamDataCount = bw / BEAM_FLOATS;

    updateLabels(dt);
  }

  // ── Draw frame (offscreen additive HDR -> filmic tone-map finish) ──

  function draw() {
    if (!kit || gl.isContextLost()) return;
    ensureTarget();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!lit || waking <= 0 || !kit.target) return;

    gl.bindFramebuffer(gl.FRAMEBUFFER, kit.target.fbo);
    gl.viewport(0, 0, kit.target.w, kit.target.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);

    // 1. Ambient threads
    kit.ambLineProg.use();
    setShared(kit.ambLineProg);
    gl.bindVertexArray(kit.ambLineVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, amb.lineCount);

    // 2. Ambient dots
    kit.ambDotProg.use();
    setShared(kit.ambDotProg);
    gl.bindVertexArray(kit.ambDotVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, AMBIENT_COUNT);

    // 3. Curved links (same-folder + real links)
    if (linkCount > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, kit.linkBuf);
      const bytes = linkCount * LINK_FLOATS * 4;
      if (bytes > kit.linkCap) {
        kit.linkCap = linkData.byteLength;
        gl.bufferData(gl.ARRAY_BUFFER, linkData, gl.DYNAMIC_DRAW);
      } else {
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, linkData.subarray(0, linkCount * LINK_FLOATS));
      }
      kit.linkProg.use();
      setShared(kit.linkProg);
      gl.bindVertexArray(kit.linkVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (LINK_SEGS + 1) * 2, linkCount);
    }

    // 4. Beams between orb and active/hovered notes
    if (beamDataCount > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, kit.beamBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, beamData.subarray(0, beamDataCount * BEAM_FLOATS));
      kit.beamProg.use();
      setShared(kit.beamProg);
      gl.bindVertexArray(kit.beamVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (BEAM_SEGS + 1) * 2, beamDataCount);
    }

    // 5. Note stars
    if (noteCount > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, kit.noteBuf);
      const bytes = noteCount * NOTE_FLOATS * 4;
      if (bytes > kit.noteCap) {
        kit.noteCap = noteData.byteLength;
        gl.bufferData(gl.ARRAY_BUFFER, noteData, gl.DYNAMIC_DRAW);
      } else {
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, noteData.subarray(0, noteCount * NOTE_FLOATS));
      }
      kit.noteProg.use();
      setShared(kit.noteProg);
      gl.bindVertexArray(kit.noteVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, noteCount);
    }

    // 6. Tone-map to screen with strictly valid premultiplied alpha
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, kit.target.tex);
    kit.finishProg.use();
    gl.uniform1i(kit.finishProg.at('uTex'), 0);
    gl.bindVertexArray(kit.finishVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // ── Loop and resize handling ──

  const tick = (now) => {
    raf = requestAnimationFrame(tick);
    const dt = due(now, calmOn ? 10 : waking < WAKE_TIME ? Math.max(maxRate, 120) : Math.min(maxRate, moodGoal.rate));
    if (!dt) return;
    step(dt);
    draw();
  };

  function resize() {
    const rect = canvas.getBoundingClientRect();
    viewW = Math.max(1, rect.width || window.innerWidth || 1);
    viewH = Math.max(1, rect.height || window.innerHeight || 1);
    dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(viewW * dpr));
    const h = Math.max(1, Math.round(viewH * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    draw();
  }

  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(([entry]) => {
      const box = entry.devicePixelContentBoxSize?.[0];
      viewW = Math.max(1, entry.contentRect.width || viewW);
      viewH = Math.max(1, entry.contentRect.height || viewH);
      dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(box ? box.inlineSize : viewW * dpr));
      const h = Math.max(1, Math.round(box ? box.blockSize : viewH * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      draw();
    }).observe(canvas);
  }
  resize();

  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => { setup(); draw(); });
  setup();

  return {
    notes: (list) => setNotes(list),
    fit: ({ x, y, orb, rx, ry }) => {
      fitGoal.x = x; fitGoal.y = y; fitGoal.orb = orb; fitGoal.rx = rx; fitGoal.ry = ry;
      if (!fitted) {
        fitted = true;
        for (const k of ['x', 'y', 'orb', 'rx', 'ry']) {
          fitNow[k].at = fitGoal[k];
          fitNow[k].go = 0;
        }
      }
    },
    use: (name, kind = 'read') => {
      const rec = byName.get(name);
      if (!rec) return;
      rec.useAge = 0;
      rec.useKind = kind === 'write' ? 1 : -1;
      rec.flare.at = 1.0;
      rec.flare.go = 0;
      const slot = beams[beamCursor];
      beamCursor = (beamCursor + 1) % MAX_BEAMS;
      slot.active = true;
      slot.rec = rec;
      slot.dir = rec.useKind;
      slot.age = 0;
      slot.seed = rec.seed;
    },
    hover: (x, y) => {
      if (!lit || x == null || y == null || !Number.isFinite(x) || !Number.isFinite(y)) {
        hoveredName = null;
        return null;
      }
      let best = null, bestDist = HOVER_PX;
      const orbR = fitNow.orb.at;
      for (let i = 0; i < allNotes.length; i++) {
        const rec = allNotes[i];
        if (rec.leaving || rec.vis.at < 0.2) continue;
        const p = projectNote(rec);
        const od = Math.hypot(p.sx - fitNow.x.at, p.sy - fitNow.y.at);
        if (p.z < 0 && od < orbR * 0.96) continue;
        const d = Math.hypot(p.sx - x, p.sy - y);
        if (d < bestDist) {
          bestDist = d;
          best = rec;
        }
      }
      hoveredName = best ? best.name : null;
      return hoveredName;
    },
    spin: (dx, dy) => {
      if (calmOn) return;
      spinV.x += dx * 0.0085;
      spinV.y += dy * 0.0065;
    },
    mood: (name) => { moodGoal = MOODS[name] ?? MOODS.idle; },
    level: (v) => { voiceGoal = Math.max(0, Math.min(1, Number(v) || 0)); },
    calm: (on) => { calmOn = Boolean(on); },
    wake: () => {
      lit = true;
      waking = 0;
      return WAKE_TIME;
    },
    start: () => {
      if (!lit) {
        lit = true;
        waking = WAKE_TIME;
      }
      if (!raf) {
        due.from(performance.now());
        raf = requestAnimationFrame(tick);
      }
    },
    stop: () => {
      cancelAnimationFrame(raf);
      raf = 0;
    },
    rate: (perSecond) => {
      maxRate = Math.max(1, Math.min(240, Number(perSecond) || 120));
    },
  };
}
