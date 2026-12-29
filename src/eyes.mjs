// Seeing the screen: which window is in front, and a picture of that window alone. Never the whole screen, so nothing
// that happens to be open beside it is seen. Pictures stay in memory. When it may look is up to skills/screen.mjs.
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import { desktopCapturer, powerMonitor } from 'electron';

const REST = 60_000;  // the helper is closed after this long without a question
const AWAY = 120;     // seconds without touching the computer

// Windows only tells this to a program that asks its own functions, so a small helper does. When our own window is in
// front, or the desktop is, it takes the first ordinary window below it. It answers one line for every line it gets.
const HELPER = String.raw`
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -TypeDefinition @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class Front {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr GetTopWindow(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint how);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int what);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int what, out int value, int size);
  [StructLayout(LayoutKind.Sequential)] public struct Box { public int L, T, R, B; }
  [DllImport("dwmapi.dll", EntryPoint = "DwmGetWindowAttribute")] static extern int DwmBox(IntPtr h, int what, out Box b, int size);
  public static Box Where(IntPtr h) { Box b; DwmBox(h, 9, out b, 16); return b; }
  public static uint Pid(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }
  public static string Title(IntPtr h) { var s = new StringBuilder(600); GetWindowText(h, s, 600); return s.ToString(); }
  static bool Ordinary(IntPtr h, uint ours) {
    if (!IsWindowVisible(h) || IsIconic(h) || Pid(h) == ours || Title(h) == "") return false;
    var c = new StringBuilder(100); GetClassName(h, c, 100);
    if (c.ToString() == "Progman" || c.ToString() == "WorkerW" || c.ToString() == "Shell_TrayWnd") return false;
    int hidden; return DwmGetWindowAttribute(h, 14, out hidden, 4) != 0 || hidden == 0;
  }
  public static IntPtr Find(uint ours) {
    var h = GetForegroundWindow();
    if (h != IntPtr.Zero && Ordinary(h, ours)) return h;
    if (h != IntPtr.Zero && Pid(h) != ours) return IntPtr.Zero;
    for (h = GetTopWindow(IntPtr.Zero); h != IntPtr.Zero; h = GetWindow(h, 2))
      if ((GetWindowLong(h, -20) & 0x88) == 0 && Ordinary(h, ours)) return h;
    return IntPtr.Zero;
  }
}
'@
# Chrome and Opera do not say "Incognito" in the window's title, only in the name screen readers get, one level down.
$inner = @{}
function Inner($h) {
  $key = [string]$h.ToInt64()
  if (!$inner[$key]) {
    try {
      Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
      $walk = [Windows.Automation.TreeWalker]::RawViewWalker
      $c = $walk.GetFirstChild([Windows.Automation.AutomationElement]::FromHandle($h))
      for ($n = 0; $c -and $n -lt 8; $n++) {
        if ($c.Current.ClassName -like '*RootView' -and $c.Current.Name) { $inner[$key] = $c.Current.Name; break }
        $c = $walk.GetNextSibling($c)
      }
    } catch {}
  }
  [string]$inner[$key]
}
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $h = [Front]::Find([uint32]$line)
  if ($h -eq [IntPtr]::Zero) { 'null' } else {
    $b = [Front]::Where($h)
    $p = Get-Process -Id ([Front]::Pid($h)) -ErrorAction SilentlyContinue
    $in = if ($p.ProcessName -match '^(chrome|msedge|brave|opera|vivaldi|arc|chromium|comet|thorium|whale|dia|helium|browser|duckduckgo|maxthon)$') { Inner $h } else { '' }
    @{ id = [string]$h.ToInt64(); inner = $in; title = [Front]::Title($h); file = [string]$p.ProcessName; app = [string]$p.Description; x = $b.L; y = $b.T; width = $b.R - $b.L; height = $b.B - $b.T } | ConvertTo-Json -Compress
  }
  [Console]::Out.Flush()
}`;

export function eyes() {
  let helper, resting, asked = [];

  function wake() {
    const it = helper = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', HELPER], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    const gone = () => { if (helper !== it) return; helper = null; for (const done of asked.splice(0)) done(null); };
    it.on('error', gone);
    it.on('exit', gone);
    it.stdin.on('error', gone);
    readline.createInterface({ input: it.stdout }).on('line', (line) => {
      if (helper !== it) return;
      let seen = null;
      try { seen = JSON.parse(line); } catch {}
      asked.shift()?.(seen);
    });
  }

  function close() {
    clearTimeout(resting);
    const it = helper;
    helper = null;
    for (const done of asked.splice(0)) done(null);
    it?.kill();
  }

  return {
    can: process.platform === 'win32',
    away: () => powerMonitor.getSystemIdleState(AWAY) !== 'active',
    close,

    // The window they are working in, as { id, title, file, app }, for a browser also inner (its full name, with
    // "Incognito" when it is), and where it is in real pixels: { x, y, width, height }. Or null.
    front() {
      if (process.platform !== 'win32') return Promise.resolve(null);
      if (!helper) wake();
      clearTimeout(resting);
      resting = setTimeout(close, REST);
      const it = helper;
      return new Promise((done) => {
        // A helper that hangs is replaced the next time.
        const late = setTimeout(() => { if (helper === it) close(); }, 15_000);
        asked.push((seen) => { clearTimeout(late); done(seen && { ...seen, app: seen.app || seen.file || 'an app' }); });
        it.stdin.write(`${process.pid}\n`);
      });
    },

    // { data, width, height, mark } or null: a JPEG in base64, its size, and a tiny grey copy to tell whether anything changed.
    async picture(id, wide = 1100) {
      const all = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: wide, height: wide } });
      const image = all.find((s) => s.id.split(':')[1] === id)?.thumbnail;
      if (!image || image.isEmpty()) return null;
      const px = image.resize({ width: 32, height: 32, quality: 'good' }).toBitmap();
      const mark = Array.from({ length: px.length / 4 }, (_, i) => Math.round((px[i * 4] + px[i * 4 + 1] + px[i * 4 + 2]) / 3));
      return { data: image.toJPEG(75).toString('base64'), ...image.getSize(), mark };
    },
  };
}
