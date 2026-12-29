// Krypt Buddy: the window, the tray icon, and the wiring between the character, the mind and the skills.
import Anthropic from '@anthropic-ai/sdk';
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, safeStorage, screen, session, shell, systemPreferences, Tray, utilityProcess } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { eyes } from './eyes.mjs';
import { Mind, MODELS } from './mind.mjs';
import { point } from './pointer.mjs';
import { scrub } from './secrets.mjs';
import { loadSkills } from './skills.mjs';
import { stopTimer, timers } from './skills/timer.mjs';
import { forecast } from './skills/weather.mjs';
import { store } from './store.mjs';
import { thinker } from './think.mjs';
import { findVault } from './vault.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const page = path.join(here, 'window', 'index.html');
// The first one no other app has taken.
const HOTKEYS = ['Control+Alt+K', 'Control+Alt+B', 'Control+Shift+Space', 'Alt+Shift+K'];
const SIZE = { width: 400, height: 620 };

let win, tray, mind, context, ears, hotkey, big = false, full = true, quitting = false, watching = null, unwatch = () => {};
const sight = eyes();
const stores = new Map();
const keep = (name) => {
  if (!stores.has(name)) stores.set(name, store(path.join(app.getPath('userData'), 'buddy', `${name}.json`)));
  return stores.get(name);
};
const settings = () => ({ model: 'claude-opus-5-6', speak: true, voice: '', name: '', look: 'orb', greeting: '', greet: 'open', motion: 'auto', start: 'big', town: '', ...keep('settings').get() });
const send = (...a) => { if (win && !win.isDestroyed()) win.webContents.send(...a); };

// ── Claude ──

async function savedKey() {
  const locked = settings().key;
  if (!locked) return '';
  try { return (await safeStorage.decryptStringAsync(Buffer.from(locked, 'base64'))).result; } catch { return ''; }
}

// A key saved in settings wins, then whatever this PC is already signed in with.
async function client() {
  const key = await savedKey();
  if (key) return new Anthropic({ apiKey: key, authToken: null });
  const signedIn = path.join(process.platform === 'win32' ? path.join(app.getPath('appData'), 'Anthropic') : path.join(os.homedir(), '.config', 'anthropic'), 'credentials', 'default.json');
  if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || fs.existsSync(signedIn)) return new Anthropic();
  return null;
}

// ── The window ──

function place() {
  const at = keep('settings').get('at');
  const spot = at && screen.getAllDisplays().some(({ workArea: a }) => at.x > a.x - SIZE.width / 2 && at.x < a.x + a.width - SIZE.width / 2 && at.y > a.y - SIZE.height / 2 && at.y < a.y + a.height - SIZE.height / 2);
  if (spot) return at;
  const { workArea: a } = screen.getPrimaryDisplay();
  return { x: a.x + a.width - SIZE.width - 8, y: a.y + a.height - SIZE.height };
}

function open() {
  big = settings().start !== 'small';
  win = new BrowserWindow({
    ...(big ? wide() : { ...SIZE, ...place() }), title: 'Krypt Buddy', show: false,
    frame: false, transparent: true, hasShadow: false, resizable: false, maximizable: false, fullscreenable: false,
    alwaysOnTop: !big, skipTaskbar: !big,
    webPreferences: { preload: path.join(here, 'preload.cjs'), sandbox: true, contextIsolation: true, backgroundThrottling: false },
  });
  if (!big) win.setAlwaysOnTop(true, 'floating');
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.once('ready-to-show', () => show(big));
  for (const e of ['show', 'hide']) win.on(e, () => { send('seen', e === 'show'); look(); }); // nothing to draw while hidden
  // Minimised, the big screen becomes the small orb. Closed, it waits in the tray, so timers go on.
  win.on('minimize', () => { if (big) setImmediate(() => { win.restore(); size('small', false); }); });
  win.on('close', (e) => { if (!quitting && big) { e.preventDefault(); win.hide(); } });
  win.on('query-session-end', () => { quitting = true; });
  screen.on('display-metrics-changed', () => { if (big && !win.isDestroyed()) win.setBounds(wide()); });
  win.loadFile(page);

  // The eyes follow the mouse, wherever it is.
  let last = '';
  const eyes = setInterval(() => {
    if (win.isDestroyed()) return clearInterval(eyes);
    if (!win.isVisible()) return;
    const c = screen.getCursorScreenPoint(), b = win.getBounds();
    const now = `${c.x - b.x},${c.y - b.y}`;
    if (now !== last) send('cursor', c.x - b.x, c.y - b.y);
    last = now;
  }, 60);
}

