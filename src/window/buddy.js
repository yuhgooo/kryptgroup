// The character and the chat bubble.
const { app } = window;
const $ = (id) => document.getElementById(id);
const panel = $('panel'), log = $('log'), words = $('words'), status = $('status'), buddy = $('buddy'), eyes = $('eyes'), mouth = $('mouth');

let settings = {}, busy = false, turn = 0;

// ── Mood ──

const REST = 'Krypt Buddy';
const NAP = 4 * 60_000;
let restTimer, napTimer;

function mood(name, text = REST) {
  document.body.dataset.mood = name;
  status.textContent = text;
  clearTimeout(restTimer);
  clearTimeout(napTimer);
  if (name === 'happy') restTimer = setTimeout(mood, 2_000, 'idle');
  if (name === 'alarm') restTimer = setTimeout(mood, 6_000, 'idle');
  if (name === 'idle') napTimer = setTimeout(mood, NAP, 'sleepy');
}
const is = (...names) => names.includes(document.body.dataset.mood);
const rest = () => { if (!busy && !hearing && !talking()) mood('idle'); };

app.on('cursor', (x, y) => {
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
  const now = Boolean(grip) || Boolean(document.elementFromPoint(e.clientX, e.clientY)?.closest('.solid'));
  if (now !== solid) app.solid(solid = now);
});

let grip = null;
buddy.addEventListener('pointerdown', (e) => {
  if (e.button) return;
  buddy.setPointerCapture(e.pointerId);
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

function open() {
  if (is('sleepy')) mood('idle');
  if (!panel.hidden) return;
  panel.hidden = false;
  if (!log.childElementCount) {
    add('it', settings.connected
      ? `Hi${settings.name ? ` ${settings.name}` : ''}. What do you need?`
      : 'Hi, I\'m Krypt Buddy. Try "timer 5 minutes", "open notepad" or "who is working on what". To really talk with me, add a Claude API key in settings.');
    mood('happy');
  }
  log.scrollTop = log.scrollHeight;
}
function toggle() {
  if (panel.hidden) { open(); words.focus(); } else close();
}
function close() {
  if (hearing) hearing.cancel();
  hush();
  panel.hidden = true;
  rest();
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (hearing) hearing.cancel();
  else if (busy) app.stop();
  else if (talking()) { hush(); rest(); }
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

const DOING = { web_search: 'Looking it up', open: 'Opening it', timer: 'Setting a timer', team: 'Reading the team notes', pc_status: 'Checking the computer', remember: 'Writing that down', vault: 'Looking through my notes' };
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

app.on('notify', (text) => {
  open();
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
    flap = setInterval(() => { mouth.style.transform = `scale(${.75 + Math.random() * .75}, ${.7 + Math.random() * .9})`; }, 95);
  };
  u.onend = u.onerror = () => {
    if (talking()) return;
    clearInterval(flap);
    mouth.style.transform = '';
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
  mouth.style.transform = '';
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
    let floor = .01, spoke = 0, loud = 0;
    const watch = setInterval(() => {
      meter.getFloatTimeDomainData(buf);
      const level = Math.sqrt(buf.reduce((s, v) => s + v * v, 0) / buf.length), now = performance.now();
      if (level > Math.max(.012, floor * 2.5)) { if (++loud >= 3) spoke = now; } else { loud = 0; floor = Math.min(.05, floor * .95 + level * .05); }
      mouth.style.transform = `scale(${1 + Math.min(.7, level * 6)})`;
      if (spoke ? now - spoke > QUIET : now - from > PATIENCE) end(spoke ? 'done' : 'silence');
      if (now - from > LONGEST) end('done');
    }, 50);

    const how = await over;
    clearInterval(watch);
    mouth.style.transform = '';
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
  if (!(await save({ model: $('s-model').value, voice: $('s-voice').value, name: $('s-name').value, ...(key && { key }) }))) return;
  showSettings(false);
  add('it', key ? 'Key saved. Ask me anything.' : 'Saved.');
  mood('happy');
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
$('mic').title = settings.hotkey ? `Talk (${settings.hotkey})` : 'Talk';
$('mute').setAttribute('aria-pressed', settings.speak);
app.solid(solid = false);
mood('happy');
if (first.broken.length) {
  open();
  for (const b of first.broken) add('it bad', `The skill in ${b.file} did not load: ${b.why}`);
}
