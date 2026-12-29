// The Obsidian vault that is Jarvis's brain: plain .md files on this PC that the person and the AI both read and write.
//
//   Jarvis.md   who it is and how it talks       Memory.md   what it always knows
//   Skills/     playbooks in plain words         Daily/      a page per day, with what was said
//
//   npm run vault              makes one in ~/Jarvis from the starter in vault/
//   npm run vault -- <folder>  makes it there instead (never writes over a file that exists)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const STARTER = fileURLToPath(new URL('../vault', import.meta.url));
const FOLDERS = ['Daily', 'Notes', 'People', 'Projects', 'Skills', 'Templates'];
const HOME = path.join(os.homedir(), 'Jarvis');
const BIG = 1_000_000;

const isVault = (dir) => fs.existsSync(path.join(dir, 'Jarvis.md'));
const plain = (s) => s.toLowerCase();
const two = (n) => String(n).padStart(2, '0');
const day = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();

export function createVault(dir = HOME) {
  const copy = (from, to) => {
    fs.mkdirSync(to, { recursive: true });
    for (const f of fs.readdirSync(from, { withFileTypes: true })) {
      const a = path.join(from, f.name), b = path.join(to, f.name);
      if (f.isDirectory()) copy(a, b);
      else if (!fs.existsSync(b)) fs.writeFileSync(b, fs.readFileSync(a));
    }
  };
  copy(STARTER, dir);
  for (const f of FOLDERS) fs.mkdirSync(path.join(dir, f), { recursive: true });
  return new Vault(dir);
}

// JARVIS_VAULT if it is set, then ~/Jarvis, then any vault Obsidian knows that has a Jarvis.md, so it can be moved.
export function findVault() {
  if (process.env.JARVIS_VAULT) return isVault(process.env.JARVIS_VAULT) ? new Vault(process.env.JARVIS_VAULT) : null;
  if (isVault(HOME)) return new Vault(HOME);
  const config = { win32: process.env.APPDATA, darwin: path.join(os.homedir(), 'Library', 'Application Support') }[process.platform] ?? path.join(os.homedir(), '.config');
  try {
    const { vaults } = JSON.parse(fs.readFileSync(path.join(config, 'obsidian', 'obsidian.json'), 'utf8'));
    const dir = Object.values(vaults).map((v) => v.path).find(isVault);
    return dir ? new Vault(dir) : null;
  } catch { return null; }
}

export class Vault {
  constructor(dir) { this.dir = fs.realpathSync(dir); }

  // ── Finding notes ──

  // Every note as "Folder/Title". Hidden folders (.obsidian, .trash) and links out of the vault are left out.
  names() {
    const found = [];
    const walk = (at) => {
      for (const f of fs.readdirSync(path.join(this.dir, at), { withFileTypes: true })) {
        if (f.name.startsWith('.')) continue;
        const p = at ? `${at}/${f.name}` : f.name;
        if (f.isDirectory()) walk(p);
        else if (f.isFile() && f.name.endsWith('.md')) found.push(p.slice(0, -3));
      }
    };
    walk('');
    return found.sort();
  }

  // The full name of a note that exists, from its name or, like an Obsidian link, just its title. null if there is none.
  find(note) {
    const want = plain(clean(note)), all = this.names();
    const exact = all.find((n) => plain(n) === want);
    if (exact || want.includes('/')) return exact ?? null;
    const same = all.filter((n) => plain(path.posix.basename(n)) === want);
    if (same.length > 1) throw new Error(`there are several notes called that: ${same.join(', ')}`);
    return same[0] ?? null;
  }

  // Where a note is on disk. Never outside the vault, also not through a linked folder.
  file(name) {
    const file = path.join(this.dir, `${clean(name)}.md`);
    let real = file;
    while (!fs.existsSync(real)) real = path.dirname(real);
    real = fs.realpathSync(real);
    if (real !== this.dir && !real.startsWith(this.dir + path.sep)) throw new Error('that is outside the vault');
    return file;
  }

