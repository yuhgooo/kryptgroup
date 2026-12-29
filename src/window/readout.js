// The instrument readout around the orb while it wakes up: ticks, brackets and small lettering.

const TAU = Math.PI * 2;
const CX = 240;
const CY = 240;
const MAX_R = 236;

// Palette: gold, bright white-gold highlight, and warmer dim gold for soft glow.
const MAIN = (a) => `rgba(255,190,90,${a.toFixed(3)})`;
const HIGH = (a) => `rgba(255,236,200,${a.toFixed(3)})`;
const DIM = (a) => `rgba(255,150,40,${a.toFixed(3)})`;

// Bottom cradle left open for the status word and counter (canvas angles, 90 deg is down).
const CRADLE_HALF = 36 * Math.PI / 180;
const DIAL_START = Math.PI / 2 + CRADLE_HALF;
const DIAL_SPAN = TAU - CRADLE_HALF * 2;

const WORDS = [
  ['CORE', 0.42, 1.20],
  ['MEMORY', 1.20, 2.00],
  ['VOICE', 2.00, 2.78],
  ['SENSES', 2.78, 3.50],
  ['ONLINE', 3.50, 4.62],
];
const GLYPHS = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789';
const FONT = '600 19px "Bahnschrift", "Segoe UI", sans-serif';

const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const span = (t, a, b) => clamp((t - a) / (b - a));
const smooth = (x) => x * x * (3 - 2 * x);
const easeOut = (x) => 1 - (1 - x) ** 3;
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const easeOutBack = (x) => {
  const c1 = 1.35;
  const c3 = c1 + 1;
  return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2;
};

// Deterministic hash for decode flicker.
function hash(n) {
  let x = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

// Wide faint stroke underneath a thin bright stroke gives a soft glow without shadowBlur.
function glowStroke(ctx, drawPath, width, alpha, color = MAIN, glowScale = 2.6, glowAlpha = 0.24) {
  if (alpha <= 0.004) return;
  ctx.beginPath();
  drawPath();
  ctx.lineWidth = width * glowScale;
  ctx.strokeStyle = (color === HIGH ? MAIN : DIM)(alpha * glowAlpha);
  ctx.stroke();
  ctx.lineWidth = width;
  ctx.strokeStyle = color(alpha);
  ctx.stroke();
}

function drawArc(ctx, r, a0, a1, width, alpha, color = MAIN, glowScale = 2.6, glowAlpha = 0.24) {
  if (alpha <= 0.004 || Math.abs(a1 - a0) < 0.002) return;
  glowStroke(ctx, () => ctx.arc(CX, CY, r, a0, a1, a1 < a0), width, alpha, color, glowScale, glowAlpha);
}

// Small diamond pip centred at polar angle a, radius r.
function drawDiamond(ctx, r, a, size, alpha, color = HIGH) {
  if (alpha <= 0.004) return;
  const x = CX + Math.cos(a) * r;
  const y = CY + Math.sin(a) * r;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a + Math.PI / 4);
  ctx.fillStyle = DIM(alpha * 0.30);
  const g = size * 1.9;
  ctx.fillRect(-g / 2, -g / 2, g, g);
  ctx.fillStyle = color(alpha);
  ctx.fillRect(-size / 2, -size / 2, size, size);
  ctx.restore();
}

// Centre crosshair: open middle so the orb's core stays clear, fades once acquisition finishes.
function drawCrosshair(ctx, t) {
  if (t > 1.25) return;
  const enter = easeOut(span(t, 0.02, 0.38));
  const leave = 1 - smooth(span(t, 0.72, 1.18));
  const alpha = enter * leave;
  if (alpha <= 0.004) return;

  const spin = (1 - easeOut(span(t, 0.04, 0.56))) * 0.36;
  const inner = 12 + (1 - enter) * 14;
  const outer = inner + 14 * enter;
  const ringR = 30 + (1 - enter) * 18;

  ctx.save();
  ctx.translate(CX, CY);
  ctx.rotate(spin);

  glowStroke(ctx, () => {
    for (let i = 0; i < 4; i++) {
      const a = i * (Math.PI / 2);
      ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
      ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
    }
  }, 1.9, alpha * 0.90, HIGH, 2.6, 0.28);

  // Subtle broken inner reticle circle.
  for (let i = 0; i < 4; i++) {
    const a0 = i * (Math.PI / 2) + 0.32;
    const a1 = a0 + Math.PI / 2 - 0.64;
    glowStroke(ctx, () => ctx.arc(0, 0, ringR, a0, a1), 1.5, alpha * 0.55, MAIN, 2.4, 0.22);
  }
  ctx.restore();
}

