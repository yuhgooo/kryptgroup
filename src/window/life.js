// What makes the orb seem alive when nothing happens: breath, heartbeat, glances and surges.

const TAU = Math.PI * 2;
const SURGE_LIFE = 1.15; // seconds until a surge has fully faded in the shader

// Mood settings: breath, heartbeat, glances and surges.
const MOODS = {
  idle: {
    breathPeriod: 4.2, breathJitter: 0.16, breathSize: 0.021, breathLight: 0.06,
    heartPeriod: 1.15, heartAmp: 0.075,
    glancePeriod: 3.25, glanceJitter: 0.269, glanceX: 0.16, glanceY: 0.24, glanceBiasX: 0, glanceMove: 0.25, glanceFront: 0.38, glanceDrift: 0.011,
    surgePeriod: 6.5, surgeJitter: 0.192,
  },
  listening: {
    breathPeriod: 4.5, breathJitter: 0.12, breathSize: 0.014, breathLight: 0.045,
    heartPeriod: 1.05, heartAmp: 0.06,
    glancePeriod: 3.5, glanceJitter: 0.22, glanceX: 0.022, glanceY: 0.028, glanceBiasX: -0.01, glanceMove: 0.28, glanceFront: 0.72, glanceDrift: 0.004,
    surgePeriod: 7.0, surgeJitter: 0.143,
  },
  thinking: {
    breathPeriod: 3.6, breathJitter: 0.18, breathSize: 0.018, breathLight: 0.055,
    heartPeriod: 0.80, heartAmp: 0.085,
    glancePeriod: 2.75, glanceJitter: 0.22, glanceX: 0.18, glanceY: 0.27, glanceBiasX: -0.09, glanceMove: 0.24, glanceFront: 0.22, glanceDrift: 0.014,
    surgePeriod: 1.85, surgeJitter: 0.175,
  },
  talking: {
    breathPeriod: 3.1, breathJitter: 0.19, breathSize: 0.019, breathLight: 0.05,
    heartPeriod: 0.90, heartAmp: 0.075,
    glancePeriod: 3.25, glanceJitter: 0.25, glanceX: 0.09, glanceY: 0.13, glanceBiasX: -0.01, glanceMove: 0.24, glanceFront: 0.50, glanceDrift: 0.008,
    surgePeriod: 4.3, surgeJitter: 0.174,
  },
  happy: {
    breathPeriod: 3.3, breathJitter: 0.16, breathSize: 0.025, breathLight: 0.075,
    heartPeriod: 0.78, heartAmp: 0.105,
    glancePeriod: 3.0, glanceJitter: 0.24, glanceX: 0.15, glanceY: 0.23, glanceBiasX: -0.03, glanceMove: 0.22, glanceFront: 0.35, glanceDrift: 0.012,
    surgePeriod: 3.6, surgeJitter: 0.167,
  },
  alarm: {
    breathPeriod: 2.1, breathJitter: 0.15, breathSize: 0.027, breathLight: 0.085,
    heartPeriod: 0.62, heartAmp: 0.115,
    glancePeriod: 2.6, glanceJitter: 0.21, glanceX: 0.17, glanceY: 0.26, glanceBiasX: 0, glanceMove: 0.19, glanceFront: 0.30, glanceDrift: 0.014,
    surgePeriod: 1.95, surgeJitter: 0.167,
  },
  sleepy: {
    breathPeriod: 6.4, breathJitter: 0.15, breathSize: 0.030, breathLight: 0.075,
    heartPeriod: 1.55, heartAmp: 0.05,
    glancePeriod: 4.1, glanceJitter: 0.10, glanceX: 0.022, glanceY: 0.032, glanceBiasX: 0.055, glanceMove: 0.42, glanceFront: 0.65, glanceDrift: 0.004,
    surgePeriod: 9.5, surgeJitter: 0.13,
  },
};

