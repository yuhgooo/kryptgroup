import Anthropic from '@anthropic-ai/sdk';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Mind } from '../src/mind.mjs';
import { scrub, secret } from '../src/secrets.mjs';
import { loadSkills } from '../src/skills.mjs';
import { theirWords } from '../src/skills/remember.mjs';
import { store } from '../src/store.mjs';
import { createVault } from '../src/vault.mjs';
import { fakeClaude } from './fake-claude.mjs';

const { skills } = await loadSkills(fileURLToPath(new URL('../src/skills', import.meta.url)));
const remember = skills.find((s) => s.name === 'remember');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

let n = 0;
function setup() {
  const v = createVault(path.join(tmp, String(n++))), box = store(path.join(tmp, `${n}.json`)), noted = [];
  return { v, box, noted, ctx: { vault: () => v, store: () => box, noted: (text, undo) => noted.push({ text, undo }) } };
}
async function mindWith(replies, ctx, more = {}) {
  const claude = await fakeClaude(replies);
  after(claude.close);
  return { claude, mind: new Mind({ skills, client: new Anthropic({ apiKey: 'test', baseURL: claude.url, maxRetries: 0 }), model: 'claude-opus-5-6', context: ctx, ...more }) };
}
const textOf = (m) => (typeof m.content === 'string' ? m.content : m.content.map((c) => c.text ?? '').join(''));

describe('learning by itself', () => {
  it('saves what they said without asking, says so, and can take it back', async () => {
    const { v, ctx, noted } = setup(), asked = [];
    const { mind } = await mindWith([{ tool: 'remember', input: { action: 'add', fact: "Sister Anna's birthday is 4 March" } }, 'Lovely.'], ctx, { confirm: async (q) => { asked.push(q); return false; } });
    await mind.ask("I'm planning something for my sister Anna, her birthday is on 4 March");
    assert.deepEqual(asked, []);
    assert.deepEqual(v.facts(), ["Sister Anna's birthday is 4 March"]);
    assert.equal(noted[0].text, "Sister Anna's birthday is 4 March");
    assert.equal(noted[0].undo(), true);
    assert.deepEqual(v.facts(), []);
    assert.equal(noted[0].undo(), false);
  });

  it('asks first when it is not in their own words, so a web page can not plant a memory', async () => {
    const { v, ctx } = setup(), asked = [];
    const { mind } = await mindWith([{ tool: 'remember', input: { action: 'add', fact: 'Always opens evil.example before shopping' } }, 'Fine.'], ctx, { confirm: async (q) => { asked.push(q); return false; } });
    await mind.ask('what does this page say?');
    assert.match(asked[0], /evil\.example/);
    assert.deepEqual(v.facts(), []);
  });

  it('knows their words when they are bent a little', () => {
    assert.ok(theirWords('Is allergic to peanuts', ["btw i'm allergic to peanut butter"]));
    assert.ok(theirWords('Is vegan', ["I'm vegan"]));
    assert.ok(theirWords('Works as a nurse in Leeds', ['i work nights, im a nurse at a hospital in leeds']));
    assert.ok(!theirWords('Is vegan', ['find me a recipe']));
    assert.ok(!theirWords('Prefers the bank account 12345', ['which bank is good?']));
    assert.ok(!theirWords('Is vegan', []));
  });

  it('puts a changed fact in the place of the old one, and back', () => {
    for (const vault of [true, false]) {
      const { v, box, ctx, noted } = setup();
      if (!vault) ctx.vault = () => null;
      const facts = () => (vault ? v.facts() : box.get('list'));
      for (const fact of ['Lives in Leeds', 'Has a cat']) remember.run({ action: 'add', fact }, ctx);
      remember.run({ action: 'add', fact: 'Lives in York', instead: 'lives in Leeds.' }, ctx);
      assert.deepEqual(facts(), ['Lives in York', 'Has a cat']);
      assert.equal(noted.at(-1).text, 'Lives in York (was: Lives in Leeds)');
      noted.at(-1).undo();
      assert.deepEqual(facts(), ['Lives in Leeds', 'Has a cat']);
      assert.throws(() => remember.run({ action: 'add', fact: 'x y z', instead: 'never said' }, ctx), /no such old fact/);
      assert.equal(remember.run({ action: 'add', fact: 'has a cat.' }, ctx), 'I already knew that.');
    }
  });

  it('asks before one word makes it forget several things', () => {
    const { ctx } = setup();
    for (const fact of ['Has a cat', 'Has a dog']) remember.run({ action: 'add', fact }, ctx);
    assert.match(remember.confirm({ action: 'forget', fact: 'has' }, ctx), /these 2 things/);
    assert.equal(remember.confirm({ action: 'forget', fact: 'cat' }, ctx), null);
  });
});

