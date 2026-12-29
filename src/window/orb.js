// The golden hologram: a few thousand glowing strokes on shells that turn against each other, drawn with WebGL.
// strokes() is the shape, MOODS is how it behaves, orb() draws it.

import { nerves, NERVES } from './nerves.js';
import { living, LIFE } from './life.js';
import { ARRIVE, FLARE, WAKE } from './wake.js';
import { EVEN, glide, pace, ROUND } from './pace.js';

const TAU = Math.PI * 2, deg = (d) => d * Math.PI / 180;

// ── The shape ──
// Everything sits in a ball of radius 1, y up, z towards you. A stroke is ten numbers:
// from x y z, to x y z, half its width, brightness, shell, a random number of its own, and how far along its
// curve it is (0 to 1), so a curve can be drawn from one end to the other.

export const SHELLS = ['core', 'swirl', 'sweep', 'sphere', 'ring', 'edge', 'gauge', 'spikes', 'dust', 'nerves'];
export const PER_STROKE = 11;

export function strokes(seed = 7) {
  const out = [];
  let shell = 0;
  const rnd = () => { // mulberry32: the same orb every time
    let t = seed += 0x6d2b79f5;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  const span = (a, b) => a + (b - a) * rnd();
  const bell = () => (rnd() + rnd() + rnd() + rnd() - 2) / 2;
  const on = (name) => { shell = SHELLS.indexOf(name); };
  const round = ([x, y]) => (Math.atan2(y, x) / TAU + 1) % 1;
  const line = (a, b, width, light, along = round(a)) => out.push(...a, ...b, width, light, shell, rnd(), along);
  const polar = (r, a, z = 0) => [Math.cos(a) * r, Math.sin(a) * r, z];
  const wobble = (a, k) => Math.sin(a * 7 + k) * .5 + Math.sin(a * 17 + k * 3) * .3 + Math.sin(a * 41 + k * 5) * .2;

  // A bundle of fine strands that runs along a curve, like a brush stroke of light.
  const brush = (curve, strands, steps, spread, width, light) => {
    for (let s = 0; s < strands; s++) {
      const off = bell() * spread, z = bell() * spread, from = rnd() * .22, to = 1 - rnd() * .22, shine = light * span(.35, 1);
      let last = curve(from, off, z);
      for (let i = 1; i <= steps; i++) {
        const u = from + (to - from) * i / steps, next = curve(u, off, z);
        if (rnd() > .06) line(last, next, width * span(.6, 1.2), shine * Math.sin(Math.PI * Math.min(1, .12 + u * .88)) ** .6, u);
        last = next;
      }
    }
  };
  // Part of a circle around x y, leaning over by tilt.
  const arc = (r, from, to, x = 0, y = 0, tilt = 0, squash = 1) => (u, off, z) => {
    const a = deg(from + (to - from) * u), px = Math.cos(a) * (r + off) * squash, py = Math.sin(a) * (r + off);
    return [x + px * Math.cos(tilt), y + py, z + px * Math.sin(tilt)];
  };

  on('core');
  for (let k = 0; k < 7; k++) brush((u, off) => polar(.078 + k * .0055 + off + wobble(u * TAU, k) * .004, u * TAU * 1.25 + k, off), 1, 44, .003, .003, 3.6);
  for (let i = 0; i < 50; i++) { const a = rnd() * TAU; line(polar(span(.11, .13), a), polar(span(.13, .17), a + .1), .003, .8); }

  on('swirl');
  brush((u, off, z) => polar(.115 + u * .05 + off, deg(165 + u * 165), z), 20, 18, .04, .0032, .85); // the hot crescent
  brush((u, off, z) => polar(.13 + u * .25 + off, deg(112 + u * 72), z), 26, 18, .07, .0028, .5);
  brush(arc(.2, -25, 120, .03, 0, .3), 20, 20, .05, .0024, .42);
  for (let i = 0; i < 90; i++) { // sparks thrown sideways from the middle
    const y = bell() * .09, x = span(.1, .55) * (rnd() < .3 ? -1 : 1);
    line([x, y, bell() * .1], [x + span(.03, .16), y + bell() * .008, bell() * .1], span(.0016, .0032), span(.3, 1));
  }

  on('sweep');
  brush(arc(.43, 118, 292, .02, -.03, .35, .95), 34, 40, .05, .0022, .5);
  brush(arc(.42, 12, 150, .06, .02, -.4), 36, 32, .085, .002, .4);
  brush(arc(.52, 150, 262, .08, 0, -.7, .8), 22, 32, .045, .002, .42);
  brush(arc(.36, 200, 330, .05, .02, .9), 12, 24, .04, .002, .26);

  on('sphere'); // circuit lines: they follow the lines of latitude, so they stay level while it turns
  for (let i = 0; i < 2300; i++) {
    const r = span(.3, .67), row = Math.round((rnd() < .5 ? bell() : span(-1, 1)) * 40) / 40 * .95, y = r * row, ring = Math.sqrt(r * r - y * y);
    let a = rnd() * TAU;
    const at = (h) => [Math.cos(a) * ring, h, Math.sin(a) * ring], light = span(.09, .55) * (rnd() < .1 ? 2 : 1);
    let here = at(y);
    for (let n = 1 + Math.floor(rnd() * 3), h = y; n--;) {
      a += span(.03, .16);
      let next = at(h);
      line(here, next, .0019, light);
      here = next;
      if (n) { h += (rnd() < .5 ? -1 : 1) * .018; next = at(h); line(here, next, .0019, light); here = next; }
    }
  }

  on('ring'); // the crumbling main ring
  for (let i = 0; i < 3800; i++) {
    const a = rnd() * TAU, r = .72 + bell() * .115 + wobble(a, 1) * .02, z = bell() * .14, across = rnd() < .22;
    line(polar(r, a, z), across ? polar(r + span(-.035, .035), a, z) : polar(r + bell() * .008, a + span(.006, .045), z), span(.0013, .0026), span(.2, .95));
  }
  for (let i = 0; i < 420; i++) { // its bright crumbs
    const a = rnd() * TAU, r = .72 + bell() * .1, z = bell() * .1;
    line(polar(r, a, z), polar(r + bell() * .012, a + span(.006, .026), z), span(.0026, .005), span(1, 2.4));
  }
  for (let i = 0; i < 700; i++) { // flakes that came off it, inside, mostly at the top
    const a = deg(90 + bell() * 190), r = span(.46, .68), z = bell() * .3;
    line(polar(r, a, z), polar(r + bell() * .03, a + span(.01, .06), z), span(.0014, .0028), span(.15, 1.1));
  }

  on('edge'); // rippling contour lines either side of it
  for (const [r, k, light] of [[.63, 1, 1], [.645, 1.25, .6], [.615, 2.4, .35], [.775, 4, .6], [.79, 4.2, .4], [.81, 6, .4]]) {
    const n = 300;
    for (let i = 0; i < n; i++) {
      const p = (j) => polar(r + wobble(j / n * TAU, k) * .02, j / n * TAU, wobble(j / n * TAU, k + 2) * .06);
      if (Math.sin(i * .07 + k * 9) > -.55 && rnd() > .15) line(p(i), p(i + 1), .003, light * span(.5, 1.3));
    }
  }

  on('gauge'); // the thin outer arc, with its ticks at the lower left
  for (const [r, from, to, width, light, gap] of [[.97, 152, 248, .0034, .95, .04], [.955, 160, 236, .002, .4, .3], [.875, 118, 236, .0025, .6, .35], [.93, 108, 140, .003, .8, .1], [.9, 28, 62, .0026, .6, .3], [.95, -32, 14, .002, .35, .6]]) {
    for (let d = from; d < to; d += .8) if (rnd() > gap) line(polar(r, deg(d)), polar(r, deg(d + .85)), width, light * span(.6, 1.3));
  }
  for (let d = 186; d < 244; d += span(2.4, 4.4)) {
    const a = deg(d), from = span(.76, .84), to = span(.9, .97);
    for (const side of rnd() < .5 ? [-.007, .007] : [0]) line(polar(from, a + side), polar(to, a + side), .0026, span(.5, 1));
    line(polar(from, a - .012), polar(from, a + .012), .0055, 1.6);
    if (rnd() < .6) line(polar(to, a - .014), polar(to, a + .014), .0045, 1.3);
  }
  for (let i = 0; i < 90; i++) {
    const a = deg(span(140, 188)), r = span(.82, 1), b = a + span(.01, .05);
    line(polar(r, a), polar(r, b), .003, span(.3, 1.2));
    if (rnd() < .4) line(polar(r, b), polar(r - span(.02, .06), b), .0024, .5);
  }

  on('spikes'); // brackets that stick out at the top, the bottom and the right
  for (const [middle, wide, from, to, n] of [[96, 9, .74, 1, 13], [255, 6, .76, 1.02, 10], [130, 5, .7, .95, 8], [62, 4, .74, .9, 5]]) {
    for (let i = 0; i < n; i++) {
      const a = deg(middle + (i / (n - 1) - .5) * 2 * wide), top = span(from + (to - from) * .55, to), steps = 7;
      for (let s = 0; s < steps; s++) if (rnd() > .18) line(polar(from + (top - from) * s / steps, a), polar(from + (top - from) * (s + .9) / steps, a), .003, span(.4, 1.1));
      line(polar(top, a - .012), polar(top, a + .012), .0055, span(1, 2));
      if (rnd() < .5) line(polar(top - .05, a), polar(top - .05, a + .05), .0028, .8);
    }
  }
  brush(arc(.93, 78, 142, .02, -.02, .25), 9, 24, .05, .0028, .6);
  for (let i = 0; i < 110; i++) {
    const a = deg(bell() * 26), r = span(.8, .98), [x, y] = polar(r, a), w = span(.01, .045), z = bell() * .2;
    line([x, y, z], [x + w, y, z], .0028, span(.3, 1.1));
    if (rnd() < .5) line([x + w, y, z], [x + w, y + span(-.03, .03), z], .0024, .6);
  }

  on('dust');
  for (let i = 0; i < 260; i++) {
    const a = rnd() * TAU, y = span(-1, 1), r = span(.35, 1), w = Math.sqrt(1 - y * y) * r, s = span(.004, .014);
    line([Math.cos(a) * w, y * r, Math.sin(a) * w], [Math.cos(a) * w + s, y * r, Math.sin(a) * w], span(.0015, .003), span(.3, 1.3));
  }

  on('nerves');
  nerves({ line, rnd, span, bell });
  return new Float32Array(out);
}

// ── How it behaves ──
// speed of turning, light, size, how far the shells drift apart, colour, pictures a second (at most: see pace.js)

const GOLD = [1, .43, .085];
export const MOODS = {
  idle: { speed: 1, light: 1, size: 1, apart: 0, tint: GOLD, rate: 60 },
  listening: { speed: 1.3, light: 1.15, size: .97, apart: .02, tint: [1, .53, .16], rate: 120 },
  thinking: { speed: 5, light: 1.2, size: .92, apart: -.05, tint: GOLD, rate: 120 },
  talking: { speed: 1.8, light: 1.15, size: 1, apart: .01, tint: GOLD, rate: 120 },
  happy: { speed: 2.6, light: 1.45, size: .99, apart: .035, tint: [1, .52, .14], rate: 120 },
  alarm: { speed: 4, light: 1.6, size: 1, apart: .04, tint: [1, .17, .05], rate: 120 },
  sleepy: { speed: .3, light: .4, size: .9, apart: -.03, tint: [1, .4, .08], rate: 30 },
};

// Which way each shell faces at a time: about x, about y, about z.
const facing = {
  core: (t) => [.25 * Math.sin(t * .5), .3 * Math.cos(t * .4), t * .9],
  swirl: (t) => [.12 * Math.sin(t * .3), .15 * Math.sin(t * .23), .18 * Math.sin(t * .31)],
  sweep: (t) => [.2 * Math.sin(t * .21), .5 * Math.sin(t * .17), .35 * Math.sin(t * .13)],
  sphere: (t) => [.14, t * .16, 0],
  ring: (t) => [.1 * Math.sin(t * .2), .12 * Math.cos(t * .17), t * .05],
  edge: (t) => [.1 * Math.cos(t * .19), .1 * Math.sin(t * .2), -t * .08],
  gauge: (t) => [.06, .1 * Math.sin(t * .2), .3 * Math.sin(t * .12)],
  spikes: (t) => [0, .1 * Math.sin(t * .2 + 1), .1 * Math.sin(t * .16 + 2)],
  dust: (t) => [.2, -t * .1, 0],
  nerves: (t) => [.1 * Math.sin(t * .15), t * .1, .08 * Math.sin(t * .12)],
};

function turned([x, y, z], [tx, ty]) {
  const mul = (a, b) => a.map((r) => [0, 1, 2].map((c) => r[0] * b[0][c] + r[1] * b[1][c] + r[2] * b[2][c]));
  const X = (a) => [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]];
  const Y = (a) => [[Math.cos(a), 0, Math.sin(a)], [0, 1, 0], [-Math.sin(a), 0, Math.cos(a)]];
  const Z = (a) => [[Math.cos(a), -Math.sin(a), 0], [Math.sin(a), Math.cos(a), 0], [0, 0, 1]];
  const m = mul(mul(X(x + tx), Y(y + ty)), Z(z));
  return [0, 1, 2].flatMap((c) => m.map((r) => r[c])); // WebGL wants columns
}

