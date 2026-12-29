import test from 'node:test';
import assert from 'node:assert/strict';
import { glide, pace, ROUND } from '../src/window/pace.js';
import { LIFE } from '../src/window/life.js';
import { NERVES } from '../src/window/nerves.js';

// When it draws on a screen with so many refreshes a second. slow: how long the computer takes for each.
function drawn(hertz, rate, seconds = 5, slow = () => 0) {
  const due = pace(), at = [];
  due.from(0);
  for (let i = 1, t = 0; t < seconds * 1000; i++) {
    t = Math.max(i * 1000 / hertz, t + slow(t));
    if (due(t + Math.sin(i * 7) * .25, rate)) at.push(t);
  }
  return at.slice(Math.floor(at.length / 2)).map((v, i, all) => (i ? v - all[i - 1] : 0)).slice(1);
}

test('pictures are evenly spaced on every screen', () => {
  for (const hertz of [60, 75, 120, 144, 165, 240]) for (const rate of [30, 60, 120]) {
    const gaps = drawn(hertz, rate), often = 1000 * gaps.length / gaps.reduce((a, b) => a + b, 0);
    assert.ok(Math.max(...gaps) - Math.min(...gaps) < 1, `${rate} a second on ${hertz} Hz: ${Math.min(...gaps)} to ${Math.max(...gaps)} ms`);
    assert.ok(often > Math.min(rate, hertz) * .7 && often < rate * 1.4, `${often} instead of ${rate} a second on ${hertz} Hz`);
  }
});

test('it steps back when the computer cannot keep up, and returns', () => {
  const due = pace();
  let t = 0, i = 0, busy = 0;
  due.from(0);
  const run = (seconds, late) => { let n = 0; for (const end = t + seconds * 1000; t < end;) { i++; t += late && i % 2 ? 18 : 1000 / 240; if (due(t, 120)) n++; } return n / seconds; };
  assert.ok(run(3, false) > 110);
  busy = run(6, true);
  assert.ok(run(3, false) < 70, 'it did not step back');
  run(15, false);
  assert.ok(run(3, false) > 110, `it did not return (${busy})`);
});

test('gliding never jumps or overshoots, whatever a frame takes', () => {
  for (const frame of [1 / 240, 1 / 60, .1]) {
    const v = { at: 0, go: 0 };
    let last = 0, first = 0;
    for (let s = 0; s < 2; s += frame) { const now = glide(v, 1, 7, frame); first ||= now; assert.ok(now >= last - 1e-9 && now <= 1 + 1e-9); last = now; }
    assert.ok(last > .99);
    if (frame < .02) assert.ok(first < .01, 'it set off with a jerk');
  }
});

// Every use of time has to go through even() or swing(), or everything jumps when time starts again after ROUND.
test('nothing in the shaders jumps when time starts again', () => {
  for (const code of [LIFE, NERVES]) for (const line of code.split('\n')) {
    if (/\btime\b/.test(line) && !/^\s*\/\//.test(line)) assert.match(line, /float time|swing\(time,|time \* even\(/, line);
  }
  assert.ok(ROUND > 100 && ROUND < 5_000);
});
