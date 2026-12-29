import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import { MOODS, PER_STROKE, SHELLS, strokes } from '../src/window/orb.js';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('the hologram', () => {
  it('is the same shape every time, inside its ball, with every shell in use', () => {
    const s = strokes(), used = new Set();
    assert.deepEqual(s, strokes());
    assert.equal(s.length % PER_STROKE, 0);
    assert.ok(s.length / PER_STROKE < 25_000, 'too many strokes to draw on a small computer');
    for (let i = 0; i < s.length; i += PER_STROKE) {
      const [ax, ay, az, bx, by, bz, width, light, shell] = s.subarray(i, i + PER_STROKE);
      assert.ok(Math.max(Math.hypot(ax, ay, az), Math.hypot(bx, by, bz)) < 1.12, `stroke ${i / PER_STROKE} sticks out`);
      assert.ok(width > 0 && light >= 0);
      used.add(shell);
    }
    assert.equal(used.size, SHELLS.length);
  });

  it('knows every mood the buddy can be in', () => {
    const moods = new Set([...read('src/window/buddy.js').matchAll(/\bmood\('(\w+)'/g)].map((m) => m[1]).concat('idle', 'sleepy', 'talking'));
    for (const m of moods) assert.ok(MOODS[m], `no look for ${m}`);
  });
});

describe("the vault's look", () => {
  it('has every picture Home shows, and the snippet switched on', () => {
    const shown = [...read('vault/Home.md').matchAll(/!\[\[([^\]|]+)/g)].map((m) => m[1]);
    assert.equal(shown.length, 5);
    for (const f of shown) assert.ok(fs.existsSync(new URL(`../vault/Attachments/${f}`, import.meta.url)), `${f} is missing`);
    assert.deepEqual(JSON.parse(read('vault/.obsidian/appearance.json')).enabledCssSnippets, ['jarvis']);
  });
});
