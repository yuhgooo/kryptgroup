import Anthropic from '@anthropic-ai/sdk';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Mind } from '../src/mind.mjs';
import { loadSkills, wrong } from '../src/skills.mjs';
import { best } from '../src/skills/open.mjs';
import { store } from '../src/store.mjs';
import { fakeClaude } from './fake-claude.mjs';

const dir = fileURLToPath(new URL('../src/skills', import.meta.url));
const { skills, broken } = await loadSkills(dir);
const skill = (name) => skills.find((s) => s.name === name);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'buddy-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

let n = 0;
function context() {
  const box = path.join(tmp, String(n++)), open = new Map(), said = [], links = [];
  return {
    said, links, box, root: path.join(tmp, 'repo'), brain: path.join(tmp, 'Brain'),
    store: (name) => { if (!open.has(name)) open.set(name, store(path.join(box, `${name}.json`))); return open.get(name); },
    notify: (t) => said.push(t),
    openLink: async (l) => links.push(l),
  };
}
async function mindWith(replies, more = {}) {
  const claude = await fakeClaude(replies);
  after(claude.close);
  const ctx = context();
  return { claude, ctx, mind: new Mind({ skills, client: new Anthropic({ apiKey: 'test', baseURL: claude.url, maxRetries: 0 }), model: 'claude-opus-5-6', context: ctx, ...more }) };
}

