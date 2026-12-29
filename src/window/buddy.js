// The character and the chat bubble.
import { stage } from './big.js';
import { greeting, USUAL } from './greeting.js';
import { orb } from './orb.js';
import { readout } from './readout.js';
import { WAKE } from './wake.js';

const { app } = window;
const $ = (id) => document.getElementById(id);
const panel = $('panel'), log = $('log'), words = $('words'), status = $('status'), buddy = $('buddy'), eyes = $('eyes'), mouth = $('mouth');

let settings = {}, busy = false, turn = 0;

// ── Looks: the hologram, or the padlock ──

const less = matchMedia('(prefers-reduced-motion: reduce)');
const calm = () => less.matches && settings.motion !== 'full';

const screen = stage(app, { calm: () => calm(), town: () => { showSettings(true); $('s-town').focus(); } });

let ball; // undefined until it is first wanted, null when this computer can't draw it
function dress() {
  if (settings.look !== 'lock' && ball === undefined) {
    try { ball = orb($('orb')); } catch (e) { console.error(e); ball = null; }
  }
  const on = Boolean(ball) && settings.look !== 'lock';
  document.body.dataset.look = on ? 'orb' : 'lock';
  document.body.toggleAttribute('data-calm', calm());
  ball?.calm(calm());
  ball?.mood(document.body.dataset.mood);
  if (on) ball.start(); else ball?.stop();
  screen.dress();
}
less.addEventListener('change', () => { if (settings.look) dress(); });
app.on('seen', (yes) => { screen.seen(yes); if (!yes) ball?.stop(); else if (settings.look) dress(); });

// Draws everything once where nobody sees it, before the hologram appears: the first time is slow, and would stutter.
async function warm() {
  if (settings.look === 'lock' || calm()) return;
  document.body.setAttribute('data-warm', '');
  panel.hidden = $('readout').hidden = false;
  const pen = $('readout').getContext('2d'), frame = () => new Promise(requestAnimationFrame);
  for (let i = 1; i < 12; i++) { readout(pen, WAKE * i / 12, WAKE); await frame(); }
  pen.clearRect(0, 0, 480, 480);
  $('readout').hidden = true;
  if (document.body.hasAttribute('data-warm')) panel.hidden = !screen.on; // unless it was opened for real meanwhile
  document.body.removeAttribute('data-warm');
}

// The hologram puts itself together. Done when it is all there, at once when there is nothing to show.
function wakeUp() {
  if (document.body.dataset.look !== 'orb' || calm()) return Promise.resolve();
  const over = $('readout'), pen = over.getContext('2d'), whole = ball.wake();
  over.hidden = false;
  return new Promise((done) => {
    let last = -1;
    const tick = () => {
      const t = ball.waking();
      if (t === last && document.body.dataset.look === 'orb') return requestAnimationFrame(tick); // nothing new to draw
      last = t;
      const going = t < whole && document.body.dataset.look === 'orb';
      pen.clearRect(0, 0, over.width, over.height);
      if (going) { readout(pen, t, whole); return requestAnimationFrame(tick); }
      over.hidden = true;
      done();
    };
    tick();
  });
}

// How loud it is, 0 to 1: you while it listens, or it while it talks.
function loud(level, lips = '') {
  mouth.style.transform = lips;
  ball?.level(level);
  screen.level(level);
}

// ── Mood ──

let called = 'Krypt Buddy'; // its name, shown while it rests
const NAP = 4 * 60_000;
let restTimer, napTimer;

function mood(name, text = called) {
  document.body.dataset.mood = name;
  ball?.mood(name);
  screen.mood(name);
  status.textContent = text;
  status.toggleAttribute('data-rest', text === called);
  $('state').textContent = text === called ? '' : text;
  clearTimeout(restTimer);
  clearTimeout(napTimer);
  if (name === 'happy') restTimer = setTimeout(mood, 2_000, 'idle');
  if (name === 'alarm') restTimer = setTimeout(mood, 6_000, 'idle');
  if (name === 'idle') napTimer = setTimeout(mood, NAP, 'sleepy');
}
const is = (...names) => names.includes(document.body.dataset.mood);
const rest = () => { if (!busy && !hearing && !talking()) mood('idle'); };

