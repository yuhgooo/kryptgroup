// Shares this project's Kip Agent Brain with everyone working on the repo.
//
// Kip keeps a project's notes as .md files in one folder. This keeps that folder in step with a `brain` branch on
// the repo's own remote. It has its own git folder (.git/kip-brain), so it never touches your code, your branch or
// what you have staged.
//
//   node brain/sync.mjs share         shows what would be shared; add --yes to join
//   node brain/sync.mjs               keeps in step until you stop it (ctrl+c)
//   node brain/sync.mjs once          one round, then exits
//
// --allow-deletes lets a round through that removes most of the notes.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BRANCH = 'brain';
const THEIRS = `refs/remotes/origin/${BRANCH}`;
const POLL = Number(process.env.KIP_BRAIN_POLL_MS) || 20_000;
const SETTLE = 1_500;
const TRIES = 12;

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const command = args.find((a) => !a.startsWith('--')) ?? 'watch';

class Stop extends Error {}
const say = (text) => console.log(`${new Date().toLocaleTimeString()}  ${text}`);
const nap = (ms) => new Promise((r) => setTimeout(r, ms));

// Things that look like keys. A note with one stays on this PC.
const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/,
  /\bgithub_pat_[A-Za-z0-9_]{30,}/,
  /\bsk-[A-Za-z0-9_-]{20,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bAIza[A-Za-z0-9_-]{35}/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+/i,
  /\b[\w-]{23,28}\.[\w-]{6,7}\.[\w-]{27,}\b/, // Discord bot tokens
  /\b(?:password|passwd|secret|api[_-]?key|access[_-]?token)\b["']?\s*[:=]\s*["']?[^\s"'<>{}]{8,}/i,
];

const env = { ...process.env, LC_ALL: 'C', GIT_LITERAL_PATHSPECS: '1' };
for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_PREFIX']) delete env[k];

function run(argv, { cwd, ok = [0], raw = false } = {}) {
  const r = spawnSync('git', argv, { cwd, env, encoding: raw ? 'buffer' : 'utf8', maxBuffer: 1 << 28, windowsHide: true });
  if (r.error) throw new Stop(`Git did not start: ${r.error.message}`);
  if (ok && !ok.includes(r.status)) throw new Error(String(r.stderr).trim() || `git ${argv[0]} failed`);
  return r;
}

// ── Where things are ──

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(run(['rev-parse', '--show-toplevel'], { cwd: here }).stdout.trim());
const gitDir = path.join(path.resolve(here, run(['rev-parse', '--git-common-dir'], { cwd: here }).stdout.trim()), 'kip-brain');
const agreed = path.join(gitDir, 'kip-agreed');

function notesFolder() {
  const brain = process.env.KIP_BRAIN_DIR || path.join(os.homedir(), 'Kip Agent', 'Brain');
  const same = (p) => { const x = path.resolve(p); return process.platform === 'win32' ? x.toLowerCase() : x; };
  let map;
  try { map = JSON.parse(fs.readFileSync(path.join(brain, '.krypt.json'), 'utf8')); } catch {
    throw new Stop(`No Kip Brain at ${brain}. Turn the Brain on in Kip Agent, or set KIP_BRAIN_DIR to where it is.`);
  }
  const id = Object.keys(map.paths ?? {}).find((k) => same(map.paths[k]) === same(root));
  const name = id && map.projects?.[id];
  if (!name) throw new Stop('Kip has no Brain folder for this repo yet. Open the repo in Kip Agent and save one note, then try again.');
  const dir = path.resolve(brain, name);
  if (!dir.startsWith(path.resolve(brain) + path.sep)) throw new Stop('The Brain folder for this repo is not inside the Brain.');
  if (!fs.existsSync(dir)) throw new Stop(`The notes folder is gone: ${dir}. Nothing was synced, so nobody else loses notes.`);
  return dir;
}

const dir = notesFolder();
const SET = [
  'core.autocrlf=false', 'core.quotepath=false', 'core.longpaths=true', 'core.symlinks=false', 'core.protectNTFS=true',
  'core.hooksPath=/dev/null', 'commit.gpgsign=false', 'merge.renames=false', 'gc.autoDetach=false',
].flatMap((c) => ['-c', c]);
const git = (argv, o = {}) => run([...SET, `--git-dir=${gitDir}`, `--work-tree=${dir}`, ...argv], { cwd: dir, ...o });
const list = (r) => r.stdout.split('\0').filter(Boolean);
const has = (ref) => git(['rev-parse', '-q', '--verify', ref], { ok: null }).status === 0;
const sha = (ref) => git(['rev-parse', ref]).stdout.trim();

