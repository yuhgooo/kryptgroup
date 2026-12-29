import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { life, living } from '../src/window/life.js';
import { readout } from '../src/window/readout.js';
import { ARRIVE, FLARE, WAKE } from '../src/window/wake.js';

const MOODS = ['idle', 'listening', 'thinking', 'talking', 'happy', 'alarm', 'sleepy'];

function steady(a, b, what) {
  assert.ok(Math.abs(a.size - b.size) < .01, `${what}: size jumped`);
  assert.ok(Math.abs(a.light - b.light) < .07, `${what}: light jumped`);
  a.glance.forEach((v, i) => assert.ok(Math.abs(v - b.glance[i]) < .12, `${what}: it looked away in one frame`));
}

test('the orb breathes and looks around within limits, also after a day', () => {
  for (const mood of MOODS) for (const start of [0, 100_000]) {
    let last = null;
    for (let i = 0; i < 60 * 60; i++) {
      const now = life(start + i / 60, { mood, level: .5 + .5 * Math.sin(i / 35) });
      assert.ok(now.size >= .96 && now.size <= 1.05 && now.light >= .8 && now.light <= 1.3, mood);
      assert.ok(now.glance.every((v) => Math.abs(v) <= .35), mood);
      if (last) steady(now, last, mood);
      last = now;
    }
  }
});

test('a change of mood never makes the orb jump, and lets a surge finish', () => {
  const live = living();
  let last = live(0), surges = 0;
  for (let i = 1; i < 60 * 300; i++) {
    const mood = MOODS[Math.floor(i / 47) % MOODS.length], now = live(1 / 60, { mood });
    steady(now, last, `at ${(i / 60).toFixed(2)} s, ${mood}`);
    if (now.surge[0] !== last.surge[0]) { surges++; assert.ok(last.surge[3] > 1.13, 'a surge was cut off'); }
    last = now;
  }
  assert.ok(surges > 20, `only ${surges} surges`);
});

test('the start-up readout is there while it wakes, and leaves nothing behind', () => {
  let drawn = 0, open = 0;
  const pen = new Proxy({}, {
    get: (t, k) => t[k] ?? ((...given) => {
      if (k === 'save') open++;
      if (k === 'restore') open--;
      if (/^(stroke|fill)/.test(k)) drawn++;
      for (const v of given) if (typeof v === 'number') assert.ok(Number.isFinite(v), `${k} got ${v}`);
      return { addColorStop() {} };
    }),
    set: (t, k, v) => { t[k] = v; return true; },
  });
  const at = (s) => { drawn = 0; readout(pen, s, WAKE); assert.equal(open, 0); return drawn; };
  for (let s = .1; s < WAKE - .1; s += .05) assert.ok(at(s) > 0, `nothing at ${s.toFixed(2)} s`);
  for (const s of [0, WAKE, WAKE + 1]) assert.equal(at(s), 0);
});

test('once awake, the choreography leaves every stroke alone', () => {
  assert.match(ARRIVE, /vec3 arrive\([^)]*\) \{\s*if \(waking >= wk_END\) return p;/);
  assert.match(ARRIVE, /float arriving\([^)]*\) \{\s*if \(waking >= wk_END\) return 1\.;/);
  assert.match(FLARE, /float core\([^)]*\) \{\s*if \(waking >= wk_END\) return 1\.;/);
  assert.match(FLARE, /float flare\([^)]*\) \{\s*if \(waking >= wk_END \|\| waking <= 0\.\) return 0\.;/);
});

test('it keeps still for people who turned animations off, unless they choose otherwise', () => {
  const read = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
  assert.match(read('main.mjs'), /motion: 'auto'/);
  assert.match(read('window/buddy.js'), /less\.matches && settings\.motion !== 'full'/);
  assert.match(read('window/style.css'), /\[data-calm\] \*/);
});
