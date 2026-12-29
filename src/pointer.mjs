// A glowing ring on the real screen, to show where something is. Clicks go straight through it, and it leaves by itself.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BrowserWindow, screen } from 'electron';

const PAGE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'window', 'point.html');
const STAYS = 10_000, SIZE = 320;
let win, going;

// at: { x, y } in real pixels, as Windows counts them.
export function point(at, label, still) {
  clearTimeout(going);
  win?.destroy();
  const spot = process.platform === 'win32' ? screen.screenToDipPoint({ x: Math.round(at.x), y: Math.round(at.y) }) : at;
  const it = win = new BrowserWindow({
    x: Math.round(spot.x - SIZE / 2), y: Math.round(spot.y - SIZE / 2), width: SIZE, height: SIZE, show: false,
    frame: false, transparent: true, hasShadow: false, resizable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true,
    webPreferences: { sandbox: true, contextIsolation: true },
  });
  it.setAlwaysOnTop(true, 'screen-saver');
  it.setIgnoreMouseEvents(true);
  it.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  it.webContents.on('will-navigate', (e) => e.preventDefault());
  it.once('ready-to-show', () => it.showInactive());
  it.on('closed', () => { if (win === it) win = null; });
  it.loadFile(PAGE, { query: { label, still: still ? '1' : '' } });
  going = setTimeout(() => { if (!it.isDestroyed()) it.destroy(); }, STAYS);
}