// Four diagonal L-brackets fly in from outside to lock the orb, then hand off cleanly to corner notches.
function drawBrackets(ctx, t, lockPulse) {
  const enter = span(t, 0.0, 0.56);
  if (enter <= 0) return;

  // Phase 1: crisp angled L-brackets closing in cleanly outside the tick ring (r = 221..234), then fading out.
  const handoff = smooth(span(t, 0.72, 1.04));
  if (handoff < 1) {
    const settle = easeOutBack(enter);
    const fadeIn = smooth(span(t, 0.0, 0.20));
    const alpha = fadeIn * (1 - handoff);
    if (alpha > 0.004) {
      const cornerR = 262 + (230 - 262) * settle + 4 * handoff;
      const arm = 18 - 4 * handoff;
      const d = Math.min(cornerR, MAX_R + 26) / Math.SQRT2;
      ctx.save();
      ctx.translate(CX, CY);
      glowStroke(ctx, () => {
        for (let i = 0; i < 4; i++) {
          const sx = i === 0 || i === 3 ? 1 : -1;
          const sy = i < 2 ? 1 : -1;
          const cx = sx * d;
          const cy = sy * d;
          ctx.moveTo(cx - sx * arm, cy);
          ctx.lineTo(cx, cy);
          ctx.lineTo(cx, cy - sy * arm);
        }
      }, 2.2, alpha * 0.84, MAIN, 2.6, 0.26);

      // Subtle inner corner tick right next to the vertex while flying in.
      const innerD = (Math.min(cornerR, MAX_R + 26) - 6) / Math.SQRT2;
      if (cornerR < MAX_R - 2) {
        glowStroke(ctx, () => {
          for (let i = 0; i < 4; i++) {
            const sx = i === 0 || i === 3 ? 1 : -1;
            const sy = i < 2 ? 1 : -1;
            ctx.moveTo(sx * (innerD - 5), sy * innerD);
            ctx.lineTo(sx * innerD, sy * innerD);
            ctx.lineTo(sx * innerD, sy * (innerD - 5));
          }
        }, 1.5, alpha * 0.42, HIGH, 2.2, 0.18);
      }
      ctx.restore();
    }
  }

  // Phase 2: clean diagonal lock notches on the outer edge (never crossing the ticks or arcs).
  const notchIn = smooth(span(t, 0.96, 1.34));
  const notchOut = 1 - smooth(span(t, 4.38, 4.92));
  const notchAlpha = notchIn * notchOut * (0.56 + 0.40 * lockPulse);
  if (notchAlpha > 0.004) {
    const rN = 230 + smooth(span(t, 4.38, 4.92)) * 2 - lockPulse * 1.5;
    const halfArc = 0.095;
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + i * (Math.PI / 2);
      drawArc(ctx, rN, a - halfArc, a + halfArc, 2.6, notchAlpha, lockPulse > 0.2 ? HIGH : MAIN, 2.4, 0.24);
      glowStroke(ctx, () => {
        ctx.moveTo(CX + Math.cos(a) * (rN - 4.5), CY + Math.sin(a) * (rN - 4.5));
        ctx.lineTo(CX + Math.cos(a) * (rN - 1.0), CY + Math.sin(a) * (rN - 1.0));
      }, 1.5, notchAlpha * 0.85, HIGH, 2.0, 0.18);
    }
  }
}

