// Krypt Buddy: the window, the tray icon, and the wiring between the character, the mind and the skills.
import Anthropic from '@anthropic-ai/sdk';
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, safeStorage, screen, session, shell, Tray, utilityProcess } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Mind, MODELS } from './mind.mjs';
import { loadSkills } from './skills.mjs';
import { store } from './store.mjs';
import { findVault } from './vault.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const page = path.join(here, 'window', 'index.html');
// The first one no other app has taken.
const HOTKEYS = ['Control+Alt+K', 'Control+Alt+B', 'Control+Shift+Space', 'Alt+Shift+K'];
const SIZE = { width: 400, height: 620 };

let win, tray, mind, ears, hotkey;
const stores = new Map();
const keep = (name) => {
  if (!stores.has(name)) stores.set(name, store(path.join(app.getPath('userData'), 'buddy', `${name}.json`)));
  return stores.get(name);
};
const settings = () => ({ model: 'claude-opus-5-6', speak: true, voice: '', name: '', ...keep('settings').get() });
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
  win = new BrowserWindow({
    ...SIZE, ...place(), title: 'Krypt Buddy', show: false,
    frame: false, transparent: true, hasShadow: false, resizable: false, maximizable: false, fullscreenable: false,
    alwaysOnTop: true, skipTaskbar: true,
    webPreferences: { preload: path.join(here, 'preload.cjs'), sandbox: true, contextIsolation: true, backgroundThrottling: false },
  });
  win.setAlwaysOnTop(true, 'floating');
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.once('ready-to-show', () => win.showInactive());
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
    { label: 'Show or hide', click: () => (win.isVisible() ? win.hide() : show()) },
    { label: 'Settings', click: () => { show(true); send('settings'); } },
    { type: 'separator' },
    {
      label: 'Start with this computer', type: 'checkbox', checked: app.getLoginItemSettings(login()).openAtLogin,
      click: (i) => app.setLoginItemSettings({ ...login(), openAtLogin: i.checked }),
    },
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
  show();
  send('confirm', id, question);
});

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
  ready: () => ({ settings: facing(), broken: mind.broken }),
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
  fresh: () => mind.fresh(),
  hear: (audio) => (audio instanceof Float32Array ? listenWith(audio) : { error: 'there was no sound' }),
  save: async (patch) => {
    const next = {};
    for (const k of ['voice', 'name']) if (typeof patch[k] === 'string') next[k] = patch[k].trim().slice(0, 200);
    if (typeof patch.speak === 'boolean') next.speak = patch.speak;
    if (Object.hasOwn(MODELS, patch.model)) next.model = patch.model;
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
  link: openLink,
  hide: () => win.hide(),
};

function wire() {
  const url = pathToFileURL(page).href;
  const ours = (e) => e.senderFrame?.url === url;
  for (const [name, fn] of Object.entries(handlers)) ipcMain.handle(name, (e, ...a) => { if (ours(e)) return fn(...a); throw new Error('no'); });

  // Clicks go through the empty parts of the window to whatever is behind it.
  ipcMain.on('solid', (e, solid) => { if (ours(e) && process.platform !== 'linux') win.setIgnoreMouseEvents(!solid, { forward: true }); });

  let grip;
  ipcMain.on('drag', (e, phase) => {
    if (!ours(e)) return;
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
  const context = {
    root: app.getAppPath(),
    store: (name) => keep(name),
    notify: (text) => { show(); send('notify', text); },
    openLink,
    vault: findVault,
    openNote: (file) => shell.openExternal(`obsidian://open?path=${encodeURIComponent(file)}`),
  };
  const { model, name } = settings();
  mind = new Mind({ skills, client: await client(), model, name, confirm, context, facts: () => findVault()?.facts() ?? keep('facts').get('list') ?? [], brief: () => findVault()?.brief() ?? '' });
  mind.broken = broken;

  hotkey = HOTKEYS.find((k) => globalShortcut.register(k, () => { show(true); send('listen'); }));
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
  app.on('second-instance', () => show(true));
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => { globalShortcut.unregisterAll(); ears?.kill(); });
  app.whenReady().then(start).catch((e) => { dialog.showErrorBox('Krypt Buddy could not start', e.stack ?? String(e)); app.exit(1); });
}
