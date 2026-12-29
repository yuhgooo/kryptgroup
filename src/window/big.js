// The big screen around the character: the notes as a living brain, their day at the left, what Jarvis is doing at the
// right. The chat and the character stay the ones of the small window; see buddy.js.
import { brain } from './brain.js';
import { panels } from './panels.js';

const $ = (id) => document.getElementById(id);
const FLIGHT = 520; // ms the orb takes between the corner and the middle
const FRESH = 5 * 60_000;

// town() opens the settings where the town is filled in.
export function stage(app, { calm, town }) {
  const buddy = $('buddy');
  let flight, home, web, side, on = false, seen = true, up = false; // web: undefined until it is wanted, null when this computer can't draw it

  const tell = (work) => work.catch((e) => console.error(e));
  const does = {
    tick: (note, text, done) => tell(app.tick(note, text, done)),
    open: (name) => tell(app.openNote(name)),
    show: (name) => tell(show(name)),
    stop: (id) => tell(app.stopTimer(id).then(clocks)),
    town,
  };
  async function show(name) {
    const note = await app.note(name);
    if (!note) return;
    side.note(note);
    web?.use(note.name, 'read');
  }
  const clocks = async () => side.timers(await app.timers());
  const day = async () => { const d = await app.day(); side.day(d); };
  const notes = async () => web?.notes(await app.brain());
  const fresh = () => tell(Promise.all([clocks(), day(), notes()]));

  // Where the orb rests, wherever it is flying just now.
  function middle() {
    const still = buddy.offsetWidth / 2, [, , , , dx = 0, dy = 0] = getComputedStyle(buddy).transform.match(/-?[\d.]+(?:e-?\d+)?/g)?.map(Number) ?? [];
    return flight?.playState === 'running' ? home : home = { x: buddy.offsetLeft + still + dx, y: buddy.offsetTop + buddy.offsetHeight / 2 + dy };
  }

  // The brain goes around the orb, between the panels and above the chat.
  function fit() {
    if (!on || !web) return;
    const { x, y } = middle(), size = buddy.offsetWidth / 2, wide = innerWidth;
    web.fit({ x, y, orb: size * .8, rx: Math.max(size * 1.35, Math.min(x, wide - x) - Math.min(330, wide * .25)), ry: Math.max(size * 1.1, y - 56) });
  }
  const run = () => { if (!web) return; web.calm(calm()); if (on && seen && up) web.start(); else web.stop(); };
  const speed = () => web?.rate(calm() ? 10 : !document.hasFocus() ? 30 : /thinking|talking|listening|alarm/.test(document.body.dataset.mood) ? 120 : 60);
  for (const e of ['focus', 'blur']) addEventListener(e, speed);
  addEventListener('resize', fit);

  // Where the middle of the orb is in the small window, whose corner is at x, y here.
  const corner = ({ x, y }) => (document.body.dataset.look === 'orb' ? { x: x + 282, y: y + 502 } : { x: x + 320, y: y + 540 });
  function fly(small, back) {
    const rest = getComputedStyle(buddy).transform.replace('none', ''), at = middle(), size = buddy.offsetWidth, to = corner(small), less = (document.body.dataset.look === 'orb' ? 216 : 128) / size;
    const there = `translate(${to.x - at.x}px, ${to.y - at.y}px) ${rest} scale(${less})`;
    const here = `translate(0px, 0px) ${rest} scale(1)`, [from, end] = back ? [there, here] : [here, there];
    return buddy.animate([{ transform: from }, { transform: end }], { duration: calm() ? 1 : FLIGHT, easing: 'cubic-bezier(.45, 0, .15, 1)', fill: back ? 'none' : 'forwards' });
  }
  return {
    get on() { return on; },
    // Puts the page in the size its window has just got. from: where the small window was, for the orb to come out of.
    set(big, from) {
      on = big;
      document.body.dataset.size = big ? 'big' : 'small';
      flight?.cancel();
      if (!big) { up = false; run(); return; }
      side ??= panels(document, does);
      if (web === undefined) try { web = brain($('brain'), $('names')); } catch (e) { console.error(e); web = null; }
      fit();
      speed();
      fresh();
      if (from) flight = fly(from, true);
    },
    // Everything comes on, once the orb is there.
    arrive() {
      if (!on || up) return;
      up = true;
      fit();
      run();
      if (!calm()) web?.wake();
      side.arrive();
    },
    // Everything goes, and the orb flies to where the small window will be. Done when the window can change.
    async leave(to) {
      side.note(null);
      side.leave();
      document.body.toggleAttribute('data-leaving', true);
      flight = fly(to, false);
      await flight.finished.catch(() => {});
    },
    seen(yes) { seen = yes; run(); if (yes && on) fresh(); },
    dress: run,
    mood(name) { web?.mood(name); speed(); },
    level: (v) => web?.level(v),
    hover: (x, y) => (on ? web?.hover(x, y) ?? null : null),
    spin: (dx, dy) => web?.spin(dx, dy),
    show: (name) => tell(show(name)),
    closeNote: () => side?.note(null),
    fresh: () => { if (on) fresh(); },
    timers: () => { if (on) tell(clocks()); },
    // What Jarvis does, and the notes it does it with.
    doing(it) {
      if (!side) return;
      side.doing(it);
      for (const n of it.notes ?? []) web?.use(n, 'read');
      if (it.state !== 'running') tell(clocks());
    },
    // Notes that changed on the disk, by Jarvis or in Obsidian.
    async changed(names) {
      if (!on) return;
      await tell(Promise.all([day(), notes()]));
      for (const n of names) web?.use(n, 'write');
    },
    every: setInterval(() => { if (on && seen) tell(Promise.all([day(), clocks()])); }, FRESH),
  };
}