// Single delicate horizontal scan line clipped strictly inside the orb dial, ending above the text cradle.
function drawScanLine(ctx, t) {
  const p = span(t, 0.80, 2.12);
  if (p <= 0 || p >= 1) return;

  const y = CY - 184 + 356 * easeInOut(p);
  const dy = y - CY;
  const clipR = 198;
  if (Math.abs(dy) >= clipR) return;

  const halfW = Math.sqrt(clipR * clipR - dy * dy);
  const fade = smooth(span(p, 0, 0.18)) * (1 - smooth(span(p, 0.80, 1)));
  if (fade <= 0.004) return;

  ctx.save();
  ctx.beginPath();
  ctx.arc(CX, CY, clipR, 0, TAU);
  ctx.clip();

  // Whisper-faint trailing band above the line so the orb stays unobstructed.
  const bandH = 28;
  const grad = ctx.createLinearGradient(0, y - bandH, 0, y);
  grad.addColorStop(0, DIM(0));
  grad.addColorStop(1, MAIN(0.044 * fade));
  ctx.fillStyle = grad;
  ctx.fillRect(CX - halfW, y - bandH, halfW * 2, bandH);

  // Fine horizontal scan beam tapered softly at both ends.
  const lineGrad = ctx.createLinearGradient(CX - halfW, 0, CX + halfW, 0);
  lineGrad.addColorStop(0, MAIN(0.06 * fade));
  lineGrad.addColorStop(0.18, MAIN(0.52 * fade));
  lineGrad.addColorStop(0.5, HIGH(0.60 * fade));
  lineGrad.addColorStop(0.82, MAIN(0.52 * fade));
  lineGrad.addColorStop(1, MAIN(0.06 * fade));

  const glowGrad = ctx.createLinearGradient(CX - halfW, 0, CX + halfW, 0);
  glowGrad.addColorStop(0, DIM(0));
  glowGrad.addColorStop(0.25, DIM(0.16 * fade));
  glowGrad.addColorStop(0.5, MAIN(0.20 * fade));
  glowGrad.addColorStop(0.75, DIM(0.16 * fade));
  glowGrad.addColorStop(1, DIM(0));

  ctx.beginPath();
  ctx.moveTo(CX - halfW, y);
  ctx.lineTo(CX + halfW, y);
  ctx.lineWidth = 4.4;
  ctx.strokeStyle = glowGrad;
  ctx.stroke();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = lineGrad;
  ctx.stroke();
  ctx.restore();

  // Tiny paired caliper marks sliding along the rim.
  glowStroke(ctx, () => {
    ctx.moveTo(CX - halfW - 6, y);
    ctx.lineTo(CX - halfW + 4, y);
    ctx.moveTo(CX + halfW - 4, y);
    ctx.lineTo(CX + halfW + 6, y);
  }, 1.8, 0.70 * fade, HIGH, 2.2, 0.22);
}