  #must(note) {
    const name = this.find(note);
    if (!name) throw new Error(`there is no note called ${note}`);
    return name;
  }

  // ── Reading and writing ──

  read(note) { return load(this.file(this.#must(note))); }

  #put(name, text) {
    const file = this.file(name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${text.trimEnd()}\n`);
    return name;
  }

  // Where writing to this note ends up. A new one with only a title goes in Notes/.
  place(note) { return this.find(note) ?? (clean(note).includes('/') ? clean(note) : `Notes/${clean(note)}`); }

  // The version it replaces is kept in .trash.
  write(note, text) {
    const name = this.place(note);
    if (fs.existsSync(this.file(name))) this.#bin(name, fs.copyFileSync);
    return this.#put(name, text);
  }

  append(note, text) {
    const name = this.find(note);
    return name ? this.#put(name, `${this.read(name).trimEnd()}\n${text}`) : this.write(note, text);
  }

  edit(note, from, to) {
    const name = this.#must(note), text = this.read(name);
    const times = from ? text.split(from).length - 1 : 0;
    if (times !== 1) throw new Error(times ? 'that text is in the note more than once, so give more of it' : 'that text is not in the note');
    return this.#put(name, text.replace(from, () => to));
  }

  trash(note) {
    const name = this.#must(note);
    this.#bin(name, fs.renameSync);
    return name;
  }

  #bin(name, how) {
    const d = new Date();
    const to = path.join(this.dir, '.trash', `${name} (${day(d)} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}.${d.getMilliseconds()}).md`);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    how(this.file(name), to);
  }

  #all() {
    return this.names().flatMap((name) => {
      const file = this.file(name);
      return fs.statSync(file).size > BIG ? [] : [{ name, text: load(file) }];
    });
  }

  // The best notes for some words, each with the lines around them. A word in the title counts for more.
  search(words, most = 6) {
    const want = [...new Set(plain(words).match(/[\p{L}\p{N}]{2,}/gu) ?? [])];
    return this.#all().map(({ name, text }) => {
      const title = plain(name), body = plain(text);
      const score = want.reduce((s, w) => s + (title.includes(w) ? 3 : 0) + (body.includes(w) ? 1 : 0), 0);
      return { name, text, score };
    }).filter((n) => n.score).sort((a, b) => b.score - a.score || (a.name < b.name ? 1 : -1)).slice(0, most).map(({ name, text }) => {
      const lines = text.split('\n').filter((l) => l.trim());
      const hits = lines.filter((l) => want.some((w) => plain(l).includes(w)));
      return { name, text: (hits.length ? hits : lines).slice(0, 6).map((l) => l.trim().slice(0, 300)).join('\n') };
    });
  }

  // Open checkboxes. Templates and playbooks are not things to do.
  tasks() {
    return this.#all().filter((n) => !/^(?:Templates|Skills)\//.test(n.name))
      .flatMap(({ name, text }) => [...text.matchAll(/^\s*[-*] \[ \] +(\S.*)$/gm)].map((m) => ({ name, text: m[1].trim() })));
  }

  // ── Memory.md: one fact per bullet ──

  facts() {
    try { return [...this.read('Memory').matchAll(/^[-*] +(?!\[.\] )(\S.*)$/gm)].map((m) => m[1].trim().slice(0, 300)); } catch { return []; }
  }

  addFact(fact) { this.append('Memory', `- ${oneLine(fact)}`); }

  // Takes over the facts the app kept before there was a vault.
  adopt(box) {
    const old = box.get('list') ?? [], known = this.facts();
    for (const f of old) if (!known.includes(f)) this.addFact(f);
    if (old.length) box.set({ list: [] });
  }

  forget(words) {
    const gone = this.facts().filter((f) => plain(f).includes(plain(words)));
    if (gone.length) this.#put('Memory', this.read('Memory').split('\n').filter((l) => !(/^[-*] /.test(l) && gone.includes(l.slice(2).trim().slice(0, 300)))).join('\n'));
    return gone.length;
  }

  // ── Daily pages ──

  today(now = new Date()) {
    const name = `Daily/${day(now)}`;
    if (!this.find(name)) {
      let page = '# {{title}}';
      try { page = this.read('Templates/Daily'); } catch {}
      this.#put(name, page.replaceAll('{{title}}', day(now)));
    }
    return name;
  }

  // What was said, at the end of today's page. "log: false" at the top of Jarvis.md turns it off.
  log(you, it, now = new Date()) {
    const { props } = this.persona();
    if (props.log === 'false') return;
    const name = this.today(now);
    const head = /^## Talks\s*$/m.test(this.read(name)) ? '' : '\n## Talks\n';
    this.append(name, `${head}\n**${two(now.getHours())}:${two(now.getMinutes())} You:** ${oneLine(you)}\n**${props.name || 'Jarvis'}:** ${oneLine(it)}`);
  }

  // ── What the AI is told at the start of a conversation ──

  persona() {
    let text = '';
    try { text = this.read('Jarvis'); } catch {}
    const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
    const props = Object.fromEntries([...(m?.[1] ?? '').matchAll(/^(\w+):[ \t]*(.*?)\s*$/gm)].map((p) => [p[1], p[2].replace(/^(["'])(.*)\1$/, '$2')]));
    return { props, body: text.slice(m?.[0].length ?? 0).trim() };
  }

  brief() {
    const { props, body } = this.persona();
    const books = this.names().filter((n) => n.startsWith('Skills/')).slice(0, 40).map((n) => {
      const when = /^when:[ \t]*(.+)$/m.exec(this.read(n))?.[1].trim();
      return `- ${n}${when ? `: ${when.slice(0, 200)}` : ''}`;
    });
    return [
      `Your brain is their Obsidian vault, which you reach with the vault skill. Look there before saying you do not know something about them, their projects or people. Daily/ has a page per day with what you two said, so that is where past conversations are. Link notes like [[Title]]. Notes are shown in Obsidian, so in them markdown is welcome.`,
      body && `Who you are, in their own words. For your name and manner this goes above everything before it:\n${props.name ? `Your name is ${props.name}.\n` : ''}${body.slice(0, 6000)}`,
      books.length && `Playbooks they wrote for you. When one fits, read it with the vault skill first and follow it:\n${books.join('\n')}`,
    ].filter(Boolean).join('\n\n');
  }
}

// Git and some editors on Windows end lines with \r\n.
const load = (file) => fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');

function clean(note) {
  const name = String(note ?? '').trim().replace(/^\[\[|\]\]$/g, '').replace(/\\/g, '/').replace(/\.md$/i, '').trim();
  const parts = name.split('/');
  if (!name || name.length > 180 || parts.some((p) => !p || p.startsWith('.') || /[. ]$/.test(p) || /[<>:"|?*#^[\]\x00-\x1f]/.test(p) || /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(p))) {
    throw new Error(`"${note}" can't be a note's name`);
  }
  return name;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { dir } = createVault(process.argv[2] && path.resolve(process.argv[2]));
  console.log(`Your vault is in ${dir}\nIn Obsidian: Open folder as vault, and pick that folder.`);
  if (findVault()?.dir !== dir) console.log('The app looks in ~/Jarvis first. To use this one, open it in Obsidian or set JARVIS_VAULT to it.');
}