// ── Its two sizes: the big screen, and the small orb in the corner. One window, so a talk goes on through the change ──

function wide() {
  const { x, y } = place(), d = screen.getDisplayMatching({ ...SIZE, x, y }), { workArea: a, bounds: b } = d;
  // A taskbar that hides itself would not come back over a window that covers everything, so a line is left free.
  if (full) return a.height === b.height ? { ...a, height: a.height - 1 } : a;
  const width = Math.min(a.width, Math.max(1100, Math.min(1280, Math.round(a.width * .7)))), height = Math.min(a.height, Math.max(700, Math.min(800, Math.round(a.height * .8))));
  return { width, height, x: a.x + Math.round((a.width - width) / 2), y: a.y + Math.round((a.height - height) / 2) };
}

let left = () => {}, turning = null;
// calmly: the page first moves everything out of the way, for when they are looking at it.
function size(to, calmly = true) {
  if (turning) return turning.then(() => size(to, calmly));
  if ((to === 'big') === big) { show(big); return Promise.resolve(); }
  turning = change(to === 'big', calmly && win.isVisible()).finally(() => { turning = null; });
  return turning;
}
async function change(grow, calmly) {
  const next = grow ? wide() : { ...SIZE, ...place() }, small = grow ? win.getBounds() : next, large = grow ? next : win.getBounds();
  const from = { x: small.x - large.x, y: small.y - large.y }; // the small window, seen from the big one
  if (calmly) await new Promise((done) => { left = done; setTimeout(done, 1_500); send('leaving', grow, from); });
  big = grow;
  win.setAlwaysOnTop(!grow, 'floating');
  win.setSkipTaskbar(!grow);
  win.setIgnoreMouseEvents(false);
  win.setBounds(next);
  send('size', { big, full, from: grow && calmly ? from : null });
  look();
  show(grow);
}

// For what comes by itself: over their work only the small orb, never the big screen.
function come() {
  if (big && !win.isFocused()) { size('small', false); return; }
  show();
}

function show(focus) {
  if (!win || win.isDestroyed()) return;
  if (focus) { win.show(); win.focus(); } else win.showInactive();
}

function trayIcon() {
  // A small brass padlock, drawn here so there is no image file to keep.
  const n = 32, px = Buffer.alloc(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const r = Math.hypot(x - 15.5, y - 12);
    const body = x >= 5 && x <= 26 && y >= 13 && y <= 29;
    const hole = Math.hypot(x - 15.5, y - 19.5) < 2.8 || (Math.abs(x - 15.5) < 1.6 && y > 19 && y < 26);
    if ((body && !hole) || (y < 13 && r > 5.5 && r < 9.5)) px.set([0x3a, 0xb4, 0xff, 0xff], (y * n + x) * 4); // BGRA
  }
  return nativeImage.createFromBitmap(px, { width: n, height: n, scaleFactor: 2 });
}

function menu() {
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Talk', accelerator: hotkey, click: () => { show(true); send('listen'); } },
    { label: 'Big screen', click: () => size('big') },
    { label: 'Small orb', click: () => size('small') },
    { label: 'Show or hide', click: () => (win.isVisible() ? win.hide() : show(big)) },
    { label: 'Settings', click: () => { show(true); send('settings'); } },
    { type: 'separator' },
    {
      label: 'Start with this computer', type: 'checkbox', checked: app.getLoginItemSettings(login()).openAtLogin,
      click: (i) => app.setLoginItemSettings({ ...login(), openAtLogin: i.checked }),
    },
    ...(watching ? [{ label: 'Stop watching my screen', click: () => unwatch() }] : []),
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));
}
const login = () => (app.isPackaged ? {} : { path: process.execPath, args: [app.getAppPath()] });

