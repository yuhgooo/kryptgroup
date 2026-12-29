// Things the person asked the buddy to remember. Kept on this PC only, never in the shared brain: in Memory.md when
// there is a vault, otherwise in the app's own store.
function memory(ctx) {
  const v = ctx.vault?.();
  if (v) return { facts: v.facts(), add: (f) => v.addFact(f), forget: (words) => v.forget(words) };
  const box = ctx.store('facts'), facts = box.get('list') ?? [];
  return {
    facts,
    add: (f) => box.set({ list: [...facts, f] }),
    forget(words) {
      const left = facts.filter((f) => !f.toLowerCase().includes(words.toLowerCase()));
      if (left.length < facts.length) box.set({ list: left });
      return facts.length - left.length;
    },
  };
}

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

  // Facts from before there was a vault move into it.
  start(ctx) { ctx.vault?.()?.adopt(ctx.store('facts')); },

  run({ action, fact }, ctx) {
    const { facts, add, forget } = memory(ctx);
    if (action === 'list') return facts.length ? `Here's what I remember: ${facts.map((f) => f.replace(/\.$/, '')).join('; ')}.` : "You haven't asked me to remember anything yet.";
    if (!fact) throw new Error('I need to know what');
    if (action === 'forget') {
      return forget(fact) ? 'Forgotten.' : "I didn't have anything like that.";
    }
    if (facts.length >= 100) throw new Error('my memory is full, so forget something first');
    if (!facts.includes(fact)) add(fact);
    return "Got it, I'll remember that.";
  },
};