function prepare() {
  const url = run(['remote', 'get-url', 'origin'], { cwd: root, ok: null }).stdout.trim();
  if (!url) throw new Stop('This repo has no "origin" remote to share through.');
  if (!fs.existsSync(path.join(gitDir, 'HEAD'))) run([...SET, 'init', '-q', '--bare', `--initial-branch=${BRANCH}`, gitDir], { cwd: root });
  git(['config', 'core.bare', 'false']);
  // Use whoever this repo says you are, also when that is set only for this repo.
  for (const k of ['user.name', 'user.email']) {
    const v = run(['config', k], { cwd: root, ok: null }).stdout.trim();
    if (!v) throw new Stop(`Git does not know who you are. Set it first: git config --global ${k} "..."`);
    git(['config', k, v]);
  }
  git(['config', 'remote.origin.url', url]);
  // Only notes: no dotfiles, no trash folder, nothing but .md.
  fs.mkdirSync(path.join(gitDir, 'info'), { recursive: true });
  fs.writeFileSync(path.join(gitDir, 'info', 'exclude'), '*\n!*/\n!*.md\n.*\n');
  if (!has('HEAD')) git(['commit', '-q', '--allow-empty', '-m', 'Brain starts']);
}

// ── One round ──

const held = new Map();

function keepMine() {
  git(['add', '-A', '--', '.']);
  const staged = list(git(['diff', '--cached', '--name-status', '--no-renames', '-z', 'HEAD']));
  const changed = [], gone = [];
  for (let i = 0; i < staged.length; i += 2) (staged[i] === 'D' ? gone : changed).push(staged[i + 1]);

  const total = list(git(['ls-tree', '-r', '-z', '--name-only', 'HEAD'])).length;
  if (gone.length >= 3 && gone.length * 2 >= total && !flag('--allow-deletes')) {
    git(['reset', '-q']);
    throw new Stop(`${gone.length} of ${total} shared notes are missing from your folder. Stopped, so they are not deleted for everyone. If you meant it, run once with --allow-deletes.`);
  }

  const nowHeld = new Set();
  for (const p of changed) {
    const text = git(['show', `:${p}`]).stdout;
    if (!SECRETS.some((re) => re.test(text))) continue;
    nowHeld.add(p);
    git(['reset', '-q', 'HEAD', '--', p]);
    if (held.get(p) !== text) say(`Not shared: "${p}" looks like it has a password or key in it.`);
    held.set(p, text);
  }
  for (const p of held.keys()) if (!nowHeld.has(p)) held.delete(p);

  const out = [...changed.filter((p) => !nowHeld.has(p)), ...gone];
  if (!out.length) return;
  const title = out.length === 1 ? path.basename(out[0], '.md') : `${out.length} notes`;
  git(['commit', '-q', '-m', title]);
}

function look() {
  const r = git(['fetch', '-q', '--no-tags', 'origin', `+refs/heads/${BRANCH}:${THEIRS}`], { ok: null });
  if (r.status === 0) return true;
  if (/couldn't find remote ref/i.test(r.stderr)) {
    if (has(THEIRS)) git(['update-ref', '-d', THEIRS]);
    return false;
  }
  throw new Error(`Could not read from the remote: ${r.stderr.trim()}`);
}

// Everyone's AI reads what lands here, so only plain notes are let in.
function checkTheirs() {
  for (const row of list(git(['ls-tree', '-r', '-z', THEIRS]))) {
    const [meta, p] = row.split('\t');
    const plain = meta.startsWith('100644 ') && /\.md$/i.test(p) && !p.split('/').some((s) => s.startsWith('.')) && !/[<>:"\\|?*\x00-\x1f]/.test(p);
    if (plain) continue;
    const who = git(['log', '-1', '--format=%an', THEIRS, '--', p]).stdout.trim();
    throw new Stop(`The ${BRANCH} branch has something that is not a note: "${p}" (from ${who || 'unknown'}). Nothing was taken in. Remove it from that branch first.`);
  }
}

function takeTheirs() {
  if (git(['merge-base', '--is-ancestor', THEIRS, 'HEAD'], { ok: [0, 1] }).status === 0) return 0;
  checkTheirs();
  const before = sha('HEAD');

  // Two people changed one note: theirs keeps the name, yours is kept beside it. Settled before the merge, so no
  // AI ever reads a note with conflict marks in it.
  const trial = git(['merge-tree', '--write-tree', '--allow-unrelated-histories', '--name-only', '--no-messages', '-z', 'HEAD', THEIRS], { ok: [0, 1] });
  if (trial.status === 1) {
    const me = git(['config', 'user.name']).stdout.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '') || 'my';
    const clash = [...new Set(list(trial).slice(1))];
    for (const p of clash) {
      if (git(['diff', '--quiet', 'HEAD', '--', p], { ok: [0, 1] }).status) throw new Error(`"${p}" changed again while syncing`);
      const mine = git(['show', `HEAD:${p}`], { ok: null, raw: true });
      if (mine.status === 0) {
        const base = `${p.slice(0, -3)} (${me}'s version`;
        let copy = `${base}).md`;
        for (let n = 2; fs.existsSync(path.join(dir, copy)); n++) copy = `${base} ${n}).md`;
        fs.writeFileSync(path.join(dir, copy), mine.stdout, { flag: 'wx' });
        git(['add', '--', copy]);
        say(`You and someone else both changed "${p}". Kept both; yours is "${copy}".`);
      }
      if (git(['cat-file', '-e', `${THEIRS}:${p}`], { ok: null }).status === 0) git(['checkout', '-q', THEIRS, '--', p]);
      else git(['rm', '-q', '--', p]);
    }
    git(['commit', '-q', '-m', `Keep both versions of ${clash.length === 1 ? path.basename(clash[0], '.md') : `${clash.length} notes`}`]);
  }
  git(['merge', '-q', '--no-edit', '--allow-unrelated-histories', '-m', 'Bring the notes together', THEIRS]);
  return list(git(['diff', '--name-only', '--no-renames', '-z', before, 'HEAD'])).length;
}

