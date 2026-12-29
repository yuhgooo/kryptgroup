import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { layout } from '../src/window/brain.js';
import { ROUND } from '../src/window/pace.js';

function dist(pos, i, j) {
  const dx = pos[i * 3] - pos[j * 3];
  const dy = pos[i * 3 + 1] - pos[j * 3 + 1];
  const dz = pos[i * 3 + 2] - pos[j * 3 + 2];
  return Math.hypot(dx, dy, dz);
}

function sampleNotes() {
  const now = 1_766_900_000_000;
  const folders = ['Projects', 'Skills', 'People', 'Ideas', 'Daily'];
  const list = [];
  for (const folder of folders) {
    for (let k = 0; k < 6; k++) {
      list.push({
        name: `${folder}/Note ${k}`,
        folder,
        at: now - k * 86_400_000,
        links: [],
      });
    }
  }
  return list;
}

test('layout stays inside the unit ball and outside 0.62', () => {
  const list = sampleNotes();
  const pos = layout(list);
  assert.ok(pos instanceof Float32Array);
  assert.equal(pos.length, list.length * 3);
  for (let i = 0; i < list.length; i++) {
    const r = Math.hypot(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    assert.ok(Number.isFinite(r), `note ${i} non-finite`);
    assert.ok(r <= 1.0, `note ${i} outside unit ball: ${r}`);
    assert.ok(r >= 0.62, `note ${i} too close to center: ${r}`);
  }
});

test('layout handles empty and minimal inputs', () => {
  const empty = layout([]);
  assert.ok(empty instanceof Float32Array);
  assert.equal(empty.length, 0);
  const one = layout([{ name: 'Home', folder: '', at: 0, links: [] }]);
  assert.equal(one.length, 3);
  const r = Math.hypot(one[0], one[1], one[2]);
  assert.ok(r >= 0.62 && r <= 1.0);
});

test('layout is deterministic: same notes give the exact same coordinates', () => {
  const list = sampleNotes();
  const a = layout(list);
  const b = layout(list);
  assert.deepEqual(a, b);
});

test('notes of one folder sit nearer to each other than to other folders', () => {
  const list = sampleNotes();
  const pos = layout(list);
  let sameSum = 0, sameN = 0, diffSum = 0, diffN = 0;
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const d = dist(pos, i, j);
      if (list[i].folder === list[j].folder) {
        sameSum += d;
        sameN++;
      } else {
        diffSum += d;
        diffN++;
      }
    }
  }
  const sameAvg = sameSum / sameN;
  const diffAvg = diffSum / diffN;
  assert.ok(sameAvg < diffAvg * 0.6, `same folder avg ${sameAvg.toFixed(3)} not clearly nearer than diff ${diffAvg.toFixed(3)}`);
});

test('a changed list keeps old note places unchanged', () => {
  const list = sampleNotes();
  const before = layout(list);
  const changed = [
    list[12],
    { name: 'Projects/Brand New', folder: 'Projects', at: 1_766_900_000_000, links: [0] },
    list[0],
    list[7],
    { name: 'Archive/Old Stuff', folder: 'Archive', at: 1_700_000_000_000, links: [] },
    ...list.slice(20),
  ];
  const after = layout(changed);
  for (const [oldIdx, newIdx] of [[12, 0], [0, 2], [7, 3], [20, 5], [25, 10]]) {
    assert.equal(after[newIdx * 3], before[oldIdx * 3], `${changed[newIdx].name} x moved`);
    assert.equal(after[newIdx * 3 + 1], before[oldIdx * 3 + 1], `${changed[newIdx].name} y moved`);
    assert.equal(after[newIdx * 3 + 2], before[oldIdx * 3 + 2], `${changed[newIdx].name} z moved`);
  }
});

test('brain shaders wrap time safely with even()/swing() and avoid innerHTML', () => {
  const src = fs.readFileSync(new URL('../src/window/brain.js', import.meta.url), 'utf8');
  assert.ok(!/\.innerHTML\b/.test(src), 'must not use innerHTML');
  assert.match(src, /textContent\s*=/);
  assert.match(src, /uTime\s*%\s*ROUND|time\s*%\s*ROUND/);
  assert.match(src, /uPulse\s*%\s*ROUND|pulse\s*%\s*ROUND/);
  assert.match(src, /swing\(uTime,/);
  assert.match(src, /uPulse \* even\(/);
  assert.ok(ROUND >= 100);
});

test('read/write stays gold, use fades in ~4s with <=1.6x size, and labels avoid stars/labels/orb', () => {
  const src = fs.readFileSync(new URL('../src/window/brain.js', import.meta.url), 'utf8');
  assert.match(src, /const USE_TIME = 4\.0;/);
  assert.match(src, /const FIT_SCALE = 0\.90;/);
  assert.match(src, /clamp\(1\.0 \+ state\.x \* 0\.52 \+ state\.y \* 0\.34 \+ uLevel \* 0\.06, 1\.0, 1\.6\)/);
  assert.match(src, /const READ_GOLD = \[1\.00, 0\.80, 0\.44\]/);
  assert.match(src, /const WRITE_AMBER = \[1\.00, 0\.54, 0\.09\]/);
  assert.match(src, /rectHitsCircle/);
  assert.match(src, /sideAge >= 1\.0/);
  assert.match(src, /keepGold/);
});