// Deterministic 0..1 hash of an integer slot and a seed.
function hash(n, seed = 0) {
  let x = (Math.imul(n | 0, 0x27d4eb2d) ^ Math.imul(seed | 0, 0x165667b1)) | 0;
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

// Continuous irregular time slots: jitter < 0.5 keeps boundaries strictly ordered.
function slotInfo(seconds, period, jitter, seed) {
  const u = seconds / period;
  let k = Math.floor(u);
  const knot = (i) => i + (hash(i, seed) - 0.5) * 2 * jitter;
  if (u < knot(k)) k -= 1;
  else if (u >= knot(k + 1)) k += 1;
  const t0 = knot(k), t1 = knot(k + 1);
  return { k, p: (u - t0) / (t1 - t0), age: (u - t0) * period, span: (t1 - t0) * period };
}

function smoother(t) {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * c * (10 + c * (-15 + 6 * c));
}

// Smooth pulse that is strictly 0 with 0 slope outside [from, to].
function lobe(p, from, to) {
  if (p <= from || p >= to) return 0;
  return 0.5 - 0.5 * Math.cos(TAU * (p - from) / (to - from));
}

// Asymmetric breath: faster in, slower out, with a brief soft rest at the bottom.
function breathWave(seconds, cfg) {
  const { k, p } = slotInfo(seconds, cfg.breathPeriod, cfg.breathJitter, 11);
  const peak = 0.28 + hash(k, 13) * 0.08;
  const pause = 0.07;
  const depth = 0.85 + hash(k, 17) * 0.30;
  let b = 0;
  if (p > pause) {
    const q = (p - pause) / (1 - pause);
    if (q < peak) b = 0.5 - 0.5 * Math.cos(Math.PI * q / peak);
    else b = 0.5 + 0.5 * Math.cos(Math.PI * (q - peak) / (1 - peak));
  }
  return (b * depth - 0.42) * 2; // roughly -0.84 to +1.48, centered near 0
}

// Soft double heartbeat (lub-dub), strictly zero at slot borders.
function heartWave(seconds, cfg) {
  const { k, p } = slotInfo(seconds, cfg.heartPeriod, 0.06, 23);
  const beatStrength = 0.88 + hash(k, 29) * 0.24;
  const lub = lobe(p, 0.03, 0.26);
  const dub = 0.55 * lobe(p, 0.27, 0.52);
  return (lub + dub) * beatStrength - 0.24;
}

function glanceTarget(k, cfg) {
  const pick = hash(k, 41);
  if (pick < cfg.glanceFront) {
    return [
      cfg.glanceBiasX + (hash(k, 43) - 0.5) * 0.025,
      (hash(k, 47) - 0.5) * 0.03,
    ];
  }
  const big = pick > 0.80;
  const reach = big ? 0.65 + hash(k, 53) * 0.35 : 0.18 + hash(k, 59) * 0.34;
  const angle = hash(k, 61) * TAU;
  const tx = Math.max(-0.32, Math.min(0.32, cfg.glanceBiasX + Math.sin(angle) * cfg.glanceX * reach));
  const ty = Math.max(-0.32, Math.min(0.32, Math.cos(angle) * cfg.glanceY * reach));
  return [tx, ty];
}

function glanceAt(seconds, cfg) {
  const { k, age } = slotInfo(seconds, cfg.glancePeriod, cfg.glanceJitter, 37);
  const from = glanceTarget(k - 1, cfg);
  const to = glanceTarget(k, cfg);
  const moveDur = cfg.glanceMove * 1.6 * (0.88 + hash(k, 67) * 0.24);
  const u = age / moveDur;
  // Quick eye-like launch that still starts and lands with zero slope.
  const shaped = u >= 1 ? 1 : u <= 0 ? 0 : smoother(1 - (1 - u) * (1 - u));
  const driftX = (Math.sin(seconds * 0.73) * 0.65 + Math.sin(seconds * 1.49 + 1.2) * 0.35) * cfg.glanceDrift;
  const driftY = (Math.cos(seconds * 0.61 + 0.5) * 0.65 + Math.sin(seconds * 1.31 + 2.4) * 0.35) * cfg.glanceDrift;
  return [
    Math.max(-0.34, Math.min(0.34, from[0] + (to[0] - from[0]) * shaped + driftX)),
    Math.max(-0.34, Math.min(0.34, from[1] + (to[1] - from[1]) * shaped + driftY)),
  ];
}

function surgeAt(seconds, cfg) {
  const { k, age } = slotInfo(seconds, cfg.surgePeriod, cfg.surgeJitter, 73);
  const az = hash(k, 79) * TAU;
  // Bias slightly toward the front limbs so waves sweep visibly across the face of the orb.
  const z = -0.28 + hash(k, 83) * 0.90;
  const xy = Math.sqrt(Math.max(0, 1 - z * z));
  const x = Math.cos(az) * xy;
  const y = Math.sin(az) * xy;
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len, Math.max(0, age)];
}

// seconds: since it started. Gives size and light (1 is neutral), glance (radians: about x, about y) and
// surge (where on the ball a wave of light starts: x y z, and how many seconds ago).
export function life(seconds, { mood = 'idle', level = 0 } = {}) {
  const cfg = MOODS[mood] ?? MOODS.idle;
  const lvl = Math.max(0, Math.min(1, Number.isFinite(level) ? level : 0));
  const t = Number.isFinite(seconds) ? seconds : 0;

  const breath = breathWave(t, cfg);
  const beat = heartWave(t, cfg);
  const size = Math.max(0.96, Math.min(1.05, 1 + breath * cfg.breathSize + beat * 0.0025));
  const light = Math.max(0.8, Math.min(1.3, 1 + breath * cfg.breathLight + beat * cfg.heartAmp + lvl * 0.025));
  const glance = glanceAt(t, cfg);
  const surge = surgeAt(t, cfg);

  return { size, light, glance, surge };
}