// ── Drawing ──

const STROKE = [`#version 300 es
layout(location=0) in vec2 corner;
layout(location=1) in vec3 a;
layout(location=2) in vec3 b;
layout(location=3) in vec4 look;
layout(location=4) in float along;
uniform mat3 turn[${SHELLS.length}];
uniform float shown[${SHELLS.length}];
uniform float half_, size, apart, time, spark, level, waking;
uniform vec4 surge;
out vec2 at; flat out vec2 body; flat out float light;
${EVEN}
${ARRIVE}
${NERVES}
${LIFE}
vec3 place(vec3 p, mat3 m, float shell) {
  p = arrive(p, shell, look.w, along, waking);
  float r = length(p);
  p *= 1. + apart * (shell - 3.) * .35 + level * .07 * swing(time, -9., r * 16.) * r;
  p = m * p;
  return vec3(p.xy * size * 3.4 / (3.4 - p.z), p.z);
}
void main() {
  int shell = int(look.z);
  vec3 p = place(a, turn[shell], look.z), q = place(b, turn[shell], look.z);
  vec2 A = p.xy * half_, B = q.xy * half_, way = B - A;
  float len = length(way), w = max(look.x * half_, .55);
  way = len > .01 ? way / len : vec2(1, 0);
  float pad = w * 2.2 + .5;
  vec2 pos = mix(A - way * pad, B + way * pad, corner.x) + vec2(-way.y, way.x) * corner.y * pad;
  at = vec2(mix(-pad, len + pad, corner.x), corner.y * pad);
  body = vec2(len, w);
  float r = length((a + b) * .5), own = look.w * 6.2832;
  float flicker = .72 + .28 * swing(spark, 1.5 + look.w * 5., own * 9.);
  flicker *= smoothstep(.015, .05, abs(fract(look.w * 57. + spark * even(.11 * (.5 + look.w))) - .06));  // now and then one fades out and back
  float beyond = (r + .45 - fract(time * .126) * 1.95) * 7., wave = exp(-beyond * beyond);  // a pulse that runs outwards
  light = look.y * flicker * (1. + wave * .7 + level * 1.1) * mix(.4, 1.1, (p.z + q.z) * .25 + .5) * shown[shell] * arriving(look.z, look.w, along, waking) * alive((a + b) * .5, look.w, along, time, surge)
    * (shell == ${SHELLS.indexOf('nerves')} ? impulse(look.w, along, time, level) : 1.) * min(1., look.x * half_ / .55 + .25);
  gl_Position = vec4(pos / half_ * ${(1 / 1.16).toFixed(4)}, 0, 1);
}`, `#version 300 es
precision highp float;
in vec2 at; flat in vec2 body; flat in float light;
out vec4 color;
void main() {
  float past = max(max(-at.x, at.x - body.x), 0.);
  color = vec4(light * exp(-(at.y * at.y + past * past) / (body.y * body.y)));
}`];

