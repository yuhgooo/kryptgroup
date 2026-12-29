import Anthropic from '@anthropic-ai/sdk';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Mind } from '../src/mind.mjs';
import { loadSkills } from '../src/skills.mjs';
import { store } from '../src/store.mjs';
import { createVault, findVault } from '../src/vault.mjs';
import { fakeClaude } from './fake-claude.mjs';

const { skills } = await loadSkills(fileURLToPath(new URL('../src/skills', import.meta.url)));
const skill = (name) => skills.find((s) => s.name === name);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vault-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

let n = 0;
function setup() {
  const at = path.join(tmp, String(n++)), v = createVault(path.join(at, 'Jarvis')), box = store(path.join(at, 'facts.json')), opened = [];
  return { v, box, opened, ctx: { vault: () => v, store: () => box, openNote: async (f) => opened.push(f) } };
}
const use = (ctx, input) => skill('vault').run(input, ctx);

describe('vault', () => {
  it('starts from the starter and never writes over what is there', () => {
    const { v } = setup();
    for (const f of ['Home', 'Jarvis', 'Memory', 'Inbox', 'Skills/Morning briefing']) assert.ok(v.find(f), f);
    v.write('Jarvis', 'mine');
    createVault(v.dir);
    assert.equal(v.read('Jarvis'), 'mine\n');
  });

  it('is found by JARVIS_VAULT, and only when it is one', () => {
    const { v } = setup(), before = process.env.JARVIS_VAULT;
    try {
      process.env.JARVIS_VAULT = v.dir;
      assert.equal(findVault().dir, v.dir);
      process.env.JARVIS_VAULT = tmp;
      assert.equal(findVault(), null);
    } finally { if (before === undefined) delete process.env.JARVIS_VAULT; else process.env.JARVIS_VAULT = before; }
  });

  it('writes, adds, edits, finds and trashes notes', async () => {
    const { v, ctx } = setup();
    assert.equal(await use(ctx, { action: 'write', note: 'Sourdough', text: 'Feed it on Friday.' }), 'Saved Notes/Sourdough.');
    await use(ctx, { action: 'append', note: '[[sourdough]]', text: 'Costs $& nothing.' });
    await use(ctx, { action: 'edit', note: 'Notes/Sourdough.md', find: 'Friday', text: "$' Monday" });
    assert.equal(v.read('Sourdough'), "Feed it on $' Monday.\nCosts $& nothing.\n");
    assert.match(await use(ctx, { action: 'search', text: 'when do I feed the sourdough?' }), /^Note "Notes\/Sourdough":\nFeed it on/);
    await use(ctx, { action: 'write', note: 'Sourdough', text: 'New.' });
    await use(ctx, { action: 'trash', note: 'Sourdough' });
    assert.equal(v.find('Sourdough'), null);
    assert.equal(fs.readdirSync(path.join(v.dir, '.trash', 'Notes')).length, 2);
    assert.throws(() => v.edit('Home', 'not there at all', 'x'), /not in the note/);
  });

  it('stays inside the vault', () => {
    const { v } = setup(), out = path.join(tmp, `out${n}`);
    for (const bad of ['../x', 'a/../../x', 'C:/x', '/etc/x', '.obsidian/app', 'a/.git/x', 'x:y', 'CON', '', 'a//b', '..\\x', 'x. ']) assert.throws(() => v.write(bad, 'x'), /can't be/, bad);
    fs.mkdirSync(out);
    fs.symlinkSync(out, path.join(v.dir, 'Linked'), 'junction');
    assert.throws(() => v.write('Linked/x', 'x'), /outside the vault/);
    assert.deepEqual(fs.readdirSync(out), []);
  });

  it('says so when a title fits more than one note', () => {
    const { v } = setup();
    v.write('People/Sam', 'a'); v.write('Projects/Sam', 'b');
    assert.throws(() => v.read('Sam'), /several/);
    assert.equal(v.read('people/sam'), 'a\n');
  });

  it('asks before touching what decides how it behaves, however it is spelled', () => {
    const { v, ctx } = setup(), ask = (i) => skill('vault').confirm(i, ctx);
    for (const note of ['Jarvis', 'jarvis.md', '[[Memory]]', 'CLAUDE', 'Skills/New', '[[Skills/New]]', 'skills\\New.md', 'Morning briefing']) {
      for (const action of ['write', 'append', 'edit']) assert.match(ask({ action, note, text: 'x' }), /decides how I behave/, `${action} ${note}`);
    }
    assert.match(ask({ action: 'trash', note: 'Home' }), /trash/);
    assert.match(ask({ action: 'write', note: 'Home', text: 'x' }), /Replace everything/);
    assert.match(ask({ action: 'edit', note: 'Home', find: 'x'.repeat(300), text: '' }), /300 characters/);
    assert.equal(ask({ action: 'write', note: 'Brand new', text: 'x' }), null);
    assert.equal(ask({ action: 'append', note: 'Inbox', text: 'x' }), null);
    assert.equal(v.find('Brand new'), null);
  });

  it('keeps facts in Memory.md, and moves the old ones in', () => {
    const { v, box, ctx } = setup(), r = (i) => skill('remember').run(i, ctx);
    box.set({ list: ['has a cat'] });
    skill('remember').start(ctx);
    assert.deepEqual([v.facts(), box.get('list')], [['has a cat'], []]);
    r({ action: 'add', fact: 'likes tea' });
    assert.match(r({ action: 'list' }), /has a cat; likes tea/);
    assert.equal(r({ action: 'forget', fact: 'TEA' }), 'Forgotten.');
    assert.deepEqual(v.facts(), ['has a cat']);
    assert.match(v.read('Memory'), /^# Memory\n\nEverything/);
  });

  it('keeps a page per day, unless told not to', () => {
    const { v } = setup(), at = new Date(2026, 0, 5, 9, 7);
    v.log('hello\n- [ ] there', 'Good morning.', at);
    v.log('bye', 'Bye.', at);
    const page = v.read('Daily/2026-01-05');
    assert.match(page, /^# 2026-01-05\n/);
    assert.match(page, /\*\*09:07 You:\*\* hello - \[ \] there\n\*\*Jarvis:\*\* Good morning\./);
    assert.equal(page.match(/## Talks/g).length, 1);
    v.write('Jarvis', '---\nname: Friday\nlog: false\n---\nHi.');
    v.log('secret', 'ok', at);
    assert.equal(v.read('Daily/2026-01-05'), page);
  });

  it('reads notes with Windows line endings', () => {
    const { v } = setup();
    fs.writeFileSync(path.join(v.dir, 'Jarvis.md'), '---\r\nname: "Friday"\r\n---\r\nBe nice.\r\n');
    fs.writeFileSync(path.join(v.dir, 'Memory.md'), '# M\r\n\r\n- one\r\n- two\r\n');
    assert.deepEqual(v.persona(), { props: { name: 'Friday' }, body: 'Be nice.' });
    v.forget('one');
    assert.deepEqual(v.facts(), ['two']);
  });

  it('does the plain requests with no AI', async () => {
    const { v, ctx, opened } = setup();
    const mind = new Mind({ skills, client: null, model: 'x', context: ctx });
    v.write('Projects/Build Jarvis', '- [x] old');
    assert.equal(await mind.ask("What's on my list?"), 'Nothing on your list.');
    await mind.ask('Take a note, buy milk.');
    await mind.ask('note: call Sam');
    assert.equal(await mind.ask("what's on my list"), '2 things on your list: buy milk (Inbox); call Sam (Inbox).');
    assert.match(await mind.ask('open my vault'), /Opening Home/);
    assert.match(await mind.ask("open today's note"), /Opening \d{4}-/);
    assert.equal(opened.length, 2);
    assert.match(await mind.ask('set up my vault'), /already have one/);
    assert.equal(skill('vault').match('note taking apps, which is best?'), null);
  });

  it('can be made by asking, and says how when there is none', async () => {
    let made = null;
    const box = store(path.join(tmp, 'facts-early.json'));
    box.set({ list: ['has a dog'] });
    const ctx = { vault: () => made, store: () => box, createVault: () => (made = createVault(path.join(tmp, 'made'))) };
    const mind = new Mind({ skills, client: null, model: 'x', context: ctx });
    assert.match(await mind.ask('note: x'), /set up my vault/);
    assert.match(await mind.ask('set up my vault'), /ready in .*made/);
    assert.deepEqual(made.facts(), ['has a dog']);
  });

  it('tells Claude who it is and which playbooks it has, and lets it look things up', async () => {
    const { v, ctx } = setup();
    v.write('People/Ana', 'Allergic to nuts.');
    v.addFact('lives in Lisbon');
    const claude = await fakeClaude([{ tool: 'vault', input: { action: 'search', text: 'Ana' } }, 'No nuts for Ana.']);
    after(claude.close);
    const mind = new Mind({ skills, client: new Anthropic({ apiKey: 't', baseURL: claude.url, maxRetries: 0 }), model: 'claude-opus-5-6', context: ctx, facts: () => v.facts(), brief: () => v.brief() });
    assert.equal(await mind.ask('what can I cook for Ana?'), 'No nuts for Ana.');
    const [a, b] = claude.asked;
    assert.match(a.system, /Your name is Jarvis\.[\s\S]*good butler[\s\S]*Skills\/Morning briefing: they say good morning[\s\S]*lives in Lisbon/);
    assert.match(b.messages.at(-1).content[0].content, /Allergic to nuts/);
  });
});
