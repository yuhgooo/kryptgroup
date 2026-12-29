// Reads the project's shared Brain in Kip Agent: who is working on what, and what the team wrote down.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function notes(ctx) {
  const brain = ctx.brain ?? path.join(os.homedir(), 'Kip Agent', 'Brain');
  const same = (p) => { const x = path.resolve(p); return process.platform === 'win32' ? x.toLowerCase() : x; };
  let map;
  try { map = JSON.parse(fs.readFileSync(path.join(brain, '.krypt.json'), 'utf8')); } catch { throw new Error("I can't find a Kip Agent Brain on this computer"); }
  const id = Object.keys(map.paths ?? {}).find((k) => same(map.paths[k]) === same(ctx.root));
  const dir = id && map.projects?.[id] && path.join(brain, map.projects[id]);
  if (!dir || !fs.existsSync(dir)) throw new Error('Kip Agent has no Brain for this project yet');
  return fs.readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => ({
    title: f.slice(0, -3),
    body: fs.readFileSync(path.join(dir, f), 'utf8').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').trim(),
  }));
}

const line = (body, word) => new RegExp(`^\\W*${word}\\W*:\\W*(.+)$`, 'im').exec(body)?.[1].trim();

export default {
  name: 'team',
  description: "Look in the team's shared notes about this project: who is working on what, decisions, how parts work, known traps.",
  input: {
    properties: {
      action: { type: 'string', enum: ['who', 'search'] },
      words: { type: 'string', description: 'Words to look for. Only for search.' },
    },
    required: ['action'],
  },

  match: (text) => (/^(?:who(?:'s| is) (?:working on|doing) what|what(?:'s| is) (?:the team|everyone|everybody) (?:doing|working on|up to))\??$/i.test(text) ? { action: 'who' } : null),

  run({ action, words = '' }, ctx) {
    const all = notes(ctx);
    if (action === 'who') {
      const busy = all.filter((n) => /^working on /i.test(n.title) && !/^\W*(?:status\W*:\W*)?(?:done|finished|merged)\b/im.test(n.body));
      if (!busy.length) return 'Nobody has claimed anything right now.';
      return busy.map((n) => `${(line(n.body, 'who') ?? 'Someone').replace(/\s*\(.*\)$/, '')} is on ${n.title.replace(/^working on /i, '')}.`).join(' ');
    }
    const want = words.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
    const found = all.map((n) => ({ n, hits: want.filter((w) => `${n.title} ${n.body}`.toLowerCase().includes(w)).length }))
      .filter((x) => x.hits).sort((a, b) => b.hits - a.hits).slice(0, 4);
    if (!found.length) return 'Nothing in the team notes about that.';
    return found.map(({ n }) => `Note "${n.title}": ${n.body.slice(0, 1500)}`).join('\n\n');
  },
};