app.on('cursor', (x, y) => {
  if (ball) {
    const b = buddy.getBoundingClientRect(), dx = x - b.x - b.width / 2, dy = b.y + b.height / 2 - y, far = Math.max(300, Math.hypot(dx, dy));
    ball.look(dx / far, dy / far);
  }
  if (is('sleepy')) {
    const b = buddy.getBoundingClientRect();
    if (Math.hypot(x - b.x - b.width / 2, y - b.y - b.height / 2) < 160) mood('idle');
    return;
  }
  if (is('thinking')) { eyes.style.transform = ''; return; }
  const b = buddy.getBoundingClientRect();
  const dx = x - (b.x + b.width / 2), dy = y - (b.y + b.height * .58);
  const far = Math.hypot(dx, dy) || 1, reach = Math.min(1, far / 220);
  eyes.style.transform = `translate(${(dx / far) * reach * 6}px, ${(dy / far) * reach * 5}px)`;
});

// ── Clicks: only the drawn parts catch the mouse ──

let solid;
document.addEventListener('mousemove', (e) => {
  if (screen.on) return;
  const now = Boolean(grip) || Boolean(document.elementFromPoint(e.clientX, e.clientY)?.closest('.solid'));
  if (now !== solid) app.solid(solid = now);
});

let grip = null;
buddy.addEventListener('pointerdown', (e) => {
  if (e.button) return;
  buddy.setPointerCapture(e.pointerId);
  if (screen.on) return;
  grip = { x: e.screenX, y: e.screenY, moved: false };
  app.drag('start');
});
buddy.addEventListener('pointermove', (e) => {
  if (!grip) return;
  grip.moved ||= Math.hypot(e.screenX - grip.x, e.screenY - grip.y) > 5;
  if (grip.moved) app.drag('move');
});
buddy.addEventListener('pointerup', () => {
  if (!grip) return;
  const { moved } = grip;
  grip = null;
  if (moved) app.drag('end');
  else toggle();
});
buddy.addEventListener('pointercancel', () => { grip = null; app.drag('end'); });
buddy.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
buddy.addEventListener('contextmenu', () => { open(); showSettings(true); });

// ── The big screen: drag its brain around, click on a note to read it ──

$('who').textContent = '';
$('grow').addEventListener('click', () => app.size('big'));
$('to-small').addEventListener('click', () => app.size('small'));
$('to-window').addEventListener('click', () => app.zoom());
$('to-tray').addEventListener('click', () => app.hide());

const PARTS = '#bar, #day, #activity, #note, #panel, #watching';
let pull = null;
document.addEventListener('pointerdown', (e) => {
  if (!screen.on || e.button || e.target.closest(PARTS)) return;
  pull = { x: e.clientX, y: e.clientY, far: 0 };
  document.documentElement.setPointerCapture(e.pointerId);
});
document.addEventListener('pointermove', (e) => {
  if (!screen.on) return;
  if (pull) {
    const dx = e.clientX - pull.x, dy = e.clientY - pull.y;
    pull = { x: e.clientX, y: e.clientY, far: pull.far + Math.hypot(dx, dy) };
    if (pull.far > 5) screen.spin(dx, dy);
  } else document.body.toggleAttribute('data-note', Boolean(e.target.closest(PARTS) ? screen.hover(null) : screen.hover(e.clientX, e.clientY)));
});
document.addEventListener('pointerup', (e) => {
  const still = pull && pull.far <= 5;
  pull = null;
  if (!still) return;
  const name = screen.hover(e.clientX, e.clientY), b = buddy.getBoundingClientRect();
  if (name) screen.show(name);
  else if (Math.hypot(e.clientX - b.x - b.width / 2, e.clientY - b.y - b.height / 2) < b.width * .4) tap();
});
document.addEventListener('pointercancel', () => { pull = null; });
// On the big screen the character is there to talk to: the chat is always open.
function tap() {
  if (busy) app.stop();
  else if (talking()) { hush(); rest(); }
  else listen();
}

app.on('leaving', async (grow, small) => {
  if (screen.on) await screen.leave(small);
  document.body.toggleAttribute('data-moving', true); // unseen while the window jumps
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  app.left();
});
app.on('size', async ({ big, from }) => {
  document.body.removeAttribute('data-leaving');
  if (!big) panel.hidden = !busy && !hearing && !talking();
  screen.set(big, from);
  solid = undefined;
  if (big) { open(); log.scrollTop = log.scrollHeight; }
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  document.body.removeAttribute('data-moving');
  if (big) setTimeout(screen.arrive, from ? 350 : 0);
});
app.on('activity', screen.doing);
app.on('changed', screen.changed);

