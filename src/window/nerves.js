// The thinking inside the orb: nerve cells and the threads between them, with impulses running along.

const TAU = Math.PI * 2;
const CELL_COUNT = 62;
const PACK = 64;
const CORE_ID = 0;
const RING_ID = 63;

// Pack endpoints (0 = core, 1..CELL_COUNT = cells sorted by radius, 63 = ring) and position 0..1 into along.
function pack(from, to, u) {
  const c = u < 0 ? 0 : u > 1 ? 1 : u;
  return (from * PACK + to + 0.02 + c * 0.96) / (PACK * PACK);
}

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => {
  const l = len(a);
  return l > 1e-6 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
};
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const clampR = (p, maxR = 0.86) => {
  const r = len(p);
  return r > maxR ? mul(p, maxR / r) : p;
};
const bezier3 = (p0, p1, p2, p3, t) => {
  const s = 1 - t;
  const s2 = s * s, t2 = t * t;
  const a = s2 * s, b = 3 * s2 * t, c = 3 * s * t2, d = t2 * t;
  return [
    a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0],
    a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1],
    a * p0[2] + b * p1[2] + c * p2[2] + d * p3[2],
  ];
};

// Pick a unit vector roughly perpendicular to v using seeded random values.
function perp(v, rnd) {
  const ref = Math.abs(v[1]) < 0.8 ? [0, 1, 0] : [1, 0, 0];
  const u = norm(cross(v, ref));
  const w = cross(v, u);
  const ang = rnd() * TAU;
  return add(mul(u, Math.cos(ang)), mul(w, Math.sin(ang)));
}