describe('skills', () => {
  it('all load', () => {
    assert.deepEqual(broken, []);
    assert.ok(skills.length >= 5);
  });

  it('a broken one is left out and named, the rest still load', async () => {
    const d = path.join(tmp, 'skills');
    fs.mkdirSync(d);
    fs.writeFileSync(path.join(d, 'a.mjs'), 'export default { name: "hi", description: "x", run: () => "hi" }');
    fs.writeFileSync(path.join(d, 'b.mjs'), 'export default {{{');
    fs.writeFileSync(path.join(d, 'c.mjs'), 'export default { name: "hi", description: "x", run: () => "again" }');
    const r = await loadSkills(d);
    assert.deepEqual(r.skills.map((s) => s.name), ['hi']);
    assert.deepEqual(r.broken.map((b) => b.file), ['b.mjs', 'c.mjs']);
    assert.match(r.broken[1].why, /same name as a\.mjs/);
  });

  it('checks what the AI fills in', () => {
    const t = skill('timer').input;
    assert.equal(wrong(t, { action: 'set', seconds: 5 }), '');
    assert.match(wrong(t, {}), /action is missing/);
    assert.match(wrong(t, { action: 'explode' }), /one of/);
    assert.match(wrong(t, { action: 'set', seconds: '5' }), /number/);
    assert.match(wrong(t, { action: 'set', evil: 1 }), /not something/);
  });

  it('timer understands plain requests', () => {
    const m = (t) => skill('timer').match(t);
    assert.deepEqual(m('timer 5 minutes'), { action: 'set', seconds: 300 });
    assert.deepEqual(m('Set a timer for 1 hour and 30 minutes.'), { action: 'set', seconds: 5400 });
    assert.deepEqual(m('set a 90 second timer'), { action: 'set', seconds: 90 });
    assert.deepEqual(m('remind me to eat pizza in half an hour'), null); // One for the AI.
    assert.deepEqual(m('remind me to call mum in 2 hours'), { action: 'set', seconds: 7200, label: 'call mum' });
    assert.deepEqual(m('remind me in an hour to stretch'), { action: 'set', seconds: 3600, label: 'stretch' });
    assert.deepEqual(m('cancel my timers'), { action: 'cancel' });
    assert.equal(m('how do timers work'), null);
  });

  it('timer goes off, and one from before a restart does too', async () => {
    const ctx = context();
    assert.match(skill('timer').run({ action: 'set', seconds: 0.05, label: 'tea' }, ctx), /remind you in 1 second: tea/);
    ctx.store('timers').set({ list: [...ctx.store('timers').get('list'), { id: 'old', at: Date.now() - 1000, seconds: 60 }] });
    skill('timer').start({ ...ctx, store: ctx.store });
    await new Promise((r) => setTimeout(r, 200));
    assert.ok(ctx.said.includes('Reminder: tea.'));
    assert.ok(ctx.said.includes("Time's up. That was 1 minute."));
    assert.deepEqual(ctx.store('timers').get('list'), []);
  });

  it('open knows apps from websites and picks the right app', async () => {
    const m = (t) => skill('open').match(t);
    assert.deepEqual(m('open youtube.com'), { what: 'youtube.com' });
    assert.deepEqual(m('open up Visual Studio Code'), { what: 'Visual Studio Code' });
    assert.equal(m('start a timer for later'), null);
    assert.equal(m('open the door in my game and then tell me about it'), null);
    const apps = ['Uninstall Discord', 'Discord', 'Discord Canary', 'Visual Studio Code', 'Notepad++', 'Notepad'].map((Name) => ({ Name }));
    assert.equal(best(apps, 'discord').Name, 'Discord');
    assert.equal(best(apps, 'notepad').Name, 'Notepad');
    assert.equal(best(apps, 'studio code').Name, 'Visual Studio Code');
    assert.equal(best(apps, 'photoshop'), undefined);
    const ctx = context();
    assert.equal(await skill('open').run({ what: 'youtube.com' }, ctx), 'Opened youtube.com.');
    assert.deepEqual(ctx.links, ['https://youtube.com/']);
  });

  it('remembers and forgets', () => {
    const ctx = context(), r = (i) => skill('remember').run(i, ctx);
    r({ action: 'add', fact: 'likes tea' });
    assert.match(r({ action: 'list' }), /likes tea/);
    r({ action: 'forget', fact: 'TEA' });
    assert.match(r({ action: 'list' }), /don't know anything about you yet/);
  });

  it('reads who is working on what from the shared brain', () => {
    const ctx = context(), notes = path.join(ctx.brain, 'proj');
    fs.mkdirSync(notes, { recursive: true });
    fs.writeFileSync(path.join(ctx.brain, '.krypt.json'), JSON.stringify({ projects: { x: 'proj' }, paths: { x: ctx.root } }));
    fs.writeFileSync(path.join(notes, 'Working on voice.md'), '---\nby: "x"\n---\n\n- Who: alex (with Claude)\n- What: speech');
    fs.writeFileSync(path.join(notes, 'Working on tray.md'), 'Done, merged in main.\n- Who: sam');
    fs.writeFileSync(path.join(notes, 'Whisper trap.md'), 'The big model is too slow.');
    assert.equal(skill('team').run({ action: 'who' }, ctx), 'alex is on voice.');
    assert.match(skill('team').run({ action: 'search', words: 'whisper model' }, ctx), /too slow/);
  });

  it('reads how the computer is doing', async () => assert.match(await skill('pc_status').run({}, {}), /Processor at \d+ percent.*free on the disk/));
});

describe('mind', () => {
  it('does simple things without any AI', async () => {
    const mind = new Mind({ skills, client: null, model: 'x', context: context() });
    assert.equal(await mind.ask('timer 5 minutes'), 'Timer set for 5 minutes.');
    assert.equal(await mind.ask('cancel timer'), 'Cancelled it.');
    assert.match(await mind.ask('why is the sky blue'), /API key/);
  });

  it('talks, uses a skill, and carries the conversation on', async () => {
    const { mind, claude, ctx } = await mindWith([['Sure.', { tool: 'timer', input: { action: 'set', seconds: 600, label: 'pizza' } }], 'Pizza timer is on.', 'You asked about pizza.'], { name: 'Robin' });
    const heard = [], used = [];
    const said = await mind.ask('ten minutes for the pizza please', { text: (t) => heard.push(t), skill: (s) => used.push(s) });
    assert.equal(said, 'Sure. Pizza timer is on.');
    assert.equal(heard.join(''), said);
    assert.deepEqual(used, ['timer']);
    assert.equal(ctx.store('timers').get('list')[0].label, 'pizza');
    await mind.ask('cancel timer');
    await mind.ask('what did I ask?');

    const [a, b, c] = claude.asked;
    assert.match(a.system, /name is Robin/);
    assert.deepEqual([a.model, a.stream, a.output_config.effort, a.fallbacks], ['claude-opus-5-6', true, 'low', 'default']);
    assert.match(a.headers['anthropic-beta'], /server-side-fallback/);
    assert.equal(b.messages.at(-1).content[0].type, 'tool_result');
    assert.match(c.messages.at(-1).content, /Already handled.*Cancelled it/s);
    // Only ever added to: the earlier part of each request is exactly what was sent before.
    assert.equal(c.system, a.system);
    assert.deepEqual(c.messages.slice(0, b.messages.length), b.messages);
  });

  it('asks first when a skill says so, and takes no for an answer', async () => {
    let ran = 0;
    const risky = { name: 'wipe', description: 'x', input: { type: 'object', properties: {} }, confirm: () => 'Wipe it?', run: () => { ran++; return 'Wiped.'; } };
    const asked = [];
    for (const yes of [false, true]) {
      const { mind, claude } = await mindWith([{ tool: 'wipe', input: {} }, 'ok'], { skills: [risky], confirm: async (q) => { asked.push(q); return yes; } });
      await mind.ask('wipe it');
      assert.match(claude.asked[1].messages.at(-1).content[0].content, yes ? /Wiped/ : /said no/);
      assert.equal(ran, yes ? 1 : 0);
    }
    assert.deepEqual(asked, ['Wipe it?', 'Wipe it?']);
  });

  it('tells Claude when a call is wrong instead of running it', async () => {
    const { mind, claude } = await mindWith([[{ tool: 'timer', input: { action: 'set', seconds: 'ten' } }, { tool: 'nope', input: {} }], 'Hm.']);
    assert.equal(await mind.ask('x'), 'Hm.');
    assert.deepEqual(claude.asked[1].messages.at(-1).content.map((r) => r.is_error), [true, true]);
  });

  it('says what went wrong in plain words, and can carry on after', async () => {
    const { mind, claude } = await mindWith([{ status: 401 }, { status: 429 }, { status: 529 }, [{ stop: 'refusal' }], [{ tool: 'timer', input: { action: 'set', seconds: 9 } }, { stop: 'max_tokens' }], 'Fine now.']);
    await assert.rejects(mind.ask('a'), /did not accept my API key/);
    await assert.rejects(mind.ask('b'), /Too many/);
    await assert.rejects(mind.ask('c'), /having trouble/);
    await assert.rejects(mind.ask('d'), /can't help/);
    await assert.rejects(mind.ask('e'), /train of thought/);
    assert.equal(await mind.ask('f'), 'Fine now.');
    assert.equal(claude.asked.at(-1).messages.length, 1);
  });

  it('can be stopped halfway', async () => {
    const claude = await fakeClaude(['one two three four five six seven eight'], { slow: 60 });
    after(claude.close);
    const mind = new Mind({ skills, client: new Anthropic({ apiKey: 't', baseURL: claude.url }), model: 'claude-haiku-5-5', context: context() });
    assert.equal(await mind.ask('count', { text: () => mind.stop() }), '');
    assert.deepEqual(mind.messages, []);
    assert.equal(claude.asked[0].fallbacks, undefined); // Haiku has none.
  });
});
