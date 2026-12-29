// Waking up: how the orb puts itself together when the buddy starts.

export const WAKE = 5.2; // seconds until everything is in place. From then on nothing here may change the picture.

const WK_END = WAKE.toFixed(2);

// Shared timing constants (kept in sync between vertex and fragment shaders).
const WK_CONST = `
const float wk_END = ${WK_END};
const float wk_TAU = 6.2831853;
const float wk_IGN = 1.28;
const float wk_PULSE = 4.20;
float wk_sat(float x) { return clamp(x, 0., 1.); }
float wk_p(float t, float a, float b) { return wk_sat((t - a) / (b - a)); }
float wk_out3(float x) { float k = 1. - x; return 1. - k * k * k; }
float wk_out4(float x) { float k = 1. - x; return 1. - k * k * k * k; }
float wk_inOut3(float x) { return x < .5 ? 4. * x * x * x : 1. - pow(-2. * x + 2., 3.) * .5; }
float wk_back(float x, float s) { float k = x - 1.; return 1. + (s + 1.) * k * k * k + s * k * k; }
float wk_pulseBand(float x, float w) { return exp(-(x * x) / max(w * w, .0001)); }
vec2 wk_rot2(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(v.x * c - v.y * s, v.x * s + v.y * c); }
`;

// In the vertex shader, for every stroke. own: its random number. along: how far along its curve it is, 0 to 1.
export const ARRIVE = `
${WK_CONST}

// Feeder sparks: dust and a slice of the ring spiral inward before ignition.
bool wk_isFeeder(float shell, float own) {
  return shell == 8. || (shell == 4. && own < .14);
}

// Spread the ring feeder subset evenly across 0..1 instead of bunching at 0..0.14.
float wk_feedSeed(float shell, float own) {
  return shell == 4. ? fract(own * 7.142857 + .13) : own;
}

// Keep any displaced point inside the safe circle so nothing clips at the square edge.
vec3 wk_clampR(vec3 p, float maxR) {
  float r = length(p);
  return r > maxR ? p * (maxR / r) : p;
}

vec3 arrive(vec3 p, float shell, float own, float along, float waking) {
  if (waking >= wk_END) return p;
  if (waking <= 0.) return p;

  // Inward spiral vortex feeding the core (0.34 to 1.30 s).
  if (wk_isFeeder(shell, own) && waking < wk_IGN + .02) {
    float s = wk_feedSeed(shell, own);
    float arm = floor(fract(s * 3.7) * 3.) * (wk_TAU / 3.);
    float t0 = .34 + s * .56;
    float t1 = .92 + s * .36;
    float u = wk_p(waking, t0, t1);
    float rOrig = max(length(p), .001);
    float startR = mix(.82, 1.01, fract(s * 13.7));
    float rNow = mix(startR, .02, pow(u, 1.55));
    // Faster winding closer to the center along 3 golden spiral arms.
    float spin = arm * .25 + (1. - u) * .4 + u * 2.2 + u * u * 6.0;
    float trail = (rOrig - .6) * .22 * (1. - u * .5);
    vec3 q = p * (rNow / rOrig);
    q.xy = wk_rot2(q.xy, spin + trail);
    // Subtle pull into the spiral arm angle so streams read clearly.
    float angNow = atan(q.y, q.x);
    float armPull = sin((angNow - arm - spin) * 3.) * .08 * (1. - u);
    q.xy = wk_rot2(q.xy, armPull);
    q.z *= mix(1., .10, u);
    return wk_clampR(q, 1.02);
  }

  // Soft global breathing swell during the final deep pulse.
  float settleWave = 0.;
  if (waking > wk_PULSE) {
    float u = wk_p(waking, wk_PULSE, wk_END);
    float env = sin(u * 3.14159265);
    settleWave = .038 * env * wk_pulseBand(length(p) - wk_out3(u) * 1.12, .26) * (1. - u * .35);
  }

  // 0: Core beats twice, compresses just before ignition, then bursts open with overshoot.
  if (shell == 0.) {
    float beat1 = wk_pulseBand(waking - .25, .054) * .20;
    float beat2 = wk_pulseBand(waking - .52, .054) * .32;
    float press = wk_inOut3(wk_p(waking, .90, wk_IGN)) * .55;
    float burst = wk_back(wk_p(waking, wk_IGN, 1.72), 2.1);
    float preScale = .54 + beat1 + beat2 - press * .38;
    float postScale = mix(.20, 1., burst);
    float sc = waking < wk_IGN ? max(.18, preScale) : postScale;
    float spin = waking < wk_IGN ? (1. - wk_p(waking, 0., wk_IGN)) * -.85 : (1. - wk_out4(wk_p(waking, wk_IGN, 1.88))) * 1.25;
    vec3 q = p * (sc + settleWave);
    q.xy = wk_rot2(q.xy, spin);
    return q;
  }

  // 1: Swirl brushes outward immediately behind the shockwave with a light spiral settle.
  if (shell == 1.) {
    float t0 = 1.38 + own * .16;
    float u = wk_out3(wk_p(waking, t0, t0 + .68));
    vec3 q = p * (mix(1.06, 1., u) + settleWave);
    q.xy = wk_rot2(q.xy, (1. - u) * .48);
    return wk_clampR(q, 1.04);
  }

  // 2: Sweep glides in right after swirl.
  if (shell == 2.) {
    float t0 = 1.42 + own * .22;
    float u = wk_out3(wk_p(waking, t0, t0 + .80));
    vec3 q = p * (mix(1.08, 1., u) + settleWave);
    q.xy = wk_rot2(q.xy, (1. - u) * -.36);
    return wk_clampR(q, 1.04);
  }

  // 3: Sphere circuit lines gently pop outward as the holographic scan sweeps left to right.
  if (shell == 3.) {
    float scanX = .5 + .5 * cos(along * wk_TAU);
    float t0 = 2.40 + scanX * .88 + own * .09;
    float u = wk_p(waking, t0, t0 + .40);
    float lift = wk_pulseBand(u - .24, .26) * .05;
    float expand = mix(.92, 1., wk_out3(u));
    return wk_clampR(p * (expand + lift + settleWave), 1.03);
  }

  // 4: Main ring pieces fly in from scattered places and lock magnetically into the ring.
  if (shell == 4.) {
    float angOrder = fract(along + .25) * .28;
    float t0 = 1.36 + own * .62 + angOrder;
    float u = wk_p(waking, t0, t0 + .74);
    float e = wk_back(u, 1.25);
    float rem = 1. - e;
    float h1 = sin(own * 127.1 + along * 31.7);
    float h2 = cos(own * 269.5 - along * 17.3);
    float h3 = sin(own * 419.2 + along * 53.1);
    vec3 off = vec3(h1 * .28, h2 * .28, h3 * .22);
    vec3 q = p + off * rem;
    q.xy = wk_rot2(q.xy, rem * (own - .5) * 1.15);
    q *= (1. + settleWave);
    return wk_clampR(q, 1.03);
  }

  // 5: Edge contour lines settle inward as dual luminous heads sweep around.
  if (shell == 5.) {
    float dual = abs(fract(along + .25) - .5) * 2.;
    float t0 = 1.78 + dual * .78 + own * .08;
    float u = wk_out3(wk_p(waking, t0, t0 + .34));
    return wk_clampR(p * (mix(1.045, 1., u) + settleWave), 1.03);
  }

  // 6: Gauge snaps radially outward into calibration from just inside its resting radius.
  if (shell == 6.) {
    float sweep = fract(.70 - along);
    float t0 = 2.00 + sweep * .80 + own * .10;
    float u = wk_back(wk_p(waking, t0, t0 + .36), 1.45);
    return wk_clampR(p * (mix(.88, 1., u) + settleWave), 1.04);
  }

  // 7: Spikes shoot outward in coordinated bracket salvos with a crisp overshoot.
  if (shell == 7.) {
    float group = floor(along * 4.) * .08;
    float t0 = 2.26 + group + own * .28;
    float u = wk_p(waking, t0, t0 + .50);
    float e = wk_back(u, 1.8);
    float sc = mix(.64, 1., e);
    return wk_clampR(p * (sc + settleWave), 1.06);
  }

  // 8: Dust drifts back outward softly after feeding the core.
  if (shell == 8.) {
    float t0 = 2.22 + own * .55;
    float u = wk_out4(wk_p(waking, t0, t0 + 1.05));
    vec3 q = p * (mix(.34, 1., u) + settleWave);
    q.xy = wk_rot2(q.xy, (1. - u) * .60);
    return wk_clampR(q, 1.02);
  }

  // 9: Nerves bloom outward from inside the sphere as the mind wakes last.
  if (shell == 9.) {
    float t0 = 3.38 + own * .36 + along * .22;
    float u = wk_out3(wk_p(waking, t0, t0 + .46));
    return wk_clampR(p * (mix(.84, 1., u) + settleWave), 1.0);
  }

  return p * (1. + settleWave);
}

// Helper for crisp curve draw-on with zero leak before start time.
float wk_drawOn(float prog, float along, float headWidth, float headGain, float punchy) {
  if (prog <= 0.) return 0.;
  float draw = punchy > .5 ? wk_out3(prog) : wk_inOut3(prog);
  float gate = smoothstep(0., .06, prog);
  float vis = smoothstep(along - .035, along + .02, draw * 1.055 - .02);
  float head = wk_pulseBand(along - draw * 1.01, headWidth) * gate * smoothstep(1., .86, prog);
  return gate * vis * (1. + head * headGain);
}

float arriving(float shell, float own, float along, float waking) {
  if (waking >= wk_END) return 1.;
  if (waking <= 0.) return 0.;

  // Feeder phase (0.34 to 1.30 s): bright diving sparks fade into the core.
  if (wk_isFeeder(shell, own) && waking < wk_IGN + .02) {
    float s = wk_feedSeed(shell, own);
    float t0 = .34 + s * .56;
    float t1 = .92 + s * .36;
    if (waking <= t0 || waking >= t1) return 0.;
    float u = wk_p(waking, t0, t1);
    float fadeIn = smoothstep(0., .12, u);
    float fadeOut = smoothstep(1., .82, u);
    float heat = mix(.75, 2.75, pow(u, 1.2));
    return fadeIn * fadeOut * heat * (shell == 8. ? 1.8 : 1.3);
  }

  // Final deep pulse light boost rolling across every shell.
  float pulse = 0.;
  if (waking > wk_PULSE) {
    float pu = wk_p(waking, wk_PULSE, wk_END);
    float shellR = .5;
    if (shell == 0.) shellR = .10;
    else if (shell == 1.) shellR = .22;
    else if (shell == 2.) shellR = .44;
    else if (shell == 3.) shellR = .50;
    else if (shell == 4.) shellR = .72;
    else if (shell == 5.) shellR = .70;
    else if (shell == 6.) shellR = .92;
    else if (shell == 7.) shellR = .86;
    else if (shell == 8.) shellR = .75;
    else if (shell == 9.) shellR = .42;
    float front = wk_out3(pu) * 1.18;
    float env = sin(pu * 3.14159265);
    pulse = wk_pulseBand(shellR - front, .20) * env * 1.15;
  }

  // 0: Core wakes with a two-beat spark, builds heat under the feeders, then ignites.
  if (shell == 0.) {
    float wakeOn = smoothstep(.04, .18, waking);
    float beat1 = wk_pulseBand(waking - .25, .050) * .72;
    float beat2 = wk_pulseBand(waking - .52, .052) * 1.18;
    float charge = pow(wk_p(waking, .68, wk_IGN), 2.) * 1.15;
    float flash = wk_pulseBand(waking - wk_IGN, .10) * 1.35;
    float base = mix(.12, 1., smoothstep(wk_IGN - .04, 1.80, waking));
    float val = waking < wk_IGN ? wakeOn * (.14 + beat1 + beat2 + charge) : (base + flash);
    return val + pulse;
  }

  // 1: Swirl paints on briskly behind the shockwave with a bright leading head.
  if (shell == 1.) {
    float t0 = 1.38 + own * .16;
    float prog = wk_p(waking, t0, t0 + .68);
    return wk_drawOn(prog, along, .09, 2.35, 1.) + pulse;
  }

  // 2: Sweep brushes on smoothly right behind swirl.
  if (shell == 2.) {
    float t0 = 1.42 + own * .22;
    float prog = wk_p(waking, t0, t0 + .80);
    return wk_drawOn(prog, along, .085, 2.0, 1.) + pulse;
  }

  // 3: Sphere circuit lines light up in a linear left-to-right scan matched to the flare sheen.
  if (shell == 3.) {
    float scanX = .5 + .5 * cos(along * wk_TAU);
    float t0 = 2.40 + scanX * .88 + own * .09;
    if (waking <= t0) return 0.;
    float u = wk_p(waking, t0, t0 + .30);
    float on = smoothstep(0., .30, u);
    float scanFlash = wk_pulseBand(u - .16, .16) * 2.1;
    return on * (1. + scanFlash) + pulse;
  }

  // 4: Main ring pieces appear quickly behind the shockwave and flare as they lock.
  if (shell == 4.) {
    float angOrder = fract(along + .25) * .28;
    float t0 = 1.36 + own * .62 + angOrder;
    if (waking <= t0) return 0.;
    float u = wk_p(waking, t0, t0 + .74);
    float on = smoothstep(0., .18, u);
    float lockFlash = wk_pulseBand(u - .90, .09) * 1.55;
    float cover = own < .14 ? smoothstep(wk_IGN + .02, wk_IGN + .18, waking) : 1.;
    return cover * on * (1. + lockFlash) + pulse;
  }

  // 5: Edge contour lines draw symmetrically from the top with bright chasing heads.
  if (shell == 5.) {
    float dual = abs(fract(along + .25) - .5) * 2.;
    float t0 = 1.78 + own * .08;
    float prog = wk_p(waking, t0, t0 + .94);
    return wk_drawOn(prog, dual, .072, 3.1, 0.) + pulse;
  }

  // 6: Outer gauge sweeps clockwise up from bottom-left with a crisp running head.
  if (shell == 6.) {
    float sweep = fract(.70 - along);
    float t0 = 2.00 + own * .09;
    float prog = wk_p(waking, t0, t0 + 1.00);
    float drawVal = wk_drawOn(prog, sweep, .068, 2.3, 0.);
    float snap = wk_pulseBand(waking - (t0 + sweep * .80 + .32), .08) * .75;
    return drawVal + (drawVal > .01 ? snap * smoothstep(0., .1, prog) : 0.) + pulse;
  }

  // 7: Spikes shoot outward in salvos and flash brightly as their tips lock.
  if (shell == 7.) {
    float group = floor(along * 4.) * .08;
    float t0 = 2.26 + group + own * .28;
    if (waking <= t0) return 0.;
    float u = wk_p(waking, t0, t0 + .50);
    float on = smoothstep(0., .14, u);
    float tip = wk_pulseBand(u - .65, .11) * 1.85;
    return on * (1. + tip) + pulse;
  }

  // 8: Dust drifts back out smoothly and shimmers into place.
  if (shell == 8.) {
    float t0 = 2.22 + own * .55;
    if (waking <= t0) return 0.;
    float u = wk_p(waking, t0, t0 + .92);
    float on = smoothstep(0., .28, u);
    float glint = wk_pulseBand(u - .42, .20) * .60;
    return on * (1. + glint) + pulse;
  }

  // 9: Nerves light up last, impulse rushing along each thread.
  if (shell == 9.) {
    float t0 = 3.38 + own * .38;
    float prog = wk_p(waking, t0, t0 + .56);
    return wk_drawOn(prog, along, .11, 2.4, 1.) + pulse;
  }

  return 1. + pulse;
}`;

