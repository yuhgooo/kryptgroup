import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parse } from '../src/window/panels.js';

describe('note parse()', () => {
  it('handles empty and non-string input', () => {
    assert.deepEqual(parse(''), []);
    assert.deepEqual(parse(null), []);
    assert.deepEqual(parse(undefined), []);
  });

  it('strips YAML frontmatter at the top', () => {
    const out = parse('---\ntitle: Garden\ntags: [home, spring]\n---\n\n# Garden\nPlant peas.');
    assert.deepEqual(out, [
      { type: 'heading', level: 1, runs: [{ type: 'text', text: 'Garden' }] },
      { type: 'para', runs: [{ type: 'text', text: 'Plant peas.' }] },
    ]);
  });

  it('omits query, base and dataview code blocks but keeps other code', () => {
    const md = [
      'Before',
      '```dataview',
      'TABLE file.name FROM "Projects"',
      '```',
      '```query',
      'tag:#todo',
      '```',
      '```base',
      'views: []',
      '```',
      '```js',
      'const x = 1;',
      '```',
      'After',
    ].join('\n');
    const out = parse(md);
    assert.deepEqual(out, [
      { type: 'para', runs: [{ type: 'text', text: 'Before' }] },
      { type: 'code', lang: 'js', text: 'const x = 1;' },
      { type: 'para', runs: [{ type: 'text', text: 'After' }] },
    ]);
  });

  it('drops standalone and inline ![[embeds]]', () => {
    const md = '![[photo.png]]\n\nLook at ![[sketch.webp]] this note.';
    assert.deepEqual(parse(md), [
      { type: 'para', runs: [{ type: 'text', text: 'Look at this note.' }] },
    ]);
  });

  it('parses headings, bullets, tasks, bold, code and wikilinks', () => {
    const md = [
      '## Plan',
      '- Buy **tea** and `filters`',
      '- [ ] Water [[Projects/Garden|the garden]]',
      '- [x] Read [[Inbox]]',
      'Check [[Ideas#Spring|spring ideas]].',
    ].join('\n');
    assert.deepEqual(parse(md), [
      { type: 'heading', level: 2, runs: [{ type: 'text', text: 'Plan' }] },
      {
        type: 'bullet',
        runs: [
          { type: 'text', text: 'Buy ' },
          { type: 'bold', text: 'tea' },
          { type: 'text', text: ' and ' },
          { type: 'code', text: 'filters' },
        ],
      },
      {
        type: 'task',
        done: false,
        runs: [
          { type: 'text', text: 'Water ' },
          { type: 'link', target: 'Projects/Garden', label: 'the garden' },
        ],
      },
      {
        type: 'task',
        done: true,
        runs: [
          { type: 'text', text: 'Read ' },
          { type: 'link', target: 'Inbox', label: 'Inbox' },
        ],
      },
      {
        type: 'para',
        runs: [
          { type: 'text', text: 'Check ' },
          { type: 'link', target: 'Ideas', label: 'spring ideas' },
          { type: 'text', text: '.' },
        ],
      },
    ]);
  });

  it('handles CRLF, tilde fences, uppercase skip langs and unclosed markup', () => {
    const md = '---\r\na: 1\r\n---\r\n~~~DATAVIEW\r\nLIST\r\n~~~\r\nKeep **unclosed and `tick safely.';
    assert.deepEqual(parse(md), [
      { type: 'para', runs: [{ type: 'text', text: 'Keep **unclosed and `tick safely.' }] },
    ]);
  });
});