const hello = () => greeting(settings.greeting, settings.name);
function open() {
  if (is('sleepy')) mood('idle');
  const warm = document.body.hasAttribute('data-warm');
  document.body.removeAttribute('data-warm');
  if (!panel.hidden && !warm) return;
  panel.hidden = false;
  if (!log.childElementCount) {
    if (settings.connected || settings.greeting) add('it', hello());
    if (!settings.connected) add('it', `${settings.greeting ? '' : "Hi, I'm Krypt Buddy. "}Try "timer 5 minutes", "open notepad" or "who is working on what". To really talk with me, add a Claude API key in settings.`);
    mood('happy');
  }
  log.scrollTop = log.scrollHeight;
}
function toggle() {
  if (screen.on) return tap();
  if (panel.hidden) { open(); words.focus(); } else close();
}
function close() {
  if (hearing) hearing.cancel();
  hush();
  panel.hidden = !screen.on;
  rest();
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (hearing) hearing.cancel();
  else if (busy) app.stop();
  else if (talking()) { hush(); rest(); }
  else if (screen.on && !$('settings').hidden) showSettings(false);
  else if (screen.on) screen.closeNote();
  else close();
});

// ── The chat ──

function add(kind, text) {
  const p = document.createElement('p');
  p.className = kind;
  fill(p, text);
  log.append(p);
  while (log.childElementCount > 80) log.firstElementChild.remove();
  log.scrollTop = log.scrollHeight;
  return p;
}
// Text only, never HTML. Web addresses become links.
function fill(p, text) {
  p.replaceChildren(...text.split(/(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]])/).map((part, i) => {
    if (i % 2 === 0) return part;
    const a = document.createElement('a');
    a.textContent = part;
    a.addEventListener('click', () => app.link(part));
    return a;
  }));
}

const DOING = { web_search: 'Looking it up', open: 'Opening it', timer: 'Setting a timer', team: 'Reading the team notes', pc_status: 'Checking the computer', remember: 'Writing that down', vault: 'Looking through my notes', screen: 'Using my eyes', weather: 'Checking the weather', big_screen: 'One moment' };
let live = null;
app.on('text', (t) => {
  if (!live) return;
  live.text += t;
  live.p ??= add('it', '');
  const low = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  fill(live.p, live.text);
  if (low) log.scrollTop = log.scrollHeight;
  speakNew(live);
});
app.on('skill', (name) => { if (busy) mood('thinking', DOING[name] ?? `Using ${name.replaceAll('_', ' ')}`); });

async function ask(text) {
  if (!text || busy) return;
  open();
  showSettings(false);
  hush();
  add('you', text);
  busy = true;
  const mine = live = { text: '', spoken: 0, turn: ++turn };
  mood('thinking', 'Thinking');
  const r = await app.ask(text).catch((e) => ({ error: e.message }));
  busy = false;
  live = null;
  if (r.error) {
    add('it bad', r.error);
    speak(r.error);
  } else if (mine.p) speakNew(mine, true);
  else add('it', r.text || 'Stopped.');
  if (!talking()) mood(r.error || !r.text ? 'idle' : 'happy');
}
$('say').addEventListener('submit', (e) => {
  e.preventDefault();
  if (busy) return;
  const text = words.value.trim();
  words.value = '';
  ask(text);
});

app.on('confirm', (id, question) => {
  open();
  const card = document.createElement('div');
  card.className = 'ask';
  card.append(question);
  const row = document.createElement('div');
  for (const [label, kind, yes] of [['No', 'quiet', false], ['Yes', 'main', true]]) {
    const b = document.createElement('button');
    b.className = kind;
    b.textContent = label;
    b.addEventListener('click', () => { app.answer(id, yes); row.remove(); card.append(yes ? ' Yes.' : ' No.'); });
    row.append(b);
  }
  card.append(row);
  log.append(card);
  log.scrollTop = log.scrollHeight;
});

app.on('noted', (id, text) => {
  const p = add('noted', `Noted: ${text}`), b = document.createElement('button');
  b.className = 'quiet';
  b.textContent = 'Undo';
  b.addEventListener('click', async () => {
    b.remove();
    const gone = await app.undo(id).catch(() => false);
    p.classList.toggle('undone', gone);
    p.append(gone ? ' Taken back.' : ' That one was changed or gone already.');
  });
  p.append(b);
  log.scrollTop = log.scrollHeight;
});

// Always on show while it can see the screen, also with the chat closed. One click ends it.
const EYES = { watching: 'Watching', looking: 'Looking', teaching: 'Learning', waiting: 'Say when done', skipping: 'Not looking', away: 'Resting', full: 'Done for today', stuck: "Can't reach Claude" };
app.on('watching', (state) => {
  $('watching').hidden = !state;
  $('watching').dataset.state = state ?? '';
  $('watching').lastElementChild.textContent = EYES[state] ?? '';
});
$('watching').addEventListener('click', async () => {
  await app.unwatch();
  if (!panel.hidden) add('it', "I've stopped watching.");
});

