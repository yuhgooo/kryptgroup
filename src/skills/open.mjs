// Opens installed apps and websites.
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const SITE = /^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:[/?#]\S*)?$/i;
const FILES = /\.(?:exe|msi|bat|cmd|ps1|lnk|txt|docx?|pdf|png|jpe?g|zip|js|py)$/i;
const isSite = (t) => SITE.test(t) && !FILES.test(t);

let apps;
async function installed() {
  if (apps) return apps;
  const { stdout } = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | ConvertTo-Json -Compress'], { windowsHide: true, timeout: 20_000, maxBuffer: 1 << 24 });
  apps = [JSON.parse(stdout)].flat().filter((a) => a.Name && a.AppID && !/^https?:/i.test(a.AppID));
  setTimeout(() => { apps = undefined; }, 10 * 60_000).unref?.(); // Notice newly installed apps.
  return apps;
}

export function best(list, want) {
  const plain = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const w = plain(want);
  if (!w) return undefined;
  const score = (n) => (n === w ? 4 : n.startsWith(`${w} `) ? 3 : ` ${n} `.includes(` ${w} `) ? 2 : w.length > 3 && n.includes(w) ? 1 : 0);
  return list.map((a) => ({ a, s: score(plain(a.Name)) - (/uninstall|readme|\bhelp\b/i.test(a.Name) ? 5 : 0) }))
    .filter((x) => x.s > 0).sort((x, y) => y.s - x.s || x.a.Name.length - y.a.Name.length)[0]?.a;
}

export default {
  name: 'open',
  description: 'Open an app installed on this computer by its name, or a website by its address.',
  input: {
    properties: { what: { type: 'string', description: 'An app name like "Spotify", or an address like "youtube.com"' } },
    required: ['what'],
  },

  match(text) {
    const m = /^(?:please )?(?:open|launch|start)(?: up)? (?:the )?(.{2,60}?)(?: app)?[.!]?$/i.exec(text);
    // Longer sentences ("open the door in my game and...") are for the AI.
    return m && (isSite(m[1]) || m[1].split(/\s+/).length <= 3) && !/\b(?:timer|vault|(?:daily|today'?s) (?:note|page))\b/i.test(m[1]) ? { what: m[1] } : null;
  },

  async run({ what }, ctx) {
    if (isSite(what)) {
      const url = new URL(/^https?:/i.test(what) ? what : `https://${what}`);
      await ctx.openLink(url.href);
      return `Opened ${url.hostname}.`;
    }
    if (process.platform === 'darwin') {
      await exec('open', ['-a', what]).catch(() => { throw new Error(`I can't find an app called ${what}`); });
      return `Opened ${what}.`;
    }
    if (process.platform !== 'win32') throw new Error('I can only open websites on this system so far');
    const app = best(await installed(), what);
    if (!app) throw new Error(`I can't find an app called ${what}`);
    spawn('explorer.exe', [`shell:AppsFolder\\${app.AppID}`], { detached: true, stdio: 'ignore' }).unref();
    return `Opening ${app.Name}.`;
  },
};