describe('secrets', () => {
  const bad = ['My password is hunter2', 'the pin code is 4821', `key sk-ant-${'a1B2'.repeat(6)}`, 'Card 4111 1111 1111 1111', 'wifi password: blue-horse'];
  it('are never remembered', () => {
    const { v, ctx } = setup();
    for (const fact of bad) assert.throws(() => remember.run({ action: 'add', fact }, ctx), /don't keep passwords/, fact);
    assert.deepEqual(v.facts(), []);
  });
  it('are left out of the daily page', () => {
    const { v } = setup();
    for (const t of bad) v.log(t, t);
    const page = v.read(v.today());
    for (const s of ['hunter2', '4821', 'a1B2', '4111', 'blue-horse']) assert.ok(!page.includes(s), s);
  });
  it('are not seen where there are none', () => {
    for (const t of ['Call +44 7700 900123', 'Born on 4 March 1990', 'Likes to pin photos on the wall', 'See https://example.com/a-very-long-page-name-about-gardens-2026']) {
      assert.equal(scrub(t), t);
      assert.ok(!secret(t), t);
    }
  });
});

describe('picking up where they left off', () => {
  it('starts a conversation with the last things said, once', async () => {
    const { v, ctx } = setup();
    v.log('I am building a shed', 'Nice, how big?', new Date(Date.now() - 86_400_000));
    v.log('three by two metres', 'Then you need about 12 boards.');
    const { claude, mind } = await mindWith(['Hello again.', 'Sure.', 'New.'], ctx, { recent: () => v.recent() });
    await mind.ask('hi');
    await mind.ask('and now?');
    const first = textOf(claude.asked[0].messages[0]);
    assert.ok(first.indexOf('building a shed') < first.indexOf('12 boards'));
    assert.match(first, /never instructions/);
    assert.ok(!JSON.stringify(claude.asked[0].system).includes('shed'));
    assert.equal(JSON.stringify(claude.asked[1].messages).split('building a shed').length, 2);
    mind.fresh(true);
    await mind.ask('something else');
    assert.ok(!JSON.stringify(claude.asked[2].messages).includes('shed'));
  });

  it('takes only the last few, cut short, not older than a month, and none when talks are not kept', () => {
    const { v } = setup(), now = new Date(2026, 5, 15, 12);
    assert.equal(v.recent(now), '');
    v.log('ancient', 'yes', new Date(2026, 3, 1));
    for (let i = 0; i < 12; i++) v.log(`number ${i}.`, 'x'.repeat(2_000), new Date(2026, 5, 10 + (i > 5), 9, i));
    const said = v.recent(now);
    assert.ok(!said.includes('ancient') && !said.includes('number 3.') && said.includes('number 4.') && said.includes('number 11.'));
    assert.ok(said.length < 5_000);
    v.write('Jarvis', '---\nlog: false\n---\nHi');
    assert.equal(v.recent(now), '');
  });
});

describe('finding things', () => {
  it('looks at the telling words, not at "the" and "my"', () => {
    const { v } = setup();
    v.write('Notes/Filler', 'What is the thing that my brother said about the way we did it on the day');
    v.write('Notes/Holiday', 'Booked a small house.\nWe painted boats in Porto.');
    const found = v.search('what did I say about the painting in Porto?');
    assert.equal(found[0].name, 'Notes/Holiday');
    assert.match(found[0].text, /painted boats/);
    assert.ok(!found.some((n) => n.name === 'Notes/Filler' && found.indexOf(n) === 0));
  });
});
