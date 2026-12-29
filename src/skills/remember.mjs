// Things the person asked the buddy to remember. Kept on this PC only, never in the shared brain.
export default {
  name: 'remember',
  description: 'Remember a lasting fact about the person for later conversations, list what you remember, or forget something. Only when they ask you to. Never passwords or keys.',
  input: {
    properties: {
      action: { type: 'string', enum: ['add', 'list', 'forget'] },
      fact: { type: 'string', description: 'The fact, as one short sentence. For forget: words from it.' },
    },
    required: ['action'],
  },

  match(text) {
    if (/^what do you (?:remember|know) about me\??$/i.test(text)) return { action: 'list' };
    const m = /^remember that (.{3,200})$/i.exec(text);
    return m ? { action: 'add', fact: m[1] } : null;
  },

  run({ action, fact }, ctx) {
    const box = ctx.store('facts');
    const facts = box.get('list') ?? [];
    if (action === 'list') return facts.length ? `Here's what I remember: ${facts.map((f) => f.replace(/\.$/, '')).join('; ')}.` : "You haven't asked me to remember anything yet.";
    if (!fact) throw new Error('I need to know what');
    if (action === 'forget') {
      const left = facts.filter((f) => !f.toLowerCase().includes(fact.toLowerCase()));
      if (left.length === facts.length) return "I didn't have anything like that.";
      box.set({ list: left });
      return 'Forgotten.';
    }
    if (facts.length >= 100) throw new Error('my memory is full, so forget something first');
    if (!facts.includes(fact)) box.set({ list: [...facts, fact] });
    return "Got it, I'll remember that.";
  },
};
