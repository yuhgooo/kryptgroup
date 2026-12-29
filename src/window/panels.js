// Big-screen panels: your day, timers, live activity and note reader.

const SVG = 'http://www.w3.org/2000/svg';
const SKIP_LANG = new Set(['query', 'base', 'dataview']);
const MAX_FEED = 40;
const TICK_KEEP_MS = 6_000;
const FOLD_MS = 320;
const NOTE_OUT_MS = 260;

// ── Markdown parsing (pure, tested in Node) ──

const INLINE_RE = /!\[\[[^\]\n]*\]\]|\[\[([^\]\n|]+?)(?:\|([^\]\n]*))?\]\]|`([^`\n]+)`|\*\*([^*\n]+?)\*\*/g;

function parseInline(raw) {
  const runs = [];
  const pushText = (text) => {
    if (!text) return;
    const prev = runs[runs.length - 1];
    if (prev && prev.type === 'text') prev.text += text;
    else runs.push({ type: 'text', text });
  };
  let at = 0;
  for (const m of raw.matchAll(INLINE_RE)) {
    if (m.index > at) pushText(raw.slice(at, m.index));
    if (m[0].startsWith('![[')) {
      // Skip Obsidian embeds and avoid leaving a doubled space behind.
      const prev = runs[runs.length - 1];
      if (prev && prev.type === 'text' && prev.text.endsWith(' ') && raw[m.index + m[0].length] === ' ') {
        prev.text = prev.text.slice(0, -1);
      }
    } else if (m[1] !== undefined) {
      const target = m[1].split('#')[0].trim();
      const label = (m[2] !== undefined ? m[2] : target).trim() || target;
      if (target) runs.push({ type: 'link', target, label });
    } else if (m[3] !== undefined) {
      runs.push({ type: 'code', text: m[3] });
    } else if (m[4] !== undefined) {
      runs.push({ type: 'bold', text: m[4] });
    }
    at = m.index + m[0].length;
  }
  if (at < raw.length) pushText(raw.slice(at));
  return runs;
}

const hasVisibleText = (runs) => runs.some((r) => r.type !== 'text' || r.text.trim() !== '');

export function parse(input) {
  if (typeof input !== 'string' || !input) return [];
  const lines = input.replace(/\r\n?/g, '\n').split('\n');
  let i = 0;

  // Strip YAML frontmatter between leading --- lines.
  if (/^---[ \t]*$/.test(lines[0])) {
    for (let j = 1; j < lines.length; j++) {
      if (/^(?:---|\.\.\.)[ \t]*$/.test(lines[j])) { i = j + 1; break; }
    }
  }

  const blocks = [];
  let para = [];
  const flush = () => {
    if (!para.length) return;
    const runs = parseInline(para.join(' ').trim());
    if (hasVisibleText(runs)) blocks.push({ type: 'para', runs });
    para = [];
  };

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code blocks.
    const fence = line.match(/^[ \t]*(`{3,}|~{3,})[ \t]*([^\s`~]*)/);
    if (fence) {
      flush();
      const mark = fence[1][0], minLen = fence[1].length;
      const lang = (fence[2] || '').toLowerCase();
      const body = [];
      i++;
      while (i < lines.length) {
        if (new RegExp(`^[ \\t]*${mark}{${minLen},}[ \\t]*$`).test(lines[i])) { i++; break; }
        body.push(lines[i]);
        i++;
      }
      if (!SKIP_LANG.has(lang)) blocks.push({ type: 'code', lang, text: body.join('\n') });
      continue;
    }

    if (!line.trim()) { flush(); i++; continue; }

    const h = line.match(/^(#{1,6})[ \t]+(.+?)[ \t]*$/);
    if (h) {
      flush();
      const runs = parseInline(h[2]);
      if (hasVisibleText(runs)) blocks.push({ type: 'heading', level: h[1].length, runs });
      i++;
      continue;
    }

    const task = line.match(/^[ \t]*[-*+][ \t]+\[([ xX])\][ \t]+(.*)$/);
    if (task) {
      flush();
      const runs = parseInline(task[2].trim());
      if (hasVisibleText(runs)) blocks.push({ type: 'task', done: task[1] !== ' ', runs });
      i++;
      continue;
    }

    const bullet = line.match(/^[ \t]*[-*+][ \t]+(.*)$/);
    if (bullet) {
      flush();
      const runs = parseInline(bullet[1].trim());
      if (hasVisibleText(runs)) blocks.push({ type: 'bullet', runs });
      i++;
      continue;
    }

    // Standalone embed line: skip without breaking surrounding prose.
    if (/^[ \t]*!\[\[[^\]\n]*\]\][ \t]*$/.test(line)) { flush(); i++; continue; }

    para.push(line.trim());
    i++;
  }
  flush();
  return blocks;
}

// ── Small DOM & SVG helpers ──

function make(doc, tag, cls, text) {
  const el = doc.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}

function svg(doc, tag, attrs = {}) {
  const el = doc.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

function iconCross(doc) {
  const s = svg(doc, 'svg', { viewBox: '0 0 20 20', 'aria-hidden': 'true' });
  s.append(svg(doc, 'path', { d: 'M5.5 5.5l9 9M14.5 5.5l-9 9' }));
  return s;
}

function iconCheck(doc) {
  const s = svg(doc, 'svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' });
  s.append(svg(doc, 'path', { d: 'M3.5 8.5l3 3 6-6.5' }));
  return s;
}

const WEATHER_PATHS = {
  sun: (doc) => [
    svg(doc, 'circle', { cx: 12, cy: 12, r: 4 }),
    svg(doc, 'path', { d: 'M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M18.7 5.3l-1.8 1.8M7.1 16.9l-1.8 1.8' }),
  ],
  moon: (doc) => [
    svg(doc, 'path', { d: 'M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z' }),
  ],
  cloud: (doc) => [
    svg(doc, 'path', { d: 'M7 18h10.2a3.8 3.8 0 0 0 .5-7.6A5.2 5.2 0 0 0 7.4 9.2 4.2 4.2 0 0 0 7 18z' }),
  ],
  partly: (doc) => [
    svg(doc, 'path', { d: 'M10.2 5.8a3.2 3.2 0 0 1 5.6 2.1M11 2.2v1.6M17.2 4.5l-1.1 1.1M19.5 10h-1.6' }),
    svg(doc, 'path', { d: 'M6.5 18.5h9.5a3.5 3.5 0 0 0 .4-7 4.7 4.7 0 0 0-9.1-1A3.9 3.9 0 0 0 6.5 18.5z' }),
  ],
  fog: (doc) => [
    svg(doc, 'path', { d: 'M6.8 13.5h10.4a3.3 3.3 0 0 0 .4-6.6 4.6 4.6 0 0 0-9-.9 3.6 3.6 0 0 0-1.8 7.5zM5 17h14M7.5 20h9' }),
  ],
  drizzle: (doc) => [
    svg(doc, 'path', { d: 'M6.8 14h10.4a3.3 3.3 0 0 0 .4-6.6 4.6 4.6 0 0 0-9-.9A3.6 3.6 0 0 0 6.8 14zM8.5 17.5l-.6 1.5M12.5 17.5l-.6 1.5M16.5 17.5l-.6 1.5' }),
  ],
  rain: (doc) => [
    svg(doc, 'path', { d: 'M6.8 13.5h10.4a3.3 3.3 0 0 0 .4-6.6 4.6 4.6 0 0 0-9-.9 3.6 3.6 0 0 0-1.8 7.5zM8.5 16.5l-1.2 4M12.8 16.5l-1.2 4M17 16.5l-1.2 4' }),
  ],
  snow: (doc) => [
    svg(doc, 'path', { d: 'M6.8 13.5h10.4a3.3 3.3 0 0 0 .4-6.6 4.6 4.6 0 0 0-9-.9 3.6 3.6 0 0 0-1.8 7.5z' }),
    svg(doc, 'path', { d: 'M8.5 17v3M7 18.5h3M15.5 17v3M14 18.5h3M12 19.5v2M11 20.5h2' }),
  ],
  storm: (doc) => [
    svg(doc, 'path', { d: 'M6.8 13.5h10.4a3.3 3.3 0 0 0 .4-6.6 4.6 4.6 0 0 0-9-.9 3.6 3.6 0 0 0-1.8 7.5zM13 14.5l-2.5 4h3L11 22' }),
  ],
};

function weatherIcon(doc, kind, cls = 'w-icon') {
  const s = svg(doc, 'svg', { viewBox: '0 0 24 24', class: cls, 'aria-hidden': 'true' });
  const draw = WEATHER_PATHS[kind] || WEATHER_PATHS.cloud;
  for (const node of draw(doc)) s.append(node);
  return s;
}

const pad2 = (n) => String(n).padStart(2, '0');

function formatClockTime(d) {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatDate(d) {
  const wd = d.toLocaleDateString('en-GB', { weekday: 'short' }).toUpperCase();
  const day = pad2(d.getDate());
  const mon = d.toLocaleDateString('en-GB', { month: 'short' }).toUpperCase();
  return `${wd} · ${day} ${mon} ${d.getFullYear()}`;
}

function formatStamp(ms) {
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const time = formatClockTime(d);
  if (sameDay) return `Today, ${time}`;
  const day = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return `${day}, ${time}`;
}

function formatLeft(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`;
}

function formatTook(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 10_000) return `${(ms / 1000).toFixed(1)} s`;
  if (ms < 60_000) return `${Math.round(ms / 1000)} s`;
  const m = Math.floor(ms / 60_000);
  const s = Math.round((ms % 60_000) / 1000);
  return `${m}m ${pad2(s)}s`;
}