app.on('notify', (text) => {
  open();
  screen.timers();
  add('it', text);
  mood('alarm', 'Reminder');
  speak(text, 'alarm');
});

// ── Speaking ──

const synth = window.speechSynthesis;
const talking = () => synth.speaking || synth.pending;
let flap;

function speak(text, as = 'talking') {
  if (!settings.speak || !text.trim()) return;
  const u = new SpeechSynthesisUtterance(text.replace(/https?:\/\/(?:www\.)?([^\s/]+)\S*/g, '$1'));
  const v = synth.getVoices().find((x) => x.name === settings.voice);
  if (v) u.voice = v;
  u.rate = 1.08;
  u.onstart = () => {
    if (!busy && !hearing) mood(as, as === 'alarm' ? 'Reminder' : 'Talking');
    clearInterval(flap);
    flap = setInterval(() => { const open = Math.random(); loud(.15 + open * .75, `scale(${.75 + Math.random() * .75}, ${.7 + open * .9})`); }, 95);
  };
  u.onend = u.onerror = () => {
    if (talking()) return;
    clearInterval(flap);
    loud(0);
    if (!is('alarm')) rest();
  };
  synth.speak(u);
}
// Reads each sentence as soon as it is whole, while the rest is still being written.
function speakNew(it, last) {
  const left = it.text.slice(it.spoken);
  const end = last ? left.length : [...left.matchAll(/[.!?]["')]?\s|\n/g)].reduce((n, m) => m.index + m[0].length, 0);
  if (!end) return;
  it.spoken += end;
  speak(left.slice(0, end));
}
function hush() {
  synth.cancel();
  clearInterval(flap);
  loud(0);
}

// ── Listening: stops by itself once you go quiet ──

const QUIET = 1_300, PATIENCE = 7_000, LONGEST = 45_000;
let hearing = null;

async function listen() {
  if (hearing) return hearing.done();
  if (busy) return;
  open();
  showSettings(false);
  hush();
  let end;
  const over = new Promise((r) => { end = r; });
  hearing = { done: () => end('done'), cancel: () => end('cancel') };
  mood('listening', 'Listening');
  let mic, sound;
  try {
    mic = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true } });
    sound = new AudioContext();
    const meter = sound.createAnalyser();
    meter.fftSize = 1024;
    sound.createMediaStreamSource(mic).connect(meter);
    const tape = new MediaRecorder(mic);
    const bits = [];
    tape.ondataavailable = (e) => bits.push(e.data);
    const stopped = new Promise((r) => { tape.onstop = r; });
    tape.start();

    const buf = new Float32Array(meter.fftSize), from = performance.now();
    let floor = .01, spoke = 0, heard = 0;
    const watch = setInterval(() => {
      meter.getFloatTimeDomainData(buf);
      const level = Math.sqrt(buf.reduce((s, v) => s + v * v, 0) / buf.length), now = performance.now();
      if (level > Math.max(.012, floor * 2.5)) { if (++heard >= 3) spoke = now; } else { heard = 0; floor = Math.min(.05, floor * .95 + level * .05); }
      loud(level * 7, `scale(${1 + Math.min(.7, level * 6)})`);
      if (spoke ? now - spoke > QUIET : now - from > PATIENCE) end(spoke ? 'done' : 'silence');
      if (now - from > LONGEST) end('done');
    }, 50);

    const how = await over;
    clearInterval(watch);
    loud(0);
    tape.stop();
    await stopped;
    hearing = null;
    if (how === 'cancel') return rest();
    if (!spoke) { add('it', "I didn't hear anything."); return mood('idle'); }

    busy = true;
    mood('thinking', 'Working out what you said');
    const whole = await sound.decodeAudioData(await new Blob(bits).arrayBuffer());
    const small = new OfflineAudioContext(1, Math.ceil(whole.duration * 16_000), 16_000);
    const src = small.createBufferSource();
    src.buffer = whole;
    src.connect(small.destination);
    src.start();
    const { text, error } = await app.hear((await small.startRendering()).getChannelData(0));
    busy = false;
    if (error) throw new Error(error);
    if (!text) { add('it', "I couldn't make that out. Try again?"); return mood('idle'); }
    await ask(text);
  } catch (e) {
    busy = false;
    const why = { NotAllowedError: "I'm not allowed to use the microphone. Check the privacy settings of this computer.", NotFoundError: "I can't find a microphone." };
    add('it bad', why[e.name] ?? `Listening did not work: ${e.message}`);
    mood('idle');
  } finally {
    hearing = null;
    mic?.getTracks().forEach((t) => t.stop());
    sound?.close();
  }
}
$('mic').addEventListener('click', listen);
app.on('listen', listen);
app.on('ears', (percent) => { if (busy && percent < 100) status.textContent = `Getting my hearing ready, once only: ${percent}%`; });