const FULL = `#version 300 es
layout(location=0) in vec2 corner;
out vec2 uv;
void main() { uv = vec2(corner.x, corner.y * .5 + .5); gl_Position = vec4(uv * 2. - 1., 0, 1); }`;

const BLUR = [FULL, `#version 300 es
precision highp float;
in vec2 uv; uniform sampler2D from; uniform vec2 by; out vec4 color;
void main() {
  color = texture(from, uv) * .227;
  color += (texture(from, uv + by * 1.385) + texture(from, uv - by * 1.385)) * .316;
  color += (texture(from, uv + by * 3.231) + texture(from, uv - by * 3.231)) * .0703;
}`];

// Light adds up and burns towards white, on a disc of dark glass so it also reads on a pale desktop.
const FINISH = [FULL, `#version 300 es
precision highp float;
in vec2 uv; uniform sampler2D sharp, near, far; uniform vec3 tint; uniform float light, glass, level, size, middle, waking, spread; out vec4 color;
${FLARE}
void main() {
  float r = length(uv - .5) * 2.;
  float fade = smoothstep(1., .82, r);
  float heat = texture(near, uv).r * .42 + texture(far, uv).r * .6;
  heat += middle * (exp(-r * r * 200.) * (.9 + level) + exp(-r * r * 26.) * (.16 + level * .12)) * core(waking);
  heat += flare((uv - .5) * 2., waking);
  vec3 glow = vec3(0.); // the strokes are drawn larger than they are shown: every one of those pixels counts, or thin lines crawl
  for (int i = 0; i < 4; i++) glow += 1. - exp(-(heat + texture(sharp, uv + spread * (vec2(i & 1, i >> 1) * 2. - 1.)).r * 2.3) * fade * light * tint * 1.35);
  glow *= .25;
  float wide = smoothstep(.2, .7, waking) * smoothstep(${WAKE.toFixed(2)}, ${(WAKE - .7).toFixed(2)}, waking); // under the readout, while that is there
  float dark = glass * smoothstep(0., .8, waking) * smoothstep(1., mix(.68, .93, wide), r / min(size, 1.));
  float bright = max(glow.r, max(glow.g, glow.b));
  color = vec4(glow + vec3(.016, .022, .04) * dark * (1. - bright), 1. - (1. - dark) * (1. - bright));
}`];

