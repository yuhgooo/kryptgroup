// Several pretend people, each with their own clone and their own Kip Brain, sharing one local remote.
// Nothing here touches GitHub or your real Brain.   node --test brain/sync.test.mjs

import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const script = fileURLToPath(new URL('./sync.mjs', import.meta.url));
const tops = [];
after(() => { for (const t of tops) fs.rmSync(t, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

const git = async (cwd, ...a) => (await exec('git', a, { cwd })).stdout.trim();

async function world(...names) {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'kip-brain-'));
  tops.push(top);
  const remote = path.join(top, 'remote.git');
  await git(top, 'init', '-q', '--bare', '--initial-branch=main', remote);
  const people = {};
  for (const name of names) {
    const repo = path.join(top, name, 'repo');
    const kip = path.join(top, name, 'Brain');
    const notes = path.join(kip, `${name}s-folder`); // Everyone's folder may be called something else.
    fs.mkdirSync(notes, { recursive: true });
    fs.writeFileSync(path.join(kip, '.krypt.json'), JSON.stringify({ projects: { x: `${name}s-folder` }, paths: { x: repo } }));
    await git(top, 'clone', '-q', remote, repo);
    await git(repo, 'config', 'user.name', name);
    await git(repo, 'config', 'user.email', `${name}@example.com`);
    if (name === names[0]) {
      fs.mkdirSync(path.join(repo, 'brain'));
      fs.copyFileSync(script, path.join(repo, 'brain', 'sync.mjs'));
      await git(repo, 'add', '-A');
      await git(repo, 'commit', '-q', '-m', 'start');
      await git(repo, 'push', '-q', 'origin', 'HEAD:main');
    }
    const at = [path.join(repo, 'brain', 'sync.mjs')];
    const opts = { cwd: repo, env: { ...process.env, KIP_BRAIN_DIR: kip, KIP_BRAIN_POLL_MS: '1000' } };
    people[name] = {
      repo, notes,
      run: (...a) => exec(process.execPath, [...at, ...a], opts).then((r) => ({ code: 0, out: r.stdout + r.stderr }), (e) => ({ code: e.code, out: e.stdout + e.stderr })),
      watch: () => spawn(process.execPath, at, { ...opts, stdio: 'ignore' }),
      write: (t, body) => fs.writeFileSync(path.join(notes, `${t}.md`), body),
      read: (t) => fs.readFileSync(path.join(notes, `${t}.md`), 'utf8'),
      all: () => fs.readdirSync(notes).sort(),
    };
  }
  return { top, remote, ...people };
}
const good = (r) => { assert.equal(r.code, 0, r.out); return r; };

describe('shared brain', { concurrency: 4 }, () => {
  it('shares nothing until you say yes', async () => {
    const { remote, ann } = await world('ann');
    ann.write('Plan', 'x');
    assert.match(good(await ann.run('share')).out, /Plan\.md/);
    assert.equal((await ann.run('once')).code, 1);
    assert.equal(await git(remote, 'branch', '--list', 'brain'), '');
  });

  it('brings together notes people already had, and leaves code alone', async () => {
    const { remote, ann, bob } = await world('ann', 'bob');
    ann.write('From ann', 'a');
    bob.write('From bob', 'b');
    fs.writeFileSync(path.join(ann.repo, 'half-done.js'), 'wip');
    fs.writeFileSync(path.join(ann.repo, 'staged.js'), 'wip');
    await git(ann.repo, 'add', 'staged.js');
    const before = [await git(remote, 'rev-parse', 'main'), await git(ann.repo, 'status', '--porcelain')];
    good(await ann.run('share', '--yes'));
    good(await bob.run('share', '--yes'));
    good(await ann.run('once'));
    assert.deepEqual(ann.all(), ['From ann.md', 'From bob.md']);
    assert.deepEqual(bob.all(), ann.all());
    assert.deepEqual([await git(remote, 'rev-parse', 'main'), await git(ann.repo, 'status', '--porcelain')], before);
    assert.equal(await git(remote, 'ls-tree', '-r', '--name-only', 'brain'), 'From ann.md\nFrom bob.md');
  });

  it('keeps both when two people change one note', async () => {
    const { ann, bob } = await world('ann', 'bob');
    ann.write('Voice', 'start\n');
    good(await ann.run('share', '--yes'));
    good(await bob.run('share', '--yes'));
    ann.write('Voice', 'ann says whisper\n');
    bob.write('Voice', 'bob says vosk\n');
    good(await ann.run('once'));
    good(await bob.run('once'));
    good(await ann.run('once'));
    for (const p of [ann, bob]) {
      assert.equal(p.read('Voice'), 'ann says whisper\n');
      assert.equal(p.read("Voice (bob's version)"), 'bob says vosk\n');
    }
  });

  it('keeps an edit when someone else deleted that note', async () => {
    const { ann, bob } = await world('ann', 'bob');
    ann.write('Old', 'one\n');
    good(await ann.run('share', '--yes'));
    good(await bob.run('share', '--yes'));
    fs.rmSync(path.join(ann.notes, 'Old.md'));
    bob.write('Old', 'still needed\n');
    good(await ann.run('once'));
    good(await bob.run('once'));
    assert.deepEqual(bob.all(), ["Old (bob's version).md"]);
    assert.equal(bob.read("Old (bob's version)"), 'still needed\n');
  });

  it('passes on one delete, but stops when most notes vanish', async () => {
    const { ann, bob } = await world('ann', 'bob');
    for (const n of ['A', 'B', 'C', 'D', 'E']) ann.write(n, n);
    good(await ann.run('share', '--yes'));
    good(await bob.run('share', '--yes'));
    fs.rmSync(path.join(bob.notes, 'A.md'));
    good(await bob.run('once'));
    good(await ann.run('once'));
    assert.deepEqual(ann.all(), ['B.md', 'C.md', 'D.md', 'E.md']);
    for (const f of bob.all()) fs.rmSync(path.join(bob.notes, f));
    assert.match((await bob.run('once')).out, /Stopped/);
    good(await ann.run('once'));
    assert.equal(ann.all().length, 4);
    good(await bob.run('once', '--allow-deletes'));
    good(await ann.run('once'));
    assert.equal(ann.all().length, 0);
  });

  it('holds back a note with a key in it, and shares the rest', async () => {
    const { remote, ann } = await world('ann');
    ann.write('Fine', 'ok');
    ann.write('Oops', `token ghp_${'a1B2'.repeat(9)}`);
    assert.match(good(await ann.run('share', '--yes')).out, /Not shared: "Oops\.md"/);
    assert.equal(await git(remote, 'log', '--format=', '--name-only', 'brain'), 'Fine.md');
    ann.write('Oops', 'token is in the vault');
    good(await ann.run('once'));
    assert.match(await git(remote, 'ls-tree', '-r', '--name-only', 'brain'), /Oops\.md/);
  });

  it('refuses anything on the branch that is not a note', async () => {
    const { ann, bob } = await world('ann', 'bob');
    good(await ann.run('share', '--yes'));
    await git(bob.repo, 'fetch', '-q', 'origin', 'brain');
    await git(bob.repo, 'checkout', '-q', '-b', 'x', 'FETCH_HEAD');
    fs.writeFileSync(path.join(bob.repo, 'run-me.cmd'), 'calc');
    await git(bob.repo, 'add', 'run-me.cmd');
    await git(bob.repo, 'commit', '-q', '-m', 'hi');
    await git(bob.repo, 'push', '-q', 'origin', 'HEAD:brain');
    const r = await ann.run('once');
    assert.equal(r.code, 1);
    assert.match(r.out, /run-me\.cmd" \(from bob\)/);
    assert.deepEqual(ann.all(), []);
  });

  it('gets a note to the other person while both keep it running', async (t) => {
    const { ann, bob } = await world('ann', 'bob');
    good(await ann.run('share', '--yes'));
    good(await bob.run('share', '--yes'));
    const running = [ann.watch(), bob.watch()];
    try {
      await new Promise((r) => setTimeout(r, 2_500));
      const from = Date.now();
      ann.write('Live', 'hello');
      while (!fs.existsSync(path.join(bob.notes, 'Live.md'))) {
        assert.ok(Date.now() - from < 25_000, 'the note never arrived');
        await new Promise((r) => setTimeout(r, 100));
      }
      t.diagnostic(`arrived after ${((Date.now() - from) / 1000).toFixed(1)}s, checking every 1s`);
    } finally {
      await Promise.all(running.map((p) => new Promise((r) => { p.on('exit', r); p.kill(); })));
    }
  });
});

it('six people spamming at once lose nothing', async () => {
  const names = ['ann', 'bob', 'cat', 'dan', 'eve', 'fay'];
  const w = await world(...names);
  await Promise.all(names.map(async (n) => {
    good(await w[n].run('share', '--yes'));
    for (let i = 0; i < 3; i++) {
      w[n].write(`${n} ${i}`, `${n} ${i}\n`);
      w[n].write('Everyone edits this', `${n} ${i}\n`);
      good(await w[n].run('once'));
    }
  }));
  for (const n of names) good(await w[n].run('once'));
  const want = w.ann.all();
  for (const n of names) {
    assert.deepEqual(w[n].all(), want);
    for (let i = 0; i < 3; i++) assert.equal(w[n].read(`${n} ${i}`), `${n} ${i}\n`);
  }
  assert.ok(!want.some((f) => /<<<<<<<|>>>>>>>/.test(w.ann.read(f.slice(0, -3)))), 'conflict marks in a note');
});