export function nerves({ line, rnd, span, bell }) {
  // Place cells evenly through 3D depth between radius 0.21 and 0.62, avoiding flat planes and clumps.
  const cells = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < CELL_COUNT; i++) {
    let best = null;
    for (let tries = 0; tries < 32; tries++) {
      const baseY = 1 - (i + 0.5) / CELL_COUNT * 2;
      const y = Math.max(-0.94, Math.min(0.94, baseY + bell() * 0.24));
      const ang = i * golden + bell() * 0.52;
      const ring = Math.sqrt(Math.max(0.01, 1 - y * y));
      // Mildly bias toward the outer half so the shell feels balanced and the core stays clear.
      const r = 0.215 + (0.615 - 0.215) * (rnd() ** 0.68);
      const p = [Math.cos(ang) * ring * r, y * r, Math.sin(ang) * ring * r];
      let minDist = Infinity;
      for (const other of cells) minDist = Math.min(minDist, len(sub(p, other.p)));
      if (minDist >= 0.148 || tries === 31) {
        best = { p, r, id: 0, degree: 0, hub: false };
        break;
      }
      if (!best || minDist > best.minDist) best = { p, r, id: 0, degree: 0, hub: false, minDist };
    }
    cells.push({ p: best.p, r: best.r, id: 0, degree: 0, hub: false });
  }

  // Sort by radius so cell id matches distance from core (used for radial cascades).
  cells.sort((a, b) => a.r - b.r);
  cells.forEach((c, i) => {
    c.id = i + 1;
    c.hub = i % 5 === 1 || rnd() < 0.08;
  });

  // Draw each cell body (bright crisp star + subtle halo) and curved tapering branching dendrites.
  for (const c of cells) {
    const scale = c.hub ? span(1.18, 1.42) : span(0.8, 1.06);
    const somaR = 0.0105 * scale;
    const id = c.id;
    const dirs = [];

    // Bright nucleus star core so neurons read clearly through the circuit layer.
    for (let k = 0; k < 4; k++) {
      const d = norm([bell(), bell(), bell()]);
      const a = add(c.p, mul(d, -somaR * span(0.65, 1.0)));
      const b = add(c.p, mul(d, somaR * span(0.65, 1.0)));
      line(clampR(a), clampR(b), (c.hub ? 0.0036 : 0.0029) * span(0.92, 1.12), (c.hub ? 1.65 : 1.25) * span(0.88, 1.15), pack(id, id, 0.02 + k * 0.02));
    }

    // Small polygon ring wrapping the soma.
    const ax1 = perp([0, 1, 0.15], rnd);
    const ax2 = norm(cross(ax1, [bell() * 0.4, 1, bell() * 0.4]));
    const ringSegs = c.hub ? 5 : 4;
    for (let k = 0; k < ringSegs; k++) {
      const a0 = (k / ringSegs) * TAU;
      const a1 = ((k + 1) / ringSegs) * TAU;
      const r0 = somaR * span(0.88, 1.08);
      const p0 = add(c.p, add(mul(ax1, Math.cos(a0) * r0), mul(ax2, Math.sin(a0) * r0)));
      const p1 = add(c.p, add(mul(ax1, Math.cos(a1) * r0), mul(ax2, Math.sin(a1) * r0)));
      line(clampR(p0), clampR(p1), c.hub ? 0.0024 : 0.002, (c.hub ? 1.18 : 0.9) * span(0.85, 1.15), pack(id, id, 0.14));
    }

    // Curved branching dendrites tapering cleanly to fine tips.
    const dendCount = c.hub ? 5 + Math.floor(rnd() * 2) : 4 + (rnd() < 0.45 ? 1 : 0);
    for (let d = 0; d < dendCount; d++) {
      let dir = norm([bell(), bell(), bell()]);
      for (const prev of dirs) {
        if (dot(dir, prev) > 0.6) dir = norm(sub(dir, mul(prev, 0.72)));
      }
      dirs.push(dir);

      const total = span(0.034, 0.072) * (c.hub ? 1.22 : 0.95);
      const bend = perp(dir, rnd);
      const p0 = add(c.p, mul(dir, somaR * 0.6));
      const p1 = add(c.p, add(mul(dir, total * 0.34), mul(bend, total * span(-0.18, 0.18))));
      const p2 = add(c.p, add(mul(dir, total * 0.72), mul(bend, total * span(-0.3, 0.3))));
      const p3 = add(c.p, add(mul(dir, total), mul(bend, total * span(-0.34, 0.34))));

      let last = p0;
      for (let s = 1; s <= 3; s++) {
        const u = s / 3;
        const next = bezier3(p0, p1, p2, p3, u);
        const w = 0.0024 - 0.0009 * u;
        const lt = (c.hub ? 0.92 : 0.72) * (1 - u * 0.6);
        line(clampR(last), clampR(next), w, lt, pack(id, id, 0.26 + u * 0.56));
        if (s === 1 && rnd() < (c.hub ? 0.72 : 0.52)) {
          // Graceful shallow Y-fork off the dendrite.
          const tan = norm(sub(next, last));
          const fdir = norm(add(tan, mul(perp(tan, rnd), span(0.32, 0.62))));
          const fmid = add(next, mul(fdir, total * span(0.24, 0.36)));
          const ftip = add(fmid, mul(norm(add(fdir, mul(perp(fdir, rnd), 0.22))), total * span(0.2, 0.3)));
          line(clampR(next), clampR(fmid), 0.0017, lt * 0.8, pack(id, id, 0.66));
          line(clampR(fmid), clampR(ftip), 0.0015, lt * 0.5, pack(id, id, 0.92));
        }
        last = next;
      }
    }
  }

  // Draw a smooth cubic Bézier axon with gentle collateral forks.
  const seen = new Set();
  function drawThread(fromId, toId, pA, pB, { width = 0.0022, light = 0.68, forkChance = 0.4, bow = 0.24, sCurve = false, terminal = false } = {}) {
    const key = fromId < toId ? `${fromId}:${toId}` : `${toId}:${fromId}`;
    if (seen.has(key) || fromId === toId) return false;
    seen.add(key);

    const chord = sub(pB, pA);
    const d = len(chord);
    const dir = norm(chord);
    const side1 = perp(dir, rnd);
    const side2 = sCurve ? add(mul(side1, -span(0.45, 0.88)), mul(perp(dir, rnd), 0.4)) : side1;
    const mid = mul(add(pA, pB), 0.5);
    const out = norm(mid);
    const bowAmt = d * span(0.08, bow);
    const liftAmt = d * span(0.03, 0.14);

    // Bow gently outward so threads curve around the core instead of cutting through its glow.
    const c1 = clampR(add(add(pA, mul(chord, 0.33)), add(mul(side1, bowAmt), mul(out, liftAmt))), 0.82);
    const c2 = clampR(add(add(pA, mul(chord, 0.67)), add(mul(side2, bowAmt * span(0.72, 1.08)), mul(out, liftAmt))), 0.82);

    const n = Math.max(10, Math.min(22, Math.round(d / 0.02)));
    const forkAt = Math.floor(n * span(0.3, 0.66));
    let prev = pA;
    let endTan = dir;
    for (let s = 1; s <= n; s++) {
      const u0 = (s - 1) / n;
      const u1 = s / n;
      const next = bezier3(pA, c1, c2, pB, u1);
      endTan = norm(sub(next, prev));
      const waist = 0.86 + 0.24 * Math.abs(u1 - 0.5) * 2;
      const coreFade = fromId === CORE_ID ? 0.48 + 0.52 * Math.min(1, u1 * 2.5) : 1;
      // Soften the very tip where a ring axon merges into the crumbling main ring.
      const ringFade = toId === RING_ID ? 1 - 0.32 * Math.max(0, (u1 - 0.78) / 0.22) : 1;
      line(clampR(prev), clampR(next), width * waist, light * coreFade * ringFade * span(0.92, 1.08), pack(fromId, toId, (u0 + u1) * 0.5));

      // Delicate shallow collateral fork sharing the parent thread's impulse clock.
      if (s === forkAt && rnd() < forkChance) {
        let curDir = norm(add(endTan, mul(perp(endTan, rnd), span(0.28, 0.54))));
        const fLen = span(0.055, 0.105);
        const fSteps = 3;
        let fp = next;
        for (let fs = 1; fs <= fSteps; fs++) {
          const fu = Math.min(0.99, u1 + fs * 0.07);
          curDir = norm(add(curDir, mul(perp(curDir, rnd), 0.18)));
          const fn = clampR(add(fp, mul(curDir, fLen / fSteps)));
          const fade = 1 - fs / (fSteps + 0.6);
          line(fp, fn, Math.max(0.0015, width * (0.72 + 0.2 * fade)), light * (0.45 + 0.35 * fade), pack(fromId, toId, fu));
          fp = fn;
        }
      }
      prev = next;
    }

    // Gentle forward-flaring synaptic terminal dissolving softly into the main ring.
    if (terminal) {
      const tipStart = clampR(pB, 0.71);
      const radial = norm(pB);
      const outDir = norm(add(mul(radial, 0.55), mul(endTan, 0.45)));
      for (let t = 0; t < 2; t++) {
        let tDir = norm(add(outDir, mul(perp(outDir, rnd), span(0.2, 0.42))));
        let tp = tipStart;
        const tLen = span(0.024, 0.04);
        for (let ts = 1; ts <= 2; ts++) {
          tDir = norm(add(tDir, mul(perp(tDir, rnd), 0.14)));
          const tn = clampR(add(tp, mul(tDir, tLen * 0.5)), 0.75);
          line(tp, tn, ts === 1 ? 0.0017 : 0.0015, light * (ts === 1 ? 0.48 : 0.24), pack(fromId, toId, ts === 1 ? 0.96 : 0.99));
          tp = tn;
        }
      }
    }
    return true;
  }

  // Connect each cell to its 2 to 4 nearest neighbours (hubs tend toward 4).
  for (let i = 0; i < cells.length; i++) {
    const a = cells[i];
    const target = a.hub ? 3 + (rnd() < 0.8 ? 1 : 0) : 2 + (rnd() < 0.55 ? 1 : 0);
    const ranked = [];
    for (let j = 0; j < cells.length; j++) {
      if (i === j) continue;
      ranked.push({ j, d: len(sub(a.p, cells[j].p)) });
    }
    ranked.sort((x, y) => x.d - y.d);
    let added = 0;
    for (const { j, d } of ranked) {
      if (a.degree >= target || added >= target) break;
      const b = cells[j];
      if (b.degree >= 5 || d > 0.45) continue;
      const [src, dst] = a.id < b.id ? [a, b] : [b, a];
      if (drawThread(src.id, dst.id, src.p, dst.p, {
        width: span(0.0019, 0.0025),
        light: span(0.56, 0.84),
        forkChance: 0.38,
        bow: 0.25,
        sCurve: rnd() < 0.52,
      })) {
        a.degree++;
        b.degree++;
        added++;
      }
    }
  }

  // Core tethers: connect selected inner cells gracefully down to radius 0.13.
  const coreTargets = cells.slice(0, 26);
  let coreLinks = 0;
  for (const c of coreTargets) {
    if (coreLinks >= 12) break;
    if (c.r > 0.42) continue;
    const baseDir = norm(c.p);
    const anchor = mul(norm(add(baseDir, mul(perp(baseDir, rnd), 0.18))), 0.13);
    if (drawThread(CORE_ID, c.id, anchor, c.p, {
      width: span(0.0018, 0.0024),
      light: span(0.46, 0.68),
      forkChance: 0.18,
      bow: 0.26,
      sCurve: true,
    })) {
      coreLinks++;
    }
  }

  // Long graceful axons reaching outward to the main ring at radius 0.70.
  const outer = cells.slice(CELL_COUNT - 28).reverse();
  let ringLinks = 0;
  for (const c of outer) {
    if (ringLinks >= 16) break;
    const flatLen = Math.hypot(c.p[0], c.p[1]);
    const ang = flatLen > 0.05 ? Math.atan2(c.p[1], c.p[0]) + bell() * 0.36 : rnd() * TAU;
    const anchor = [Math.cos(ang) * 0.7, Math.sin(ang) * 0.7, bell() * 0.08];
    if (drawThread(c.id, RING_ID, c.p, anchor, {
      width: span(0.002, 0.0026),
      light: span(0.54, 0.8),
      forkChance: 0.4,
      bow: 0.22,
      sCurve: rnd() < 0.62,
      terminal: true,
    })) {
      ringLinks++;
    }
  }
}

