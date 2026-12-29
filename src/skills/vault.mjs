// Jarvis's brain: finds, reads and writes notes in the person's Obsidian vault.
import { createVault } from '../vault.mjs';

const LONG = 20_000;
// What is in these is told to the AI as the person's own words, so nothing gets in without a yes.
const theirs = (name) => /^(?:notes\/)?(?:jarvis|memory|claude)$|^skills\//i.test(name);

function vault(ctx) {
  const v = ctx.vault?.();
  if (!v) throw new Error('there is no vault yet. Say "set up my vault" and I will make one');
  return v;
}

export default {
  name: 'vault',
  description: `Your long-term memory: the person's Obsidian vault of notes about their life, projects, people and past conversations.
search: find notes by words. read: a whole note. list: all note names. tasks: every open checkbox.
capture: drop a quick thought in the Inbox. append: add to the end of a note. write: make a note, or replace all of one. edit: swap one exact piece of text, for example to tick a task from "- [ ] x" to "- [x] x". trash: move a note to the vault's trash.
open: show a note in Obsidian, or today's page when no note is given. setup: make the vault when there is none.
For one lasting fact about the person, use remember instead.`,
  input: {
    properties: {
      action: { type: 'string', enum: ['search', 'read', 'list', 'tasks', 'capture', 'append', 'write', 'edit', 'trash', 'open', 'setup'] },
      note: { type: 'string', description: 'The note, like "Projects/Garden" or just its title' },
      text: { type: 'string', description: 'For search: the words. For capture, append and write: the markdown. For edit: the new text.' },
      find: { type: 'string', description: 'Only for edit: the exact text to replace' },
    },
    required: ['action'],
  },

  match(text) {
    const t = text.replace(/[.!?]+$/, '');
    if (/^(?:set ?up|make|create) (?:my |a |the )?(?:obsidian )?vault$/i.test(t)) return { action: 'setup' };
    if (/^(?:open|show)(?: me)? (?:my |the )?(?:obsidian )?vault$/i.test(t)) return { action: 'open', note: 'Home' };
    if (/^(?:open|show)(?: me)? (?:my |the |today'?s )?(?:daily )?(?:note|page)(?: for today)?$/i.test(t)) return { action: 'open' };
    if (/^(?:what(?:'s| is) on my (?:to-?do )?list|what are my tasks|(?:show |list )?my (?:tasks|to-?dos))$/i.test(t)) return { action: 'tasks' };
    const m = /^(?:(?:please )?(?:take|make) a note(?: that\b|[:,])?|note to self[:,]?|note(?: that\b|:))\s+(\S.*)$/is.exec(text);
    return m ? { action: 'capture', text: m[1] } : null;
  },

  confirm({ action, note, text = '', find = '' }, ctx) {
    if (!['append', 'write', 'edit', 'trash'].includes(action) || !note) return null;
    const v = vault(ctx), old = v.find(note), name = v.place(note);
    if (action === 'trash') return `Move the note "${name}" to the vault's trash?`;
    if (theirs(name)) return `Change "${name}"? It decides how I behave. I would ${action === 'edit' ? `replace "${find.slice(0, 200)}" with` : action === 'append' && old ? 'add' : 'make it say'}: ${text.slice(0, 600)}${text.length > 600 ? `... and ${text.length - 600} more characters` : ''}`;
    if (action === 'write' && old) return `Replace everything in "${name}"?`;
    if (action === 'edit' && find.length - text.length > 200) return `Take ${find.length - text.length} characters out of "${name}"?`;
    return null;
  },

  async run({ action, note, text = '', find }, ctx) {
    if (action === 'setup') {
      const had = ctx.vault?.();
      if (had) return `You already have one, in ${had.dir}.`;
      const made = (ctx.createVault ?? createVault)();
      made.adopt(ctx.store('facts'));
      return `Your vault is ready in ${made.dir}. In Obsidian, choose "Open folder as vault" and pick that folder.`;
    }
    const v = vault(ctx);
    const need = (value, what) => { if (!value?.trim()) throw new Error(`I need ${what}`); };
    if (['read', 'append', 'write', 'edit', 'trash'].includes(action)) need(note, 'the name of the note');
    if (['search', 'capture', 'append', 'write'].includes(action)) need(text, 'some text');

    switch (action) {
      case 'search': return v.search(text).map((n) => `Note "${n.name}":\n${n.text}`).join('\n\n') || 'Nothing in the vault about that.';
      case 'read': {
        const all = v.read(note);
        return all.length > LONG ? `${all.slice(0, LONG)}\n(There is more: ${all.length - LONG} characters were left out.)` : all || 'That note is empty.';
      }
      case 'list': {
        const all = v.names();
        return `${all.slice(0, 500).join('\n')}${all.length > 500 ? `\n(and ${all.length - 500} more)` : ''}`;
      }
      case 'tasks': {
        const all = v.tasks();
        if (!all.length) return 'Nothing on your list.';
        return `${all.length === 1 ? 'One thing' : `${all.length} things`} on your list: ${all.slice(0, 40).map((t) => `${t.text.replace(/\.$/, '')} (${t.name.split('/').pop()})`).join('; ')}.`;
      }
      case 'capture': v.append('Inbox', `- [ ] ${text.replace(/\s+/g, ' ').trim()}`); return "It's in your inbox.";
      case 'append': return `Added to ${v.append(note, text)}.`;
      case 'write': return `Saved ${v.write(note, text)}.`;
      case 'edit': return `Changed ${v.edit(note, find, text)}.`;
      case 'trash': return `Moved ${v.trash(note)} to the trash.`;
      case 'open': {
        const name = note ? v.find(note) : v.today();
        if (!name) throw new Error(`there is no note called ${note}`);
        await ctx.openNote(v.file(name));
        return `Opening ${name.split('/').pop()} in Obsidian.`;
      }
    }
  },
};