// Loading tick ring: 60 crisp ticks sitting cleanly outside the orb's outer gauge (r = 208..217).
function drawTickRing(ctx, t, progress, lockPulse) {
  const dialIn = smooth(span(t, 0.36, 0.80));
  if (dialIn <= 0.004) return;

  const exitSweep = span(t, 4.26, 4.86);
  const count = 60;
  const headIdx = progress * count;
  const rInner = 208;

  // End-caps framing the open bottom cradle fade out with the start and end of the exit sweep.
  const leftCapOut = exitSweep > 0 ? 1 - smooth(clamp(exitSweep / 0.26)) : 1;
  const rightCapOut = exitSweep > 0 ? 1 - smooth(clamp((exitSweep - 0.76) / 0.24)) : 1;
  const drawCap = (a, out) => {
    const f = dialIn * out;
    if (f <= 0.004) return;
    glowStroke(ctx, () => {
      ctx.moveTo(CX + Math.cos(a) * (rInner - 2), CY + Math.sin(a) * (rInner - 2));
      ctx.lineTo(CX + Math.cos(a) * (rInner + 10.5), CY + Math.sin(a) * (rInner + 10.5));
    }, 2.2, f * (0.72 + 0.24 * lockPulse), HIGH, 2.4, 0.26);
  };
  drawCap(DIAL_START, leftCapOut);
  drawCap(DIAL_START + DIAL_SPAN, rightCapOut);

  const baseTicks = [];
  const litMinor = [];
  const litMajor = [];
  const hotTicks = [];

  for (let i = 0; i <= count; i++) {
    const u = i / count;
    const outFade = exitSweep > 0 ? 1 - smooth(clamp((exitSweep - u * 0.78) / 0.22)) : 1;
    if (outFade <= 0.01) continue;

    const a = DIAL_START + u * DIAL_SPAN;
    const major = i % 5 === 0;
    const mid = !major && i % 2 === 0;
    const len = major ? 9.5 : mid ? 6.2 : 4.2;
    const x0 = CX + Math.cos(a) * rInner;
    const y0 = CY + Math.sin(a) * rInner;
    const x1 = CX + Math.cos(a) * (rInner + len);
    const y1 = CY + Math.sin(a) * (rInner + len);
    const seg = { x0, y0, x1, y1, major, outFade };

    if (i <= headIdx) {
      const dist = headIdx - i;
      if (progress < 0.999 && dist < 4.5) {
        seg.heat = 1 - dist / 4.5;
        hotTicks.push(seg);
      } else if (major) litMajor.push(seg);
      else litMinor.push(seg);
    } else {
      baseTicks.push(seg);
    }
  }

  // Faint unlit dial bed.
  if (baseTicks.length && exitSweep < 0.95) {
    ctx.beginPath();
    for (const s of baseTicks) { ctx.moveTo(s.x0, s.y0); ctx.lineTo(s.x1, s.y1); }
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = MAIN(0.14 * dialIn * (1 - smooth(span(t, 4.22, 4.58))));
    ctx.stroke();
  }

  // Lit ticks (batched when steady, per-tick fade only during the exit sweep).
  const drawLitGroup = (list, w, baseA) => {
    if (!list.length) return;
    const col = lockPulse > 0.35 ? HIGH : MAIN;
    const boost = baseA + (1 - baseA) * 0.45 * lockPulse;
    if (exitSweep <= 0) {
      glowStroke(ctx, () => {
        for (const s of list) { ctx.moveTo(s.x0, s.y0); ctx.lineTo(s.x1, s.y1); }
      }, w, boost, col, 2.4, 0.22);
      return;
    }
    for (const s of list) {
      const a = baseA * s.outFade;
      if (a <= 0.01) continue;
      ctx.beginPath();
      ctx.moveTo(s.x0, s.y0);
      ctx.lineTo(s.x1, s.y1);
      ctx.lineWidth = w * 2.4;
      ctx.strokeStyle = DIM(a * 0.22);
      ctx.stroke();
      ctx.lineWidth = w;
      ctx.strokeStyle = MAIN(a);
      ctx.stroke();
    }
  };
  drawLitGroup(litMinor, 1.6, 0.56);
  drawLitGroup(litMajor, 2.3, 0.78);

  // Hot leading head ticks.
  for (const s of hotTicks) {
    const a = (0.70 + 0.30 * s.heat) * s.outFade;
    glowStroke(ctx, () => {
      ctx.moveTo(s.x0, s.y0);
      ctx.lineTo(s.x1, s.y1);
    }, s.major ? 2.6 : 2.0, a, HIGH, 2.6, 0.30);
  }

  // Moving diamond pip right outside the active tick head.
  if (progress > 0.01 && progress < 1 && t > 0.45 && t < 3.64) {
    const ha = DIAL_START + progress * DIAL_SPAN;
    const pipFade = smooth(span(t, 0.45, 0.62)) * (1 - smooth(span(t, 3.48, 3.64)));
    drawDiamond(ctx, rInner + 14.5, ha, 4.0, pipFade * 0.92, HIGH);
  }
}