// In the vertex shader: how bright a stroke of the nerves is right now. Needs EVEN from pace.js.
export const NERVES = `
float nv_hash(float n) { return fract(sin(n * 127.1 + 311.7) * 43758.5453123); }

float nv_tier(float c) {
  if (c < 0.5) return 0.0;
  if (c > 62.5) return 1.0;
  return mix(0.16, 0.84, clamp((c - 1.0) / 61.0, 0.0, 1.0));
}

// Crisp shooting impulse head with a soft trailing comet tail.
float nv_comet(float pos, float head, float tail) {
  float d = head - pos;
  float behind = exp(-max(d, 0.0) / max(tail, 0.01)) * smoothstep(-0.05, 0.016, d);
  float nose = exp(-d * d * 520.0);
  return clamp(max(behind, nose), 0.0, 1.0);
}

float impulse(float own, float along, float time, float level) {
  float nv_raw = along * 4096.0;
  float nv_slot = floor(nv_raw);
  float nv_u = clamp((nv_raw - nv_slot - 0.02) / 0.96, 0.0, 1.0);
  float nv_from = floor(nv_slot / 64.0);
  float nv_to = nv_slot - nv_from * 64.0;
  float nv_boost = clamp(level, 0.0, 1.0);

  // Two radial cascades: outward from core to ring, and a rarer return wave inward.
  // The rhythm never depends on level: that changes many times a second, and every impulse would jump about.
  float nv_outPeriod = 7.4;
  float nv_outHead = fract(time * even(1.0 / nv_outPeriod)) * 1.9 - 0.12;
  float nv_inPeriod = 11.8;
  float nv_inHead = 1.12 - fract(time * even(1.0 / nv_inPeriod) + 0.48) * 2.1;

  // Cell body and dendrites (nv_from == nv_to).
  if (abs(nv_from - nv_to) < 0.5) {
    float nv_id = nv_from;
    float nv_h = nv_hash(nv_id + 3.1);
    float nv_tr = nv_tier(nv_id);
    float nv_soma = smoothstep(0.24, 0.05, nv_u);
    float nv_base = mix(0.25, 0.78, nv_soma);

    // Light up when either cascade wave reaches this cell's layer.
    float nv_wOut = nv_comet(nv_tr, nv_outHead, 0.06);
    float nv_wIn = nv_comet(1.0 - nv_tr, 1.0 - nv_inHead, 0.055) * 0.85;
    float nv_waveHit = max(nv_wOut, nv_wIn);

    // Independent thought spark, rarer at rest and livelier as level rises.
    float nv_p = 5.6 * (0.65 + nv_h * 0.85);
    float nv_cyc = fract(time * even(1.0 / nv_p) + nv_h * 9.7);
    float nv_self = exp(-nv_cyc * 20.0) * smoothstep(0.0, 0.012, nv_cyc);

    // Subtle twinkle on resting somas so they glimmer as a quiet constellation.
    float nv_twinkle = 0.14 * swing(time, 0.9 + nv_h * 1.1, nv_h * 20.0) * nv_soma;
    float nv_reach = exp(-nv_u * 2.15);
    float nv_flash = clamp(nv_waveHit + nv_self * (1.0 + nv_boost), 0.0, 1.25) * nv_reach;
    return clamp(nv_base + nv_twinkle + nv_flash * 5.0, 0.25, 6.0);
  }

  // Thread between two nodes (core, cells, or ring).
  float nv_h1 = nv_hash(nv_slot + 1.7);
  float nv_h2 = nv_hash(nv_slot + 19.3);
  float nv_h3 = nv_hash(nv_slot + 41.9);
  float nv_base = mix(0.25, 0.33, nv_h3);

  // Sparse independent packet with its own speed, phase, pause and direction.
  float nv_dir = nv_h2 < 0.74 ? nv_u : (1.0 - nv_u);
  float nv_period = 6.4 * (0.62 + nv_h1 * 0.9);
  float nv_run = fract(time * even(1.0 / nv_period) + nv_h2 * 13.3);
  float nv_head = nv_run * 3.4 - 0.12;
  float nv_pkt = nv_comet(nv_dir, nv_head, 0.11);

  // More impulses on the way while it talks: they brighten with level.
  float nv_more = nv_comet(nv_dir, fract(nv_run * 2.0 + 0.37) * 1.8 - 0.12, 0.09) * nv_boost;

  // Occasional double-pulse burst trailing behind on active threads.
  float nv_burst = step(0.58, nv_h3) * nv_comet(nv_dir, nv_head - 0.26, 0.085) * 0.72;

  // Cascade packet travelling smoothly along the radial span between both endpoints.
  float nv_tA = nv_tier(nv_from);
  float nv_tB = nv_tier(nv_to);
  float nv_tHere = mix(nv_tA, nv_tB, nv_u);
  float nv_cascOut = nv_comet(nv_tHere, nv_outHead, 0.055);
  float nv_cascIn = nv_comet(1.0 - nv_tHere, 1.0 - nv_inHead, 0.05) * 0.82;
  float nv_casc = max(nv_cascOut, nv_cascIn);

  // Keep the innermost core region clean and soften outer ring merges.
  float nv_coreGuard = nv_from < 0.5 ? smoothstep(0.0, 0.4, nv_u) * 0.55 + 0.45 : 1.0;
  float nv_ringGuard = nv_to > 62.5 ? 1.0 - 0.3 * smoothstep(0.84, 1.0, nv_u) : 1.0;

  float nv_pulse = max(max(max(nv_pkt, nv_burst), nv_more), nv_casc * 0.92);
  return clamp(nv_base + nv_pulse * 5.6 * nv_coreGuard * nv_ringGuard, 0.25, 6.0);
}`;