async function round() {
  if (!fs.existsSync(dir)) throw new Stop(`The notes folder is gone: ${dir}. Nothing was synced, so nobody else loses notes.`);
  let got = 0, last;
  for (let i = 0; i < TRIES; i++) {
    if (i) await nap(Math.random() * Math.min(200 * 2 ** i, 4_000));
    try {
      keepMine();
      const there = look();
      if (there) got += takeTheirs();
      if (there && sha('HEAD') === sha(THEIRS)) return { got, sent: 0 };
      const sent = there ? list(git(['diff', '--name-only', '--no-renames', '-z', THEIRS, 'HEAD'])).length : list(git(['ls-tree', '-r', '-z', '--name-only', 'HEAD'])).length;
      const r = git(['push', '-q', 'origin', `HEAD:refs/heads/${BRANCH}`], { ok: null });
      if (r.status === 0) return { got, sent };
      if (/permission|denied|403|authentication|not found|protected/i.test(r.stderr)) {
        throw new Stop(`GitHub did not let you push notes. You need write access to the repo.\n${r.stderr.trim()}`);
      }
      last = new Error(r.stderr.trim()); // Someone else pushed first: take theirs in and go again.
    } catch (e) {
      if (e instanceof Stop) throw e;
      last = e;
    }
  }
  throw new Error(`Gave up for now, your notes are safe here: ${last.message}`);
}

const plural = (n) => `${n} note${n === 1 ? '' : 's'}`;
const tell = ({ got, sent }) => {
  if (got) say(`${plural(got)} came in.`);
  if (sent) say(`${plural(sent)} shared.`);
};

// One sync at a time per repo.
function lock() {
  const f = path.join(gitDir, 'kip-lock');
  for (let i = 0; i < 2; i++) {
    try {
      fs.writeFileSync(f, String(process.pid), { flag: 'wx' });
      process.on('exit', () => fs.rmSync(f, { force: true }));
      for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(0));
      return;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const pid = Number(fs.readFileSync(f, 'utf8'));
      let alive = false;
      try { process.kill(pid, 0); alive = true; } catch (x) { alive = x.code === 'EPERM'; }
      if (alive) throw new Stop('The shared brain is already running for this repo.');
      fs.rmSync(f, { force: true });
    }
  }
}

async function main() {
  if (!['share', 'once', 'watch'].includes(command)) throw new Stop('Use: share, once, or nothing to keep in step.');
  if (command === 'share' && !flag('--yes')) {
    const mine = fs.readdirSync(dir, { recursive: true }).map(String).filter((p) => /\.md$/i.test(p) && !p.split(/[\\/]/).some((s) => s.startsWith('.')));
    console.log(`Notes in ${dir}:\n${mine.map((p) => `  ${p}`).join('\n') || '  (none)'}\n`);
    console.log('Joining shares these, and every later note Kip keeps for this project, with everyone who can see the repo.');
    console.log('If the repo is public, that is the whole internet. Your code is not touched.\n\nTo join:  node brain/sync.mjs share --yes');
    return;
  }
  if (command !== 'share' && !fs.existsSync(agreed)) throw new Stop('You have not joined the shared brain yet. See what it would share:  node brain/sync.mjs share');
  prepare();
  lock();
  if (command === 'share') {
    tell(await round());
    fs.writeFileSync(agreed, new Date().toISOString());
    return say('You are in. Keep it running with:  node brain/sync.mjs');
  }
  if (command === 'once') return tell(await round());

  say(`Sharing the brain. Notes: ${dir}`);
  let wake = () => {}, dirty = false, trouble = '';
  fs.watch(dir, { recursive: true }, (_e, f) => { if (!f || /\.md$/i.test(String(f))) { dirty = true; wake(); } });
  for (;;) {
    dirty = false;
    try {
      tell(await round());
      if (trouble) say('Back in step.');
      trouble = '';
    } catch (e) {
      if (e.message !== trouble) say(e.message);
      trouble = e.message;
    }
    if (!dirty) await new Promise((r) => { const t = setTimeout(r, POLL); wake = () => { clearTimeout(t); r(); }; });
    wake = () => {};
    if (dirty) await nap(SETTLE); // Let a burst of saves finish.
  }
}

main().catch((e) => { console.error(e.message); process.exitCode = 1; });
