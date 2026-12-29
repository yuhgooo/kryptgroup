// Finds the skills. Every .mjs file in src/skills is one, so adding a skill never means changing a shared file.
// A skill that does not load is left out and named, so one broken file cannot stop the buddy.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export async function loadSkills(dir) {
  const skills = [], broken = [];
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.mjs')).sort()) {
    try {
      const skill = (await import(pathToFileURL(path.join(dir, file)))).default;
      if (!/^[a-z][a-z0-9_]{0,40}$/.test(skill?.name ?? '')) throw new Error('needs a name in small letters, like "open_app"');
      if (skill.name === 'web_search') throw new Error('that name is taken by the built-in web search');
      if (!skill.description) throw new Error('needs a description, so the AI knows when to use it');
      if (typeof skill.run !== 'function') throw new Error('needs a run function');
      const twin = skills.find((s) => s.name === skill.name);
      if (twin) throw new Error(`has the same name as ${twin.file}`);
      skills.push({ ...skill, file, input: { type: 'object', properties: {}, additionalProperties: false, ...skill.input } });
    } catch (e) {
      broken.push({ file, why: e.message });
    }
  }
  return { skills, broken };
}

// What the AI fills in is checked before a skill sees it. Returns what is wrong, or ''.
export function wrong(schema, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'expected an object';
  for (const k of schema.required ?? []) if (input[k] === undefined) return `${k} is missing`;
  for (const [k, v] of Object.entries(input)) {
    const want = schema.properties[k];
    if (!want) return `${k} is not something this skill takes`;
    const type = Number.isInteger(v) && want.type === 'integer' ? 'integer' : Array.isArray(v) ? 'array' : typeof v;
    if (want.type && type !== want.type) return `${k} should be a ${want.type}`;
    if (want.enum && !want.enum.includes(v)) return `${k} should be one of ${want.enum.join(', ')}`;
  }
  return '';
}
