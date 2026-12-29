// Changes between the big screen and the small orb.
export default {
  name: 'big_screen',
  description: 'Your own window. big: your main screen, with their day, your activity and their notes as a living brain. small: only the orb in the corner, out of their way.',
  input: { properties: { size: { type: 'string', enum: ['big', 'small'] } }, required: ['size'] },
  match(text) {
    const t = text.trim().replace(/[.!?]+$/, '').replace(/^(?:please|hey jarvis,?|jarvis,?) /i, '');
    if (/^(?:(?:open|show|go to|back to)(?: me)? )?(?:the |your )?(?:big|main) screen$|^(?:go|get) big$/i.test(t)) return { size: 'big' };
    if (/^(?:close|hide|minimi[sz]e|shrink) (?:the |your )?(?:big|main) screen$|^(?:go|get) small$|^(?:shrink|minimi[sz]e)(?: yourself)?$/i.test(t)) return { size: 'small' };
    return null;
  },
  async run({ size }, ctx) {
    if (!ctx.size) throw new Error('there is no window here');
    await ctx.size(size);
    return size === 'big' ? 'Here it is.' : "I'll be in the corner.";
  },
};