// ── Hearing ──

const waiting = new Map();
function listenWith(audio) {
  if (!ears) {
    ears = utilityProcess.fork(path.join(here, 'ears.mjs'), [path.join(app.getPath('userData'), 'voice-model')], { serviceName: 'Krypt Buddy ears' });
    ears.on('message', ({ id, text, error, progress }) => {
      if (progress !== undefined) return send('ears', progress);
      waiting.get(id)?.({ text, error });
      waiting.delete(id);
    });
    ears.on('exit', () => {
      ears = null;
      for (const done of waiting.values()) done({ error: 'my hearing stopped working' });
      waiting.clear();
    });
  }
  return new Promise((done) => {
    const id = crypto.randomUUID();
    waiting.set(id, done);
    ears.postMessage({ id, audio });
  });
}

// ── What the window can ask for ──

const answers = new Map();
const confirm = (question) => new Promise((done) => {
  const id = crypto.randomUUID();
  const end = (yes) => { clearTimeout(t); answers.delete(id); done(yes === true); };
  const t = setTimeout(end, 60_000, false);
  answers.set(id, end);
  come();
  send('confirm', id, question);
});

// Something a skill did by itself, shown as one line with a button that takes it back.
const undos = new Map();
function noted(text, undo) {
  const id = crypto.randomUUID();
  undos.set(id, { text, undo });
  if (undos.size > 80) undos.delete(undos.keys().next().value);
  send('noted', id, text);
}

// Whether it is looking at the screen: shown above the buddy, and in the tray menu.
function sign(state) {
  if (state === watching) return;
  const turned = !state !== !watching;
  watching = state;
  send('watching', state);
  if (turned && tray) menu();
}

// ── What the big screen shows ──

const DOES = { web_search: 'Looking it up', open: 'Opening', timer: 'Timer', team: 'Reading the team notes', pc_status: 'Checking the computer', remember: 'Remembering', vault: 'In my notes', screen: 'Using my eyes', weather: 'Checking the weather', big_screen: 'Changing size' };
const VAULT = { search: 'Searching my notes', read: 'Reading a note', list: 'Going through my notes', tasks: 'Reading your list', capture: 'Taking a note', append: 'Adding to a note', write: 'Writing a note', edit: 'Changing a note', trash: 'Clearing a note away', open: 'Opening a note', setup: 'Making your vault' };

// Hears of every skill that is used, and tells the page.
function used(name, input = {}) {
  const said = ['note', 'target', 'label', 'town', 'fact', 'name', 'text', ...(name === 'vault' ? [] : ['action'])].map((k) => input[k]).find((v) => typeof v === 'string' && v.trim()) ?? '';
  const it = { id: crypto.randomUUID(), at: Date.now(), title: (name === 'vault' && VAULT[input.action]) || DOES[name] || name.replaceAll('_', ' '), detail: scrub(said).replace(/\s+/g, ' ').trim().slice(0, 90), state: 'running' };
  send('activity', it);
  return (out) => {
    let notes = [];
    if (name === 'vault') try { notes = input.action === 'read' ? [findVault()?.find(input.note)] : [...out.text.matchAll(/^Note "(.+)":$/gm)].map((m) => m[1]); } catch {}
    send('activity', { ...it, state: out.failed ? 'failed' : 'done', ms: Date.now() - it.at, notes: notes.filter(Boolean) });
  };
}

// While the big screen is up, notes that change on the disk, by it or in Obsidian, show at once.
let looking = null;
function look() {
  const dir = big && win.isVisible() ? findVault()?.dir : null;
  if (looking?.dir === dir) return;
  looking?.end();
  looking = null;
  if (!dir) return;
  const names = new Set();
  let soon;
  try {
    const eye = fs.watch(dir, { recursive: true }, (_, file) => {
      const name = file?.replaceAll('\\', '/');
      if (!name?.endsWith('.md') || /(?:^|\/)\./.test(name)) return;
      names.add(name.slice(0, -3));
      clearTimeout(soon);
      soon = setTimeout(() => { send('changed', [...names]); names.clear(); }, 400);
    });
    looking = { dir, end: () => { clearTimeout(soon); eye.close(); } };
    eye.on('error', () => { looking?.end(); looking = null; });
  } catch (e) { console.error(`Watching the vault: ${e.message}`); }
}