// life() over time, without a jump when the mood changes: what differs then fades away, and a surge that is under
// way runs to its end before the new mood starts one. Call it once a frame, with how long that frame took.
export function living() {
  let seen = 0, mood = 'idle', last = null, surge = null;
  const apart = { size: 0, light: 0, glance: [0, 0] };
  return (seconds, { mood: next = 'idle', level = 0 } = {}) => {
    seen += seconds;
    const now = life(seen, { mood: next, level });
    if (last && next !== mood) {
      const from = life(seen, { mood, level });
      apart.size += from.size - now.size;
      apart.light += from.light - now.light;
      apart.glance = apart.glance.map((v, i) => v + from.glance[i] - now.glance[i]);
    }
    mood = next;
    const keep = Math.exp(-seconds * 6);
    apart.size *= keep;
    apart.light *= keep;
    apart.glance = apart.glance.map((v) => v * keep);
    const age = surge ? surge[3] + seconds : Infinity;
    const begins = age > SURGE_LIFE && now.surge[3] < .2;
    surge = begins || !surge ? now.surge : [surge[0], surge[1], surge[2], age];
    last = { size: now.size + apart.size, light: now.light + apart.light, glance: now.glance.map((v, i) => v + apart.glance[i]), surge };
    return last;
  };
}

// In the vertex shader: how much brighter a stroke at p is because of the surge and slow shimmering patches.
// Needs EVEN from pace.js.
export const LIFE = `
const float lf_surge_life = ${SURGE_LIFE.toFixed(3)};

float alive(vec3 p, float own, float along, float time, vec4 surge) {
  float lf_r = length(p);
  vec3 lf_n = lf_r > 0.0001 ? p / lf_r : vec3(0., 0., 1.);

  // Slow wandering patches so no region looks evenly lit (roughly 0.75 to 1.25, average 1).
  float lf_noise =
    swing(time, 0.34, lf_n.x * 2.8 + lf_n.y * 1.9) * 0.42 +
    swing(time, 0.27, lf_n.y * 2.6 - lf_n.z * 2.4 + 1.7) * 0.34 +
    swing(time, -0.21, lf_n.z * 3.1 + lf_n.x * 2.0 + 3.1) * 0.24;
  float lf_shimmer = 1.0 + 0.25 * lf_noise;

  // Surge wave: starts at surge.xyz, sweeps across the surface with a sharp crackling front and soft tail.
  float lf_age = surge.w;
  float lf_wave = 0.0;
  if (lf_age > 0.0 && lf_age < lf_surge_life) {
    float lf_sl = length(surge.xyz);
    vec3 lf_o = lf_sl > 0.0001 ? surge.xyz / lf_sl : vec3(0., 0., 1.);
    float lf_ang = acos(clamp(dot(lf_n, lf_o), -0.99999, 0.99999));

    // Coherent spatial bend so the wave reads as one arc; own breaks the arc into crackling segments.
    float lf_warp = 0.08 * sin(lf_n.x * 5.4 + lf_n.y * 4.1 + lf_n.z * 3.8) +
                    0.045 * sin(lf_n.y * 7.8 - lf_n.x * 6.3 + lf_age * 2.4);
    float lf_front = lf_age * 2.45;
    float lf_behind = (lf_front + lf_warp) - lf_ang;

    float lf_d = lf_behind / 0.072;
    float lf_lead = exp(-lf_d * lf_d);
    float lf_tail = lf_behind > 0.0 ? exp(-lf_behind * 2.8) : 0.0;
    float lf_crackle = smoothstep(0.22, 0.76, fract(own * 21.3 + lf_ang * 1.6 + sin(own * 83.1) * 0.28));
    float lf_spark = lf_crackle * lf_crackle;
    float lf_grain = 0.42 + 0.58 * sin(own * 39.7 + lf_ang * 8.9 - lf_age * 7.5);

    // Smooth entry, hold bright while sweeping across, then die out cleanly before the far side.
    float lf_env = smoothstep(0.0, 0.07, lf_age) * smoothstep(lf_surge_life, 0.74, lf_age);
    float lf_dist_fade = smoothstep(2.75, 1.75, lf_ang);
    float lf_core_calm = smoothstep(0.14, 0.36, lf_r);

    lf_wave = lf_env * lf_dist_fade * lf_core_calm *
      (lf_lead * (0.55 + 4.8 * lf_spark) + lf_tail * (0.40 + 0.65 * lf_grain));
  }

  return max(0.0, lf_shimmer + lf_wave);
}`;