// Counter-sweeping arcs, sharp segmented blocks, and outer compass rail (r = 223 and r = 230).
function drawSweepArcs(ctx, t, lockPulse) {
  const arrive = span(t, 0.42, 3.62);
  const exit = span(t, 4.32, 4.94);
  if (arrive <= 0 || exit >= 1) return;

  const leave = smooth(exit);
  const kept = 1 - leave;
  const spinSlow = (1 - easeOut(span(t, 0.42, 3.60))) * 1.1;

  // Band 2 (r = 224): two symmetric sweeping arcs along the left and right flanks.
  const b2In = easeOut(span(t, 0.48, 1.90));
  const b2Span = 1.06 * b2In * kept;
  const b2Alpha = (0.52 + 0.34 * lockPulse) * smooth(span(t, 0.48, 0.74)) * kept;
  if (b2Span > 0.02) {
    const rStart = -0.52 - spinSlow * 0.5;
    drawArc(ctx, 223, rStart, rStart + b2Span, 1.7, b2Alpha, lockPulse > 0.3 ? HIGH : MAIN, 2.4, 0.22);
    const lStart = Math.PI + 0.52 + spinSlow * 0.5;
    drawArc(ctx, 223, lStart, lStart - b2Span, 1.7, b2Alpha, lockPulse > 0.3 ? HIGH : MAIN, 2.4, 0.22);
  }

  // Band 2 sharp rectangular segment blocks gliding across the crown.
  const segIn = smooth(span(t, 0.92, 1.42)) * kept;
  if (segIn > 0.01) {
    const drift = (t - 0.92) * 0.24 * (1 - smooth(span(t, 3.1, 3.6))) - 0.06 * leave;
    const baseA = -Math.PI / 2 - 0.275 + Math.sin(drift * 1.4) * 0.14;
    for (let i = 0; i < 4; i++) {
      const a0 = baseA + i * 0.145;
      const hot = i === 3;
      drawArc(ctx, 223, a0, a0 + 0.095, 2.8, segIn * (hot ? 0.78 : 0.44 + 0.22 * lockPulse), hot ? HIGH : MAIN, 2.1, 0.20);
    }

    // Small crisp anchor dashes just outside the bottom text cradle.
    const sideL = Math.PI / 2 + CRADLE_HALF + 0.09;
    const sideR = Math.PI / 2 - CRADLE_HALF - 0.09;
    drawArc(ctx, 223, sideL, sideL + 0.12 * segIn, 2.0, segIn * 0.56, MAIN, 2.1, 0.2);
    drawArc(ctx, 223, sideR, sideR - 0.12 * segIn, 2.0, segIn * 0.56, MAIN, 2.1, 0.2);
  }

  // Band 3 (r = 230): sparse outer compass rail kept inside cardinal windows clear of the 45 deg notches.
  const b3In = easeOut(span(t, 0.68, 2.40));
  const b3Alpha = (0.42 + 0.30 * lockPulse) * smooth(span(t, 0.68, 1.05)) * kept;
  if (b3In > 0.02 && b3Alpha > 0.004) {
    const drift = (1 - easeOut(span(t, 0.68, 3.55))) * -0.14;
    const sectors = [
      [-Math.PI / 2 - 0.46, 0.92],
      [-0.42, 0.84],
      [Math.PI - 0.42, 0.84],
    ];
    for (const [start, full] of sectors) {
      const len = full * b3In * kept;
      if (len > 0.02) drawArc(ctx, 230, start + drift, start + drift + len, 1.5, b3Alpha, MAIN, 2.2, 0.18);
    }

    // Apex diamond at 12 o'clock on the outer rail.
    const topAlpha = smooth(span(t, 1.05, 1.55)) * kept * (0.68 + 0.28 * lockPulse);
    drawDiamond(ctx, 230, -Math.PI / 2, 3.6, topAlpha, HIGH);
  }

  // Subtle horizontal cardinal index ticks at 3 and 9 o'clock as the rings lock in.
  const cardIn = smooth(span(t, 2.85, 3.52)) * kept;
  if (cardIn > 0.01) {
    const slide = (1 - cardIn) * 6;
    glowStroke(ctx, () => {
      ctx.moveTo(CX - 204 - slide, CY);
      ctx.lineTo(CX - 196 - slide, CY);
      ctx.moveTo(CX + 196 + slide, CY);
      ctx.lineTo(CX + 204 + slide, CY);
    }, 1.8, cardIn * (0.52 + 0.40 * lockPulse), HIGH, 2.2, 0.24);
  }

  // Subtle expanding confirmation ring right at the lock beat (3.58 - 4.18 s).
  const pulse = span(t, 3.58, 4.18);
  if (pulse > 0 && pulse < 1) {
    const pr = 205 + 28 * easeOut(pulse);
    const pa = (1 - smooth(pulse)) * 0.36;
    drawArc(ctx, pr, 0, TAU, 1.5, pa, HIGH, 2.2, 0.22);
  }
}

// Resolve text letters from flickering glyphs left-to-right, and dissolve out the same way.
function decodeWord(word, t, start, end, seed, resolveDur = 0.20, leaveDur = 0.14, blankOut = false) {
  const enter = span(t, start, start + resolveDur);
  const leave = leaveDur > 0 ? span(t, end - leaveDur, end) : 0;
  const step = Math.floor(t * 18);
  let out = '';
  for (let i = 0; i < word.length; i++) {
    const threshold = (i + 0.5) / word.length;
    if (leave > 0 && threshold < leave * 1.15) {
      const fade = hash(seed + i * 31 + step * 7);
      out += blankOut && fade < leave * 0.85 ? ' ' : GLYPHS[Math.floor(hash(seed + i * 17 + step * 13) * GLYPHS.length)];
    } else if (enter < threshold) {
      out += GLYPHS[Math.floor(hash(seed + i * 19 + step * 11) * GLYPHS.length)];
    } else {
      out += word[i];
    }
  }
  return out;
}