async function theirDay() {
  const { town } = settings();
  let tasks = [], weather = null;
  try { tasks = findVault()?.tasks() ?? []; } catch (e) { console.error(`The list: ${e.message}`); }
  if (town) try { weather = await forecast(town, context.fahrenheit); } catch (e) { console.error(`The weather: ${e.message}`); }
  return { tasks, weather, town };
}

const openLink = async (link) => {
  const url = new URL(link);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('only web addresses can be opened');
  await shell.openExternal(url.href);
};

const facing = () => {
  const { key, at, ...s } = settings();
  return { ...s, hasKey: Boolean(key), connected: Boolean(mind.client), models: MODELS, hotkey: hotkey?.replace('Control', 'Ctrl') };
};

const handlers = {
  ready: () => {
    let who = '';
    try { who = findVault()?.persona().props.name; } catch {}
    return { settings: facing(), broken: mind.broken, big, full, who: who || 'Krypt Buddy' };
  },
  ask: async (text) => {
    try {
      const said = String(text).slice(0, 20_000);
      const reply = await mind.ask(said, { text: (t) => send('text', t), skill: (n) => send('skill', n) });
      // A page that can't be written must not cost them the answer.
      if (reply) try { findVault()?.log(said, reply); } catch (e) { console.error(`Today's page: ${e.message}`); }
      return { text: reply };
    } catch (e) {
      console.error(e.cause ?? e);
      return { error: e.message };
    }
  },
  stop: () => mind.stop(),
  fresh: () => mind.fresh(true),
  hear: (audio) => (audio instanceof Float32Array ? listenWith(audio) : { error: 'there was no sound' }),
  save: async (patch) => {
    const next = {};
    for (const k of ['voice', 'name', 'greeting', 'town']) if (typeof patch[k] === 'string') next[k] = patch[k].trim().slice(0, 200);
    if (typeof patch.speak === 'boolean') next.speak = patch.speak;
    if (Object.hasOwn(MODELS, patch.model)) next.model = patch.model;
    if (['orb', 'lock'].includes(patch.look)) next.look = patch.look;
    if (['open', 'start'].includes(patch.greet)) next.greet = patch.greet;
    if (['auto', 'full'].includes(patch.motion)) next.motion = patch.motion;
    if (['big', 'small'].includes(patch.start)) next.start = patch.start;
    if (typeof patch.key === 'string') {
      const key = patch.key.trim();
      if (key && !(await safeStorage.isAsyncEncryptionAvailable())) throw new Error('This computer has no safe place to keep a key. Set ANTHROPIC_API_KEY instead.');
      next.key = key ? (await safeStorage.encryptStringAsync(key)).toString('base64') : '';
    }
    const before = settings();
    keep('settings').set(next);
    const now = settings();
    if (now.key !== before.key) mind.client = await client();
    if (now.key !== before.key || now.model !== before.model || now.name !== before.name) {
      Object.assign(mind, { model: now.model, name: now.name });
      mind.stop();
      mind.fresh();
    }
    return facing();
  },
  answer: (id, yes) => answers.get(id)?.(yes),
  undo: async (id) => {
    const it = undos.get(id);
    undos.delete(id);
    if (!it || (await it.undo()) === false) return false;
    mind.aside.push(`They took back this note of yours: ${it.text}`);
    return true;
  },
  unwatch: () => unwatch(),
  link: openLink,
  hide: () => win.hide(),
  size: (to) => size(to === 'big' ? 'big' : 'small'),
  left: () => left(),
  zoom: () => { if (!big) return; full = !full; win.setBounds(wide()); return full; },
  brain: () => findVault()?.web() ?? [],
  note: (name) => {
    const v = findVault(), it = v?.find(String(name));
    return it ? { name: it, text: v.read(it).slice(0, 40_000), at: fs.statSync(v.file(it)).mtimeMs } : null;
  },
  openNote: (name) => { const v = findVault(), it = v?.find(String(name)); if (it) return context.openNote(v.file(it)); },
  day: theirDay,
  tick: (note, text, done) => findVault()?.tick(String(note), String(text), done === true) ?? false,
  timers: () => timers(context),
  stopTimer: (id) => stopTimer(context, id),
};