// ── Settings ──

function showSettings(on) {
  $('settings').hidden = !on;
  log.hidden = $('say').hidden = on;
  $('gear').setAttribute('aria-expanded', on);
  if (!on) { log.scrollTop = log.scrollHeight; return; }
  $('s-key').value = '';
  $('s-key').placeholder = settings.hasKey ? 'A key is saved' : 'sk-ant-...';
  $('s-key-note').textContent = settings.hasKey || !settings.connected
    ? 'Kept encrypted on this computer. Get one at platform.claude.com. Usage is billed to that account.'
    : 'Already signed in on this computer, so you can leave this empty.';
  $('s-forget').hidden = !settings.hasKey;
  $('s-model').replaceChildren(...Object.entries(settings.models).map(([id, label]) => new Option(label, id, false, id === settings.model)));
  $('s-voice').replaceChildren(new Option('Default', ''), ...synth.getVoices().map((v) => new Option(v.name, v.name, false, v.name === settings.voice)));
  $('s-name').value = settings.name;
  $('s-look').value = settings.look;
  $('s-motion').value = settings.motion;
  $('s-motion-note').textContent = less.matches ? 'Animations are turned off on this computer, so I keep still unless you pick Always move.' : '';
  $('s-greeting').value = settings.greeting;
  $('s-greeting').placeholder = USUAL;
  $('s-greet').value = settings.greet;
  $('s-start').value = settings.start;
  $('s-town').value = settings.town;
}
async function save(patch) {
  try { settings = await app.save(patch); return true; } catch (e) {
    showSettings(false);
    add('it bad', e.message.replace(/^Error invoking.*?Error: /, ''));
    return false;
  }
}
$('gear').addEventListener('click', () => showSettings($('settings').hidden));
$('settings').addEventListener('submit', async (e) => {
  e.preventDefault();
  const key = $('s-key').value.trim();
  $('s-key').value = '';
  const before = hello(), still = calm();
  if (!(await save({ model: $('s-model').value, voice: $('s-voice').value, name: $('s-name').value, look: $('s-look').value, motion: $('s-motion').value, greeting: $('s-greeting').value, greet: $('s-greet').value, start: $('s-start').value, town: $('s-town').value, ...(key && { key }) }))) return;
  dress();
  screen.fresh();
  showSettings(false);
  add('it', key ? 'Key saved. Ask me anything.' : hello() === before ? 'Saved.' : `Saved. I'll greet you with: ${hello()}`);
  mood('happy');
  if (still && !calm()) wakeUp(); // show what they just switched on
});
$('s-forget').addEventListener('click', async () => { if (await save({ key: '' })) showSettings(true); });
$('mute').addEventListener('click', async () => {
  await save({ speak: !settings.speak });
  $('mute').setAttribute('aria-pressed', settings.speak);
  if (!settings.speak) { hush(); rest(); }
});
$('fresh').addEventListener('click', async () => {
  if (busy) app.stop();
  await app.fresh();
  hush();
  showSettings(false);
  log.replaceChildren();
  add('it', 'Fresh start. What next?');
  mood('idle');
  words.focus();
});
$('close').addEventListener('click', close);
app.on('settings', () => { open(); showSettings(true); });

// ── Hello ──

const first = await app.ready();
settings = first.settings;
$('who').textContent = status.textContent = called = first.who;
status.toggleAttribute('data-rest', true);
if (first.big) screen.set(true);
else document.body.dataset.size = 'small';
await warm();
dress();
$('mic').title = settings.hotkey ? `Talk (${settings.hotkey})` : 'Talk';
$('mute').setAttribute('aria-pressed', settings.speak);
if (!screen.on) app.solid(solid = false);
if (screen.on) open();
const awake = wakeUp();
if (screen.on) setTimeout(screen.arrive, calm() ? 0 : 2_600); // while the hologram is still putting itself together
if (first.broken.length) {
  open();
  for (const b of first.broken) add('it bad', `The skill in ${b.file} did not load: ${b.why}`);
}
if (settings.greet === 'start') { // the voices load a moment after the page, and the chosen one has to be there to be used
  if (!synth.getVoices().length) await new Promise((r) => { synth.addEventListener('voiceschanged', r, { once: true }); setTimeout(r, 2_000); });
}
await awake;
if (!busy && !hearing && !talking() && !is('alarm')) {
  mood('happy');
  if (settings.greet === 'start') { open(); speak(hello()); }
}