// In the fragment shader, over the whole picture. p: -1 to 1, the middle is 0.
export const FLARE = `
${WK_CONST}

float core(float waking) {
  if (waking >= wk_END) return 1.;
  if (waking <= 0.) return 0.;
  // Single faint spark and two clear heartbeats (lub-dub).
  float spark = smoothstep(.03, .14, waking) * .16;
  float beat1 = wk_pulseBand(waking - .25, .052) * .58;
  float beat2 = wk_pulseBand(waking - .52, .056) * .88;
  // Energy builds as the feeder sparks pour in.
  float charge = pow(wk_p(waking, .62, wk_IGN), 2.1) * 1.3;
  // Brief ignition spike, then settle to steady core glow.
  float spike = wk_pulseBand(waking - wk_IGN - .02, .085) * 1.45;
  float steady = smoothstep(wk_IGN - .04, 1.80, waking);
  // Warm swell on the final deep pulse.
  float finalBeat = wk_pulseBand(waking - wk_PULSE - .06, .16) * .72;
  float base = waking < wk_IGN ? (spark + beat1 + beat2 + charge) : mix(.88, 1., steady) + spike;
  return base + finalBeat;
}

float flare(vec2 p, float waking) {
  if (waking >= wk_END || waking <= 0.) return 0.;
  float r = length(p);
  float ang = atan(p.y, p.x);
  float outLight = 0.;

  // 1. Pinpoint seed, two heartbeat ripples, and subtle inward shimmer before ignition.
  if (waking < 1.34) {
    float sparkOn = smoothstep(.02, .11, waking);
    float hb1 = wk_pulseBand(waking - .25, .048);
    float hb2 = wk_pulseBand(waking - .52, .048);
    float build = pow(wk_p(waking, .62, wk_IGN), 2.2);
    outLight += exp(-r * r * 950.) * sparkOn * (.55 + hb1 * 1.45 + hb2 * 2.1 + build * 2.3);

    float r1u = wk_p(waking, .20, .60);
    if (r1u > 0. && r1u < 1.) {
      float rr1 = wk_out3(r1u) * .20;
      outLight += wk_pulseBand(r - rr1, .009) * (1. - r1u) * .42;
    }
    float r2u = wk_p(waking, .48, .98);
    if (r2u > 0. && r2u < 1.) {
      float rr2 = wk_out3(r2u) * .30;
      outLight += wk_pulseBand(r - rr2, .010) * (1. - r2u) * .56;
    }

    // Soft whisper-thin inward compression ring right before ignition.
    float cu = wk_p(waking, .94, wk_IGN);
    if (cu > 0. && cu < 1.) {
      float cr = mix(.48, .04, cu * cu);
      outLight += wk_pulseBand(r - cr, .008) * sin(cu * 3.14159265) * .20;
    }
  }

  // 2. Ignition flash (0.24 s) with asymmetric golden light rays.
  float fu = wk_p(waking, wk_IGN - .02, wk_IGN + .22);
  if (fu > 0. && fu < 1.) {
    float fenv = sin(fu * 3.14159265);
    fenv *= fenv;
    float flashCore = exp(-r * r * 14.) * 2.0 + exp(-r * r * 70.) * 1.5;
    float rays = pow(max(0., cos(ang * 2. - .42)), 20.) * .75
               + pow(max(0., cos(ang * 4. + .55)), 18.) * .42
               + pow(max(0., cos(ang * 6. - 1.1)), 28.) * .32
               + pow(max(0., cos(ang * 10. + .2)), 36.) * .20;
    float rayFall = exp(-r * 2.8) * (1. - exp(-r * 26.));
    outLight += (flashCore + rays * rayFall * 2.0) * fenv;
  }

  // 3. Razor-thin primary shockwave and trailing ripple sweeping outward.
  float su = wk_p(waking, wk_IGN, 2.15);
  if (su > 0. && su < 1.) {
    float sr = .04 + wk_out3(su) * .96;
    float fade = (1. - su) * (1. - su * .22);
    float thin = wk_pulseBand(r - sr, mix(.009, .019, su));
    float halo = wk_pulseBand(r - sr + .026, .042) * .30 * smoothstep(.06, .22, su);
    outLight += (thin * 1.25 + halo) * fade;
  }
  float s2u = wk_p(waking, wk_IGN + .09, 2.30);
  if (s2u > 0. && s2u < 1.) {
    float sr2 = .03 + wk_out3(s2u) * .88;
    outLight += wk_pulseBand(r - sr2, .008) * (1. - s2u) * .45;
  }

  // 4. Curved holographic raster scan sheen matched linearly to the sphere circuit wave.
  float scu = wk_p(waking, 2.40, 3.32);
  if (scu > 0. && scu < 1.) {
    float scanX = mix(-.64, .64, scu);
    float arcX = p.x - (p.y * p.y) * .26 * (scu - .5) * 2.;
    float inside = smoothstep(.68, .48, r);
    float env = sin(scu * 3.14159265);
    float raster = .82 + .18 * sin(p.y * 62.);
    outLight += wk_pulseBand(arcX - scanX, .036) * inside * env * .28 * raster;
    outLight += wk_pulseBand(arcX - scanX, .13) * inside * env * .12;
  }

  // 5. Final deep resonant pulse rippling through the whole orb.
  float pu = wk_p(waking, wk_PULSE, wk_END);
  if (pu > 0. && pu < 1.) {
    float pr = wk_out3(pu) * 1.04;
    float penv = sin(pu * 3.14159265);
    float band = wk_pulseBand(r - pr, mix(.024, .048, pu));
    float inner = wk_pulseBand(r - pr + .065, .075) * .22;
    float coreEcho = exp(-r * r * 12.) * wk_pulseBand(pu - .15, .14) * .72;
    outLight += (band * .78 + inner + coreEcho) * penv;
  }

  return outLight * smoothstep(1., .84, r);
}`;