function wire() {
  const url = pathToFileURL(page).href;
  const ours = (e) => e.senderFrame?.url === url;
  for (const [name, fn] of Object.entries(handlers)) ipcMain.handle(name, (e, ...a) => { if (ours(e)) return fn(...a); throw new Error('no'); });

  // Clicks go through the empty parts of the window to whatever is behind it.
  ipcMain.on('solid', (e, solid) => { if (ours(e) && !big && process.platform !== 'linux') win.setIgnoreMouseEvents(!solid, { forward: true }); });

  let grip;
  ipcMain.on('drag', (e, phase) => {
    if (!ours(e) || big) { grip = null; return; }
    const c = screen.getCursorScreenPoint(), b = win.getBounds();
    if (phase === 'start') grip = { x: c.x - b.x, y: c.y - b.y };
    else if (grip) win.setBounds({ ...SIZE, x: c.x - grip.x, y: c.y - grip.y });
    if (phase === 'end' && grip) { grip = null; const { x, y } = win.getBounds(); keep('settings').set({ at: { x, y } }); }
  });

  const mic = (wc, what, d) => wc === win?.webContents && what === 'media' && !(d?.mediaTypes ?? [d?.mediaType]).includes('video');
  session.defaultSession.setPermissionRequestHandler((wc, what, done, d) => done(mic(wc, what, d)));
  session.defaultSession.setPermissionCheckHandler((wc, what, _o, d) => mic(wc, what, d));
}

async function start() {
  const { skills, broken } = await loadSkills(path.join(here, 'skills'));
  for (const b of broken) console.error(`Skill ${b.file} was left out: ${b.why}`);
  context = {
    root: app.getAppPath(),
    store: (name) => keep(name),
    notify: (text) => { come(); send('notify', text); },
    size,
    fahrenheit: ['US', 'BS', 'BZ', 'KY', 'PW', 'LR', 'FM', 'MH'].includes(app.getLocaleCountryCode()),
    noted,
    eyes: sight,
    sign,
    awake: () => Boolean(mind.client),
    think: thinker(() => mind.client),
    point: async (at, label) => { if (big) await size('small'); point(at, label, settings().motion !== 'full' && systemPreferences.getAnimationSettings().prefersReducedMotion); },
    openLink,
    vault: findVault,
    openNote: (file) => shell.openExternal(`obsidian://open?path=${encodeURIComponent(file)}`),
  };
  const { model, name } = settings();
  // Notes that can't be read must not cost them the answer.
  const recent = () => { try { return findVault()?.recent() ?? ''; } catch (e) { console.error(`The last talks: ${e.message}`); return ''; } };
  mind = new Mind({ skills, client: await client(), model, name, confirm, used, context, facts: () => findVault()?.facts() ?? keep('facts').get('list') ?? [], brief: () => findVault()?.brief() ?? '', recent });
  mind.broken = broken;
  unwatch = () => skills.find((s) => s.name === 'screen')?.run({ action: 'stop' }, context);

  hotkey = HOTKEYS.find((k) => globalShortcut.register(k, () => { come(); win.focus(); send('listen'); }));
  if (!hotkey) console.error('Every shortcut is taken by another app, so none will wake the buddy.');

  wire();
  open();
  // Skills that carry on after a restart, once there is a window to speak through.
  win.webContents.once('did-finish-load', () => {
    for (const s of skills) try { s.start?.(context); } catch (e) { console.error(`${s.file}: ${e.message}`); }
  });

  tray = new Tray(trayIcon());
  tray.setToolTip('Krypt Buddy');
  tray.on('click', () => show(true));
  menu();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => (settings().start === 'small' ? show(true) : size('big')));
  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => { globalShortcut.unregisterAll(); ears?.kill(); sight.close(); });
  app.whenReady().then(start).catch((e) => { dialog.showErrorBox('Krypt Buddy could not start', e.stack ?? String(e)); app.exit(1); });
}