// Draws one string curved gently along the bottom of the circle, reading left to right upright.
function drawCurvedText(ctx, text, r, startAngle, angleStep, font, color, glowColor, alpha) {
  if (alpha <= 0.004 || !text) return;
  ctx.save();
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === ' ') continue;
    const a = startAngle - i * angleStep;
    ctx.save();
    ctx.translate(CX + Math.cos(a) * r, CY + Math.sin(a) * r);
    ctx.rotate(a - Math.PI / 2);
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = glowColor(alpha * 0.22);
    ctx.strokeText(ch, 0, 0);
    ctx.fillStyle = color(alpha);
    ctx.fillText(ch, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

// Status word + counting number 00..100 centred mathematically around a fixed separator dot.
function drawReadoutText(ctx, t, progress, lockPulse) {
  if (t < 0.40 || t > 4.65) return;

  let active = null;
  let activeIdx = 0;
  for (let i = 0; i < WORDS.length; i++) {
    const [word, s, e] = WORDS[i];
    if (t >= s && t < e) {
      active = [word, s, e];
      activeIdx = i;
      break;
    }
  }

  const rText = 217;
  const wordStep = 0.068;
  const numStep = 0.058;
  const dotAngle = Math.PI / 2 - 0.115;
  const numVal = Math.round(progress * 100);
  const numText = numVal >= 100 ? '100' : String(numVal).padStart(2, '0');
  const numFade = smooth(span(t, 0.42, 0.65)) * (1 - smooth(span(t, 4.28, 4.62)));

  if (active) {
    const [word, s, e] = active;
    const isFirst = activeIdx === 0;
    const isOnline = word === 'ONLINE';
    const fadeIn = isFirst ? smooth(span(t, s, s + 0.12)) : 1;
    const fadeOut = isOnline ? 1 - smooth(span(t, e - 0.24, e)) : 1;
    const wAlpha = fadeIn * fadeOut;
    const shown = decodeWord(word, t, s, e, (activeIdx + 1) * 97, isOnline ? 0.16 : 0.18, isOnline ? 0.22 : 0.12, isOnline);
    const wordStart = dotAngle + 0.08 + (word.length - 1) * wordStep;
    const col = isOnline ? HIGH : MAIN;
    const bright = isOnline ? Math.min(1, 0.88 + 0.12 * lockPulse) : 0.90;
    drawCurvedText(ctx, shown, rText, wordStart, wordStep, FONT, col, DIM, wAlpha * bright);
  }

  if (numFade > 0.004) {
    drawDiamond(ctx, rText, dotAngle, 3.0, numFade * (0.68 + 0.28 * lockPulse), HIGH);
    const numStart = dotAngle - 0.075;
    const numShown = t > 4.34 ? decodeWord(numText, t, 0, 4.62, 709, 0.01, 0.28, true) : numText;
    drawCurvedText(ctx, numShown, rText, numStart, numStep, FONT, lockPulse > 0.28 ? HIGH : MAIN, DIM, numFade * (0.86 + 0.14 * lockPulse));
  }
}

// Draws one moment on a square 2D canvas that lies over the orb. Nothing is left of it when seconds reaches total.
export function readout(ctx, seconds, total) {
  if (!total || seconds <= 0 || seconds >= total) return;

  // Normalise to a 5-second timeline so timings stay right if total changes.
  const t = seconds * (5 / total);
  // Mostly linear with gentle ends so the count paces evenly across CORE..SENSES.
  const rawP = span(t, 0.45, 3.56);
  const progress = rawP * 0.65 + smooth(rawP) * 0.35;
  const lockPulse = Math.exp(-(((t - 3.68) / 0.18) ** 2));

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';

  drawCrosshair(ctx, t);
  drawScanLine(ctx, t);
  drawTickRing(ctx, t, progress, lockPulse);
  drawSweepArcs(ctx, t, lockPulse);
  drawBrackets(ctx, t, lockPulse);
  drawReadoutText(ctx, t, progress, lockPulse);

  ctx.restore();
}
