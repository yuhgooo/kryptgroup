// Smooth movement: which of the screen's refreshes to draw on, and values that glide instead of jump.

// Says, for each refresh, whether to draw. Pictures are always the same number of refreshes apart: 60 a second on a
// 144 Hz screen would otherwise be 2, 3, 2, 3 apart, which looks like stutter. When the computer can't keep up
// (a game is running, say) it draws half as often, which is steadier than being late, and tries again later.
export function pace() {
  let last = 0, drawn = 0, refresh = 1000 / 60, gaps = [], late = 0, eased = 0;
  const due = (now, rate) => {
    const gap = now - last;
    last = now;
    if (gap > 1 && gap < 100) gaps.push(gap);
    if (gaps.length === 40) { refresh = gaps.sort((a, b) => a - b)[8]; gaps = []; } // the quick ones: the others were late
    const every = Math.max(1, Math.round(1000 / (now < eased ? rate / 2 : rate) / refresh)), gone = now - drawn;
    if (gone < (every - .5) * refresh) return 0;
    drawn = now;
    late += (Number(gone > (every + .75) * refresh) - late) * .006; // about a second of being late, not one hiccup
    if (late > .35) { eased = now + 15_000; late = 0; }
    return Math.min(100, gone) / 1000; // seconds since the last picture
  };
  due.from = (now) => { last = drawn = now; };
  return due;
}

// Pulls value.at towards goal like a spring that never overshoots: it sets off gently and lands gently, however long
// a frame took. stiff: about 4 / stiff seconds until it is there.
export function glide(value, goal, stiff, seconds) {
  const off = value.at - goal, push = (value.go + stiff * off) * seconds, left = Math.exp(-stiff * seconds);
  value.at = goal + (off + push) * left;
  value.go = (value.go - stiff * push) * left;
  return value.at;
}

// In the shaders: time starts again after ROUND seconds, because a graphics card counts too coarsely for a time that
// grows for days, and movement would get jerky. even() turns so-many-times-a-second into the nearest one that comes
// out whole after ROUND, so nobody sees it start again; swing() is a sine at so many radians a second.
export const ROUND = 1000;
export const EVEN = `
float even(float often) { return floor(often * ${ROUND}. + .5) / ${ROUND}.; }
float swing(float time, float speed, float from) { return sin(fract(time * even(speed / 6.2831853)) * 6.2831853 + from); }
`;