// Draws on a canvas. Null when this computer has no WebGL to speak of, so the caller can show something else.
// only: the shells to draw. glass: how dark the disc behind it is.
export function orb(canvas, { only = SHELLS, glass = .82 } = {}) {
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, failIfMajorPerformanceCaveat: true });
  if (!gl) return null;

  const shape = strokes(), count = shape.length / PER_STROKE;
  let kit;
  const detail = () => (canvas.width > 300 || (globalThis.devicePixelRatio ?? 1) >= 1.5 ? 960 : Math.round(480 * Math.max(1, globalThis.devicePixelRatio ?? 1))); // how large the strokes are drawn

  function program([vertex, fragment]) {
    const p = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, code);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    const names = new Map();
    return { use: () => gl.useProgram(p), at: (n) => { if (!names.has(n)) names.set(n, gl.getUniformLocation(p, n)); return names.get(n); } };
  }
  function layer(size, deep) {
    const image = gl.createTexture(), frame = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, image);
    if (deep) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, size, size, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, image, 0);
    return { image, frame, size };
  }
  function layers() {
    const deep = Boolean(gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float'));
    const size = detail(), small = Math.round(size / 3), tiny = Math.round(size / 8);
    return { sharp: layer(size, deep), near: [layer(small, deep), layer(small, deep)], far: [layer(tiny, deep), layer(tiny, deep)] };
  }
  function resize() { // only the layers: making the programs again takes most of a second
    for (const l of [kit.sharp, ...kit.near, ...kit.far]) { gl.deleteTexture(l.image); gl.deleteFramebuffer(l.frame); }
    Object.assign(kit, layers());
  }
  function setup() {
    kit = {
      stroke: program(STROKE), blur: program(BLUR), finish: program(FINISH), ...layers(),
      quad: gl.createVertexArray(), lines: gl.createVertexArray(),
    };
    const corners = gl.createBuffer(), data = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), gl.STATIC_DRAW);
    for (const v of [kit.quad, kit.lines]) {
      gl.bindVertexArray(v);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, data);
    gl.bufferData(gl.ARRAY_BUFFER, shape, gl.STATIC_DRAW);
    for (const [i, n, from] of [[1, 3, 0], [2, 3, 3], [3, 4, 6], [4, 1, 10]]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, PER_STROKE * 4, from * 4);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.disable(gl.DEPTH_TEST);
  }
  const into = (target) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.frame ?? null);
    const s = target?.size ?? canvas.width;
    gl.viewport(0, 0, s, s);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  };
  const image = (slot, { image: i }) => { gl.activeTexture(gl.TEXTURE0 + slot); gl.bindTexture(gl.TEXTURE_2D, i); };
  function soften(from, [one, two]) {
    kit.blur.use();
    for (const [source, target, x, y] of [[from, one, 1, 0], [one, two, 0, 1], [two, one, 2, 0], [one, two, 0, 2]]) {
      into(target);
      image(0, source);
      gl.uniform1i(kit.blur.at('from'), 0);
      gl.uniform2f(kit.blur.at('by'), x / target.size, y / target.size);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  let calm = false; // hardly any movement, for people who asked their computer for that

  // What it is doing now, always gliding towards what it should be doing.
  const now = { ...MOODS.idle, light: 0, size: .6, tint: [...GOLD], level: 0, tilt: [0, 0], alarm: 0 }, going = {};
  // time: how far everything has turned. spark: the flicker, which would only be noise at the speed of thinking.
  let goal = MOODS.idle, heard = 0, tilt = [0, 0], time = 20, spark = 20, waking = WAKE, feeling = 'idle';
  const live = living(), still = { size: 1, light: 1, glance: [0, 0], surge: [0, 0, 1, 99] };
  let alive = still;

  function step(seconds) {
    const ease = (rate) => 1 - Math.exp(-seconds * rate);
    const slide = (name, at, to, stiff) => glide(Object.assign(going[name] ??= { go: 0 }, { at }), to, stiff, seconds);
    for (const k of ['speed', 'light', 'size', 'apart']) now[k] = slide(k, now[k], goal[k], 7);
    now.alarm = slide('alarm', now.alarm, Number(goal === MOODS.alarm), 9);
    now.tint = now.tint.map((v, i) => slide(`tint${i}`, v, goal.tint[i], 8));
    now.tilt = now.tilt.map((v, i) => slide(`tilt${i}`, v, tilt[i], 9));
    now.level += (heard - now.level) * ease(heard > now.level ? 22 : 9);
    time += seconds * now.speed;
    spark += seconds * (now.speed > 1 ? 1 + (now.speed - 1) * .25 : now.speed);
    waking = Math.min(WAKE, waking + seconds);
    alive = calm ? still : live(seconds, { mood: feeling, level: now.level });
  }
  function draw() {
    if (gl.isContextLost()) return;
    const beat = 1 + now.alarm * (.35 * Math.sin(performance.now() / 110) - .25);
    gl.disable(gl.BLEND);
    into(kit.sharp);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    kit.stroke.use();
    const u = kit.stroke.at;
    gl.uniformMatrix3fv(u('turn'), false, SHELLS.flatMap((s) => turned(facing[s](time), now.tilt.map((v, i) => v + alive.glance[i]))));
    gl.uniform1fv(u('shown'), SHELLS.map((s) => Number(only.includes(s))));
    for (const [k, v] of [['half_', kit.sharp.size / 2], ['size', now.size * alive.size], ['apart', now.apart], ['time', time % ROUND], ['spark', spark % ROUND], ['level', now.level], ['waking', waking]]) gl.uniform1f(u(k), v);
    gl.uniform4fv(u('surge'), alive.surge);
    gl.bindVertexArray(kit.lines);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);

    gl.disable(gl.BLEND);
    gl.bindVertexArray(kit.quad);
    soften(kit.sharp, kit.near);
    soften(kit.near[1], kit.far);
    into(null);
    kit.finish.use();
    const f = kit.finish.at;
    [['sharp', kit.sharp], ['near', kit.near[1]], ['far', kit.far[1]]].forEach(([name, l], i) => { image(i, l); gl.uniform1i(f(name), i); });
    gl.uniform3fv(f('tint'), now.tint);
    for (const [k, v] of [['waking', waking], ['light', now.light * beat * alive.light], ['glass', glass], ['level', now.level], ['size', now.size], ['middle', Number(only.includes('core'))], ['spread', .3 * Math.max(0, 1 / canvas.width - 1 / kit.sharp.size)]]) gl.uniform1f(f(k), v);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // ── Keeping it going, no more often than the mood needs ──

  let frame = 0;
  const due = pace();
  const tick = (t) => {
    frame = requestAnimationFrame(tick);
    const seconds = due(t, calm ? 10 : waking < WAKE ? 120 : goal.rate);
    if (!seconds) return;
    const held = [time, spark];
    step(seconds);
    if (calm) [time, spark] = held;
    draw();
  };
  // The canvas has exactly the pixels it is shown with, so the browser never has to stretch or shrink the picture.
  new ResizeObserver(([e]) => {
    const box = Math.round(e.devicePixelContentBoxSize?.[0].inlineSize ?? e.contentRect.width * devicePixelRatio);
    if (!box || box === canvas.width) return;
    canvas.width = canvas.height = box;
    if (gl.isContextLost()) return;
    if (kit.sharp.size !== detail()) resize();
    draw();
  }).observe(canvas);
  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', setup);
  setup();

  return {
    mood: (name) => { goal = MOODS[name] ?? MOODS.idle; feeling = MOODS[name] ? name : 'idle'; },
    calm: (on) => { calm = on; },
    wake: () => { waking = 0; Object.assign(now, MOODS.idle, { level: 0, alarm: 0 }); for (const g of Object.values(going)) g.go = 0; return WAKE; }, // seconds until it is all there
    waking: () => waking,                                                  // how far it is with that
    level: (v) => { heard = Math.max(0, Math.min(1, v)); },              // how loud: you, or it
    look: (x, y) => { tilt = [-y * .22, x * .3]; },                       // towards the mouse, -1 to 1
    start: () => { if (!frame) { due.from(performance.now()); frame = requestAnimationFrame(tick); } },
    stop: () => { cancelAnimationFrame(frame); frame = 0; },
    // One still picture, for making images of it.
    still: (at, name = 'idle') => { goal = MOODS[name]; Object.assign(now, goal, { level: heard, tilt: [0, 0] }); time = spark = at; draw(); },
    // The picture so many seconds later, for looking at how it moves.
    after: (seconds) => { for (let left = seconds; left > 1e-6; left -= 1 / 60) step(Math.min(left, 1 / 60)); draw(); },
  };
}
