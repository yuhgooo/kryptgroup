// The big screen: what it is told, and the skills that came with it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { Mind } from '../src/mind.mjs';
import bigscreen from '../src/skills/bigscreen.mjs';
import weather, { forecast, kind } from '../src/skills/weather.mjs';
import { createVault } from '../src/vault.mjs';

const box = fs.mkdtempSync(path.join(os.tmpdir(), 'buddy-big-')), v = createVault(path.join(box, 'vault'));
after(() => fs.rmSync(box, { recursive: true, force: true }));

test('the brain gets every note with its links, and no templates', () => {
  v.write('Projects/Garden', 'With [[Mia]], [[people/mia|her]] and [[Nobody]]. ![[Fence]]');
  v.write('People/Mia', 'Likes [[Garden#Beds]] and [[Mia]]');
  v.write('Notes/Fence', 'Two metres');
  const all = v.web(), at = (n) => all.findIndex((x) => x.name === n);
  assert.deepEqual(all[at('Projects/Garden')].links, [at('People/Mia')]); // once, and not the picture or the one that isn't there
  assert.deepEqual(all[at('People/Mia')].links, [at('Projects/Garden')]); // not itself
  assert.equal(all[at('Projects/Garden')].folder, 'Projects');
  assert.ok(!all.some((n) => n.name.startsWith('Templates/') || n.name === 'CLAUDE'));
  const file = v.file('Notes/Fence');
  fs.writeFileSync(file, 'Now see [[Mia]]');
  fs.utimesSync(file, new Date(), new Date(Date.now() + 5_000));
  assert.deepEqual(v.web()[at('Notes/Fence')].links, [at('People/Mia')]); // a changed note is read again
});

test('a task is ticked off and back on, and only that one', () => {
  v.write('Notes/List', '- [ ] Tea\n- [ ] Tea for two\n  - [x] Milk');
  assert.equal(v.tick('Notes/List', 'Tea', true), true);
  assert.equal(v.tick('Notes/List', 'Tea', true), false); // done already
  assert.equal(v.tick('Notes/List', 'Milk', false), true);
  assert.equal(v.read('Notes/List').trim(), '- [x] Tea\n- [ ] Tea for two\n  - [ ] Milk');
  assert.equal(v.tick('Not there', 'Tea'), false);
});

test('changing size is understood, and nothing else is taken for it', () => {
  for (const t of ['open the big screen', 'Big screen!', 'go big', 'show me the main screen']) assert.deepEqual(bigscreen.match(t), { size: 'big' }, t);
  for (const t of ['shrink', 'close the big screen', 'minimize yourself', 'go small']) assert.deepEqual(bigscreen.match(t), { size: 'small' }, t);
  for (const t of ['what is on my screen', 'which big screen should I buy', 'close notepad']) assert.equal(bigscreen.match(t), null, t);
});

test('the weather asks with the town and nothing else', async (t) => {
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    asked.push(new URL(url));
    const hour = (i) => `2026-01-01T${String(i % 24).padStart(2, '0')}:00`;
    return { ok: true, json: async () => (url.includes('geocoding')
      ? { results: [{ name: 'Paris', latitude: 48.85, longitude: 2.35, country: 'France', admin1: 'Ile-de-France' }, { name: 'Paris', latitude: 33.66, longitude: -95.55, country: 'United States', admin1: 'Texas' }] }
      : { current: { time: '2026-01-01T09:15', temperature_2m: 3.6, apparent_temperature: -.4, weather_code: 0, is_day: 1 }, hourly: { time: [...Array(24).keys()].map(hour), temperature_2m: Array(24).fill(5.2), weather_code: Array(24).fill(61), is_day: Array(24).fill(1) }, daily: { temperature_2m_max: [6.4], temperature_2m_min: [1.2] } }) };
  });
  const w = await forecast('Paris, Texas');
  assert.equal(asked[0].searchParams.get('name'), 'Paris');
  assert.equal(asked[1].searchParams.get('latitude'), '33.66');
  assert.deepEqual([w.now, w.kind, w.high, w.low, w.unit], [4, 'sun', 6, 1, '°C']);
  assert.deepEqual(w.next.map((n) => n.at), ['10:00', '13:00', '16:00', '19:00']);
  await forecast('Paris, Texas');
  assert.equal(asked.length, 2); // remembered for a while
  assert.match(await weather.run({ town: 'Paris, Texas' }, {}), /4 degrees and clear, though it feels like 0/);
  await assert.rejects(weather.run({}, { store: () => ({ get() {} }) }), /your town/);
  assert.deepEqual(weather.match('weather in Rome today'), { town: 'Rome' });
  assert.equal(weather.match('weather balloon facts'), null);
  assert.equal(kind(0, 0), 'moon');
});

test('every skill that is used is reported, with how it ended', async () => {
  const seen = [];
  const skill = { name: 'dig', description: 'd', input: { properties: { hole: { type: 'string' } } }, match: (t) => (t.startsWith('dig') ? { hole: t.slice(4) } : null), run: async ({ hole }) => { if (hole === 'deep') throw new Error('too deep'); return 'Dug.'; } };
  const mind = new Mind({ skills: [skill], client: null, used: (name, input) => { seen.push([name, input.hole]); return (out) => seen.push([out.text, Boolean(out.failed)]); } });
  await mind.ask('dig here');
  await mind.ask('dig deep').catch(() => {});
  assert.deepEqual(seen[0], ['dig', 'here']);
  assert.deepEqual(seen[1], ['Dug.', false]);
  assert.equal(seen[3][1], true);
});
