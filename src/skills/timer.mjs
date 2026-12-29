// Timers and reminders. They are kept on disk, so they survive a restart.
const UNIT = { s: 1, m: 60, h: 3600 };
const LENGTH = String.raw`(?:\d+(?:\.\d+)?|an?)\s*(?:seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h)\b`;
const SPAN = `${LENGTH}(?:\\s*(?:and\\s*)?${LENGTH})*`;

const seconds = (text) => [...text.matchAll(/(\d+(?:\.\d+)?|\ban?)\s*([smh])/gi)]
  .reduce((sum, [, n, u]) => sum + (/^an?$/i.test(n) ? 1 : Number(n)) * UNIT[u.toLowerCase()], 0);

function lasts(s) {
  const part = (n, word) => (n ? `${n} ${word}${n === 1 ? '' : 's'}` : '');
  s = Math.max(1, Math.round(s));
  return [part(Math.floor(s / 3600), 'hour'), part(Math.floor(s / 60) % 60, 'minute'), part(s % 60, 'second')].filter(Boolean).slice(0, 2).join(' and ');
}

const running = new Map();
const all = (ctx) => ctx.store('timers').get('list') ?? [];
const save = (ctx, list) => ctx.store('timers').set({ list });

function arm(ctx, t) {
  running.set(t.id, setTimeout(() => {
    running.delete(t.id);
    save(ctx, all(ctx).filter((x) => x.id !== t.id));
    ctx.notify(t.label ? `Reminder: ${t.label}.` : `Time's up. That was ${lasts(t.seconds)}.`);
  }, Math.max(0, t.at - Date.now())));
}

// For the big screen, which shows them running down.
export const timers = (ctx) => all(ctx).map(({ id, label, at, seconds: s }) => ({ id, label, at, seconds: s }));
export function stopTimer(ctx, id) {
  clearTimeout(running.get(id));
  running.delete(id);
  save(ctx, all(ctx).filter((t) => t.id !== id));
}

export default {
  name: 'timer',
  description: 'Set, list or cancel timers and reminders. For a reminder at a clock time, work out the seconds until then.',
  input: {
    properties: {
      action: { type: 'string', enum: ['set', 'list', 'cancel'] },
      seconds: { type: 'number', description: 'How long from now. Only for set.' },
      label: { type: 'string', description: 'What to remind them of, as a short phrase. For cancel: which one; leave out for all.' },
    },
    required: ['action'],
  },

  match(text) {
    const t = text.replace(/[.!?]+$/, '');
    const is = (re) => new RegExp(`^(?:please )?${re}$`, 'i').exec(t);
    if (is('(?:cancel|stop|clear) (?:the |my |all )*timers?')) return { action: 'cancel' };
    if (is("(?:show |list |what are )?(?:the |my )?timers")) return { action: 'list' };
    let m = is(`(?:(?:set|start) )?(?:a )?timer (?:for )?(${SPAN})`) ?? is(`(?:set|start) (?:a )?(${SPAN}) timer`) ?? is(`(${SPAN}) timer`);
    if (m) return { action: 'set', seconds: seconds(m[1]) };
    m = is(`remind me in (${SPAN}) (?:to |about )?(.+)`);
    if (m) return { action: 'set', seconds: seconds(m[1]), label: m[2] };
    m = is(`remind me (?:to |about )?(.+) in (${SPAN})`);
    if (m) return { action: 'set', seconds: seconds(m[2]), label: m[1] };
    return null;
  },

  start(ctx) { for (const t of all(ctx)) arm(ctx, t); },

  run({ action, seconds: s, label }, ctx) {
    const list = all(ctx);
    if (action === 'list') {
      if (!list.length) return 'No timers running.';
      return list.map((t) => `${t.label || 'Timer'}: ${lasts((t.at - Date.now()) / 1000)} left.`).join(' ');
    }
    if (action === 'cancel') {
      const gone = list.filter((t) => !label || t.label?.toLowerCase().includes(label.toLowerCase()));
      if (!gone.length) return 'There was no timer to cancel.';
      for (const t of gone) { clearTimeout(running.get(t.id)); running.delete(t.id); }
      save(ctx, list.filter((t) => !gone.includes(t)));
      return gone.length === 1 ? 'Cancelled it.' : `Cancelled ${gone.length} timers.`;
    }
    if (!(s > 0)) throw new Error('it needs a length');
    if (s > 14 * 86400) throw new Error('two weeks is the longest I can do');
    const t = { id: crypto.randomUUID(), at: Date.now() + s * 1000, seconds: s, label };
    save(ctx, [...list, t]);
    arm(ctx, t);
    return label ? `Okay, I'll remind you in ${lasts(s)}: ${label}.` : `Timer set for ${lasts(s)}.`;
  },
};