function splitNoteName(name = '') {
  const clean = String(name).replace(/\\/g, '/');
  const idx = clean.lastIndexOf('/');
  if (idx < 0) return { folder: '', title: clean };
  return { folder: clean.slice(0, idx), title: clean.slice(idx + 1) };
}

function noteLabel(name = '') {
  return splitNoteName(name).title;
}

// ── Panels controller ──

export function panels(root, does = {}) {
  const dayEl = root.getElementById('day');
  const actEl = root.getElementById('activity');
  const noteEl = root.getElementById('note');
  const reduced = root.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)');
  const isCalm = () => Boolean(reduced?.matches) || root.body.hasAttribute('data-calm');

  // ── Left panel: clock, weather, to-do ──

  const secClock = make(root, 'div', 'p-sec p-clock');
  secClock.append(make(root, 'h2', 'p-head', 'LOCAL TIME'));
  const dialWrap = make(root, 'div', 'clock-dial');
  const dialR = 68;
  const dialC = 2 * Math.PI * dialR;
  const dialSvg = svg(root, 'svg', { viewBox: '0 0 160 160', class: 'clock-svg', 'aria-hidden': 'true' });
  dialSvg.append(svg(root, 'circle', { cx: 80, cy: 80, r: 53, class: 'clock-inner' }));
  dialSvg.append(svg(root, 'circle', { cx: 80, cy: 80, r: dialR, class: 'clock-track' }));
  for (let t = 0; t < 60; t++) {
    const a = (t / 60) * Math.PI * 2 - Math.PI / 2;
    const major = t % 5 === 0;
    const inner = major ? 58 : 62;
    const outer = 66;
    dialSvg.append(svg(root, 'line', {
      x1: (80 + Math.cos(a) * inner).toFixed(2),
      y1: (80 + Math.sin(a) * inner).toFixed(2),
      x2: (80 + Math.cos(a) * outer).toFixed(2),
      y2: (80 + Math.sin(a) * outer).toFixed(2),
      class: major ? 'clock-tick major' : 'clock-tick',
    }));
  }
  const dialArc = svg(root, 'circle', {
    cx: 80, cy: 80, r: dialR, class: 'clock-arc',
    'stroke-dasharray': dialC.toFixed(2),
    'stroke-dashoffset': dialC.toFixed(2),
    transform: 'rotate(-90 80 80)',
  });
  dialSvg.append(dialArc);
  const dialPip = svg(root, 'g', { class: 'clock-pip', transform: 'rotate(0 80 80)' });
  dialPip.append(svg(root, 'circle', { cx: 80, cy: 80 - dialR, r: 2.3 }));
  dialSvg.append(dialPip);

  const dialFace = make(root, 'div', 'clock-face');
  const timeEl = make(root, 'div', 'clock-time', '--:--');
  const secsEl = make(root, 'div', 'clock-sec', '00');
  dialFace.append(timeEl, secsEl);
  dialWrap.append(dialSvg, dialFace);
  const dateEl = make(root, 'div', 'clock-date', '');
  secClock.append(dialWrap, dateEl);

  const secWeather = make(root, 'div', 'p-sec p-weather');
  const weatherHead = make(root, 'div', 'p-head-row');
  const weatherTitle = make(root, 'h2', 'p-head', 'WEATHER');
  const weatherTown = make(root, 'span', 'p-meta', '');
  weatherHead.append(weatherTitle, weatherTown);
  const weatherBody = make(root, 'div', 'weather-body');
  secWeather.append(weatherHead, weatherBody);

  const secTasks = make(root, 'div', 'p-sec p-tasks');
  const tasksHead = make(root, 'div', 'p-head-row');
  tasksHead.append(make(root, 'h2', 'p-head', 'TO-DO'));
  const tasksCount = make(root, 'span', 'p-meta', '');
  tasksHead.append(tasksCount);
  const tasksList = make(root, 'ul', 'task-list');
  secTasks.append(tasksHead, tasksList);

  dayEl.replaceChildren(secClock, secWeather, secTasks);

  // Clock ticks itself cleanly every second.
  function updateClock() {
    const now = new Date();
    const s = now.getSeconds();
    timeEl.textContent = formatClockTime(now);
    secsEl.textContent = pad2(s);
    dateEl.textContent = formatDate(now);
    dialArc.setAttribute('stroke-dashoffset', (dialC * (1 - s / 60)).toFixed(2));
    dialPip.setAttribute('transform', `rotate(${(s * 6).toFixed(1)} 80 80)`);
  }
  updateClock();
  const clockInterval = setInterval(updateClock, 1000);

  // Track ticked tasks for 6 s before folding them away.
  const pendingTicks = new Map(); // key -> { task, hideAt, waitId, foldId, li }
  const taskKey = (t) => `${t.name}\0${t.text}`;
  let currentTasks = [];

  function syncTaskCount() {
    const left = [...tasksList.querySelectorAll('.task-item:not(.done)')].length;
    tasksCount.textContent = left ? String(left) : '';
    if (!tasksList.querySelector('.task-item')) {
      tasksList.replaceChildren(make(root, 'li', 'p-empty', 'Nothing on your list.'));
    }
  }

  function scheduleHide(key, li, task) {
    const rec = { task, li, waitId: null, foldId: null };
    pendingTicks.set(key, rec);
    rec.waitId = setTimeout(() => {
      rec.waitId = null;
      if (isCalm()) {
        pendingTicks.delete(key);
        li.remove();
        syncTaskCount();
        return;
      }
      li.classList.add('folding');
      rec.foldId = setTimeout(() => {
        pendingTicks.delete(key);
        li.remove();
        syncTaskCount();
      }, FOLD_MS);
    }, TICK_KEEP_MS);
  }

  function cancelHide(key) {
    const rec = pendingTicks.get(key);
    if (!rec) return;
    clearTimeout(rec.waitId);
    clearTimeout(rec.foldId);
    pendingTicks.delete(key);
  }

  function buildTaskRow(task) {
    const key = taskKey(task);
    const li = make(root, 'li', 'task-item');
    const check = make(root, 'button', 'task-check');
    check.type = 'button';
    check.setAttribute('role', 'checkbox');
    check.setAttribute('aria-label', `Done: ${task.text}`);
    const ticked = pendingTicks.has(key);
    check.setAttribute('aria-checked', String(ticked));
    if (ticked) {
      li.classList.add('done');
      check.append(iconCheck(root));
    }

    const body = make(root, 'div', 'task-body');
    const textEl = make(root, 'span', 'task-text', task.text);
    const noteBtn = make(root, 'button', 'task-note', noteLabel(task.name));
    noteBtn.type = 'button';
    noteBtn.title = task.name;
    noteBtn.addEventListener('click', () => does.show?.(task.name));
    body.append(textEl, noteBtn);

    check.addEventListener('click', () => {
      const done = check.getAttribute('aria-checked') !== 'true';
      check.setAttribute('aria-checked', String(done));
      li.classList.toggle('done', done);
      li.classList.remove('folding');
      check.replaceChildren(...(done ? [iconCheck(root)] : []));
      if (done) {
        cancelHide(key);
        scheduleHide(key, li, task);
      } else {
        cancelHide(key);
      }
      syncTaskCount();
      does.tick?.(task.name, task.text, done);
    });

    li.append(check, body);
    return li;
  }

  function renderWeather(weather, town) {
    weatherTown.textContent = weather?.town || town || '';
    weatherBody.replaceChildren();
    if (!town) {
      const btn = make(root, 'button', 'p-link', 'Add your town for the weather');
      btn.type = 'button';
      btn.addEventListener('click', () => does.town?.());
      weatherBody.append(btn);
      return;
    }
    if (!weather) {
      weatherBody.append(make(root, 'p', 'p-empty', 'No weather right now'));
      return;
    }
    const unit = weather.unit ?? '°C';
    const top = make(root, 'div', 'w-now');
    top.append(weatherIcon(root, weather.kind, 'w-icon-big'));
    const tempWrap = make(root, 'div', 'w-temp-wrap');
    tempWrap.append(make(root, 'div', 'w-temp', `${Math.round(weather.now)}${unit}`));
    const meta = make(root, 'div', 'w-meta');
    meta.append(
      make(root, 'span', '', `H ${Math.round(weather.high)}°  L ${Math.round(weather.low)}°`),
      make(root, 'span', '', `Feels ${Math.round(weather.feels)}°`),
    );
    tempWrap.append(meta);
    top.append(tempWrap);
    weatherBody.append(top);

    if (Array.isArray(weather.next) && weather.next.length) {
      const strip = make(root, 'div', 'w-next');
      for (const slot of weather.next.slice(0, 5)) {
        const col = make(root, 'div', 'w-slot');
        col.append(
          make(root, 'span', 'w-at', slot.at),
          weatherIcon(root, slot.kind, 'w-icon'),
          make(root, 'span', 'w-t', `${Math.round(slot.temp)}°`),
        );
        strip.append(col);
      }
      weatherBody.append(strip);
    }
  }

  function day({ tasks = [], weather = null, town = '' } = {}) {
    renderWeather(weather, town);
    currentTasks = Array.isArray(tasks) ? tasks : [];
    const seen = new Set();
    const frag = root.createDocumentFragment();
    for (const task of currentTasks) {
      const key = taskKey(task);
      seen.add(key);
      const pending = pendingTicks.get(key);
      if (pending) {
        frag.append(pending.li);
      } else {
        frag.append(buildTaskRow(task));
      }
    }
    // Keep any still-pending ticked task visible until its 6 s runs out.
    for (const [key, rec] of pendingTicks) {
      if (!seen.has(key)) frag.append(rec.li);
    }
    tasksList.replaceChildren(frag);
    syncTaskCount();
  }

  // ── Right panel: timers and live activity ──

  const secTimers = make(root, 'div', 'p-sec p-timers');
  secTimers.hidden = true;
  secTimers.append(make(root, 'h2', 'p-head', 'TIMERS'));
  const timersList = make(root, 'div', 'timer-list');
  secTimers.append(timersList);

  const secFeed = make(root, 'div', 'p-sec p-feed');
  secFeed.append(make(root, 'h2', 'p-head', 'ACTIVITY'));
  const feedList = make(root, 'ul', 'feed-list');
  feedList.append(make(root, 'li', 'p-empty', 'Quiet for now.'));
  secFeed.append(feedList);

  actEl.replaceChildren(secTimers, secFeed);

  const timerR = 16;
  const timerC = 2 * Math.PI * timerR;
  let timerRows = [];
  let timerTick = null;

  function paintTimers() {
    const now = Date.now();
    for (const row of timerRows) {
      const leftMs = Math.max(0, row.at - now);
      const totalMs = Math.max(1000, row.seconds * 1000);
      const frac = Math.max(0, Math.min(1, leftMs / totalMs));
      row.arc.setAttribute('stroke-dashoffset', (timerC * (1 - frac)).toFixed(2));
      row.leftEl.textContent = formatLeft(leftMs);
      row.el.classList.toggle('done', leftMs === 0);
    }
  }

  function timers(list = []) {
    clearInterval(timerTick);
    timerTick = null;
    const items = Array.isArray(list) ? list : [];
    secTimers.hidden = items.length === 0;
    timerRows = [];
    const frag = root.createDocumentFragment();
    for (const t of items) {
      const el = make(root, 'div', 'timer-row');
      const ring = svg(root, 'svg', { viewBox: '0 0 40 40', class: 'timer-svg', 'aria-hidden': 'true' });
      ring.append(svg(root, 'circle', { cx: 20, cy: 20, r: timerR, class: 'timer-track' }));
      const arc = svg(root, 'circle', {
        cx: 20, cy: 20, r: timerR, class: 'timer-arc',
        'stroke-dasharray': timerC.toFixed(2),
        'stroke-dashoffset': '0',
        transform: 'rotate(-90 20 20)',
      });
      ring.append(arc);

      const info = make(root, 'div', 'timer-info');
      const leftEl = make(root, 'span', 'timer-left', '00:00');
      const labelEl = make(root, 'span', 'timer-label', t.label || 'Timer');
      info.append(leftEl, labelEl);

      const stopBtn = make(root, 'button', 'timer-stop');
      stopBtn.type = 'button';
      stopBtn.title = 'Stop timer';
      stopBtn.setAttribute('aria-label', `Stop ${t.label || 'timer'}`);
      stopBtn.append(iconCross(root));
      stopBtn.addEventListener('click', () => does.stop?.(t.id));

      el.append(ring, info, stopBtn);
      frag.append(el);
      timerRows.push({ el, arc, leftEl, at: t.at, seconds: t.seconds });
    }
    timersList.replaceChildren(frag);
    if (timerRows.length) {
      paintTimers();
      timerTick = setInterval(paintTimers, 250);
    }
  }

  // Activity feed (newest on top, update in place by id).
  const feedMap = new Map(); // id -> { li, mark, titleEl, detailEl, timeEl, msEl, state, glowId }

  function doing(entry) {
    if (!entry || entry.id === undefined) return;
    const key = entry.id;
    const empty = feedList.querySelector('.p-empty');
    if (empty) empty.remove();

    let rec = feedMap.get(key);
    if (!rec) {
      const li = make(root, 'li', 'feed-item enter');
      const mark = make(root, 'span', 'feed-mark');
      mark.setAttribute('aria-hidden', 'true');
      const body = make(root, 'div', 'feed-body');
      const titleEl = make(root, 'span', 'feed-title');
      const detailEl = make(root, 'div', 'feed-detail');
      body.append(titleEl, detailEl);
      const side = make(root, 'div', 'feed-side');
      const timeEl = make(root, 'span', 'feed-time');
      const msEl = make(root, 'span', 'feed-ms');
      side.append(timeEl, msEl);
      li.append(mark, body, side);
      feedList.prepend(li);
      rec = { li, mark, titleEl, detailEl, timeEl, msEl, state: '', glowId: null, key };
      feedMap.set(key, rec);

      // Clear enter offset on next frame so it slides smoothly.
      if (isCalm()) {
        li.classList.remove('enter');
      } else {
        root.defaultView?.requestAnimationFrame?.(() => li.classList.remove('enter'));
      }

      while (feedList.children.length > MAX_FEED) {
        const last = feedList.lastElementChild;
        last?.remove();
        for (const [k, v] of feedMap) {
          if (v.li === last) { clearTimeout(v.glowId); feedMap.delete(k); break; }
        }
      }
    }

    const prevState = rec.state;
    rec.state = entry.state || 'running';
    rec.li.dataset.state = rec.state;
    rec.titleEl.textContent = entry.title || '';
    rec.detailEl.textContent = entry.detail || '';
    rec.detailEl.hidden = !entry.detail;
    rec.timeEl.textContent = Number.isFinite(entry.at) ? formatClockTime(new Date(entry.at)) : '';
    const took = rec.state === 'done' ? formatTook(entry.ms) : '';
    rec.msEl.textContent = took;
    rec.msEl.hidden = !took;

    if (rec.state === 'done' && prevState === 'running' && !isCalm()) {
      clearTimeout(rec.glowId);
      rec.li.classList.remove('flash');
      void rec.li.offsetWidth;
      rec.li.classList.add('flash');
      rec.glowId = setTimeout(() => rec.li.classList.remove('flash'), 900);
    }
  }

  // ── Note reader overlay ──

  const noteHead = make(root, 'div', 'note-head');
  const noteMeta = make(root, 'div', 'note-meta');
  const noteFolder = make(root, 'div', 'note-folder');
  const noteTitle = make(root, 'h2', 'note-title');
  const noteChanged = make(root, 'div', 'note-changed');
  noteMeta.append(noteFolder, noteTitle, noteChanged);

  const noteActions = make(root, 'div', 'note-actions');
  const noteOpenBtn = make(root, 'button', 'note-open', 'Open in Obsidian');
  noteOpenBtn.type = 'button';
  const noteCloseBtn = make(root, 'button', 'note-close');
  noteCloseBtn.type = 'button';
  noteCloseBtn.title = 'Close note';
  noteCloseBtn.setAttribute('aria-label', 'Close note');
  noteCloseBtn.append(iconCross(root));
  noteActions.append(noteOpenBtn, noteCloseBtn);
  noteHead.append(noteMeta, noteActions);

  const noteBody = make(root, 'div', 'note-body');
  noteEl.replaceChildren(noteHead, noteBody);

  let activeNoteName = '';
  let noteHideTimer = null;

  noteOpenBtn.addEventListener('click', () => { if (activeNoteName) does.open?.(activeNoteName); });
  noteCloseBtn.addEventListener('click', () => note(null));

  function appendRuns(parent, runs) {
    for (const r of runs) {
      if (r.type === 'text') parent.append(r.text);
      else if (r.type === 'bold') parent.append(make(root, 'strong', '', r.text));
      else if (r.type === 'code') parent.append(make(root, 'code', '', r.text));
      else if (r.type === 'link') {
        const b = make(root, 'button', 'note-link', r.label);
        b.type = 'button';
        b.title = r.target;
        b.addEventListener('click', () => does.show?.(r.target));
        parent.append(b);
      }
    }
  }

  function renderBlocks(blocks) {
    const frag = root.createDocumentFragment();
    let list = null;
    const endList = () => { if (list) { frag.append(list); list = null; } };

    for (const b of blocks) {
      if (b.type === 'bullet' || b.type === 'task') {
        if (!list) list = make(root, 'ul', 'note-list');
        const li = make(root, 'li', b.type === 'task' ? (b.done ? 'n-task done' : 'n-task') : 'n-bullet');
        if (b.type === 'task') {
          const box = make(root, 'span', 'n-box');
          box.setAttribute('aria-hidden', 'true');
          if (b.done) box.append(iconCheck(root));
          li.append(box);
          const span = make(root, 'span', 'n-text');
          appendRuns(span, b.runs);
          li.append(span);
        } else {
          appendRuns(li, b.runs);
        }
        list.append(li);
        continue;
      }
      endList();
      if (b.type === 'heading') {
        const tag = b.level <= 2 ? 'h3' : 'h4';
        const h = make(root, tag, `n-h${b.level}`);
        appendRuns(h, b.runs);
        frag.append(h);
      } else if (b.type === 'code') {
        const pre = make(root, 'pre', 'n-code');
        pre.append(make(root, 'code', '', b.text));
        frag.append(pre);
      } else if (b.type === 'para') {
        const p = make(root, 'p', 'n-p');
        appendRuns(p, b.runs);
        frag.append(p);
      }
    }
    endList();
    return frag;
  }

  function note(data) {
    clearTimeout(noteHideTimer);
    if (!data) {
      activeNoteName = '';
      noteEl.classList.remove('open');
      if (isCalm()) { noteEl.hidden = true; return; }
      noteHideTimer = setTimeout(() => { noteEl.hidden = true; }, NOTE_OUT_MS);
      return;
    }
    activeNoteName = data.name || '';
    const { folder, title } = splitNoteName(activeNoteName);
    noteFolder.textContent = folder;
    noteFolder.hidden = !folder;
    noteTitle.textContent = title || 'Note';
    const stamp = formatStamp(data.at);
    noteChanged.textContent = stamp ? `Updated ${stamp}` : '';
    noteChanged.hidden = !stamp;
    noteBody.replaceChildren(renderBlocks(parse(data.text || '')));
    noteBody.scrollTop = 0;

    const wasHidden = noteEl.hidden;
    noteEl.hidden = false;
    if (isCalm()) {
      noteEl.classList.add('open');
    } else if (wasHidden) {
      void noteEl.offsetWidth;
      root.defaultView?.requestAnimationFrame?.(() => noteEl.classList.add('open'));
    } else {
      noteEl.classList.add('open');
    }
  }

  // ── Enter / leave choreography ──

  function arrive() {
    root.body.dataset.panels = 'in';
  }

  function leave() {
    root.body.dataset.panels = 'out';
  }

  // Expose nothing extra; return exact interface.
  void clockInterval;
  return { day, timers, doing, note, arrive, leave };
}
