// The weather, from Open-Meteo: free, no key. It gets the name of the town and nothing else about the person.
const KINDS = [[0, 'sun'], [2, 'partly'], [3, 'cloud'], [48, 'fog'], [57, 'drizzle'], [67, 'rain'], [77, 'snow'], [82, 'rain'], [86, 'snow'], [99, 'storm']]; // up to this weather code
const SAID = { sun: 'clear', moon: 'clear', partly: 'partly cloudy', cloud: 'cloudy', fog: 'foggy', drizzle: 'drizzling', rain: 'raining', snow: 'snowing', storm: 'stormy' };
const FRESH = 20 * 60_000;

export const kind = (code, day = 1) => { const k = KINDS.find(([most]) => code <= most)?.[1] ?? 'cloud'; return k === 'sun' && !day ? 'moon' : k; };

async function get(url, params) {
  const r = await fetch(`${url}?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error('the weather service is not answering');
  return r.json();
}

// "Paris, Texas" finds that one, "Paris" the largest.
async function place(town) {
  const [name, ...rest] = town.split(',').map((s) => s.trim()), where = rest.join(' ').toLowerCase();
  const { results = [] } = await get('https://geocoding-api.open-meteo.com/v1/search', { name, count: 20, language: 'en', format: 'json' });
  const it = where ? results.find((r) => [r.admin1, r.country, r.country_code].some((x) => x?.toLowerCase().startsWith(where))) : results[0];
  if (!it) throw new Error(`I can't find a town called ${town}`);
  return it;
}

const known = new Map();
// { town, now, feels, kind, high, low, unit, next: [{ at, temp, kind }] }
export async function forecast(town, fahrenheit = false, now = Date.now()) {
  const key = `${town.toLowerCase()} ${fahrenheit}`, had = known.get(key);
  if (had && now - had.at < FRESH) return had.sky;
  const p = await place(town);
  const w = await get('https://api.open-meteo.com/v1/forecast', {
    latitude: p.latitude, longitude: p.longitude, timezone: 'auto', forecast_days: 2, temperature_unit: fahrenheit ? 'fahrenheit' : 'celsius',
    current: 'temperature_2m,apparent_temperature,weather_code,is_day', hourly: 'temperature_2m,weather_code,is_day', daily: 'temperature_2m_max,temperature_2m_min',
  });
  const from = w.hourly.time.findIndex((t) => t > w.current.time);
  const sky = {
    town: p.name, now: Math.round(w.current.temperature_2m), feels: Math.round(w.current.apparent_temperature), kind: kind(w.current.weather_code, w.current.is_day),
    high: Math.round(w.daily.temperature_2m_max[0]), low: Math.round(w.daily.temperature_2m_min[0]), unit: fahrenheit ? '°F' : '°C',
    next: [0, 3, 6, 9].map((n) => from + n).filter((i) => from >= 0 && w.hourly.time[i]).map((i) => ({ at: w.hourly.time[i].slice(11, 16), temp: Math.round(w.hourly.temperature_2m[i]), kind: kind(w.hourly.weather_code[i], w.hourly.is_day[i]) })),
  };
  known.set(key, { at: now, sky });
  return sky;
}

export default {
  name: 'weather',
  description: "The weather now and today. Without a town it is the person's own, from settings.",
  input: { properties: { town: { type: 'string', description: 'Only when they ask about another place, like "Paris" or "Paris, Texas"' } } },
  match(text) {
    const m = /^(?:what(?:'s| is) the weather(?: like)?|how(?:'s| is) the weather|weather)(?: (?:in|for) ([^?]{2,60}?))?(?: (?:today|now|right now))?[?.! ]*$/i.exec(text);
    return m && (m[1] ? { town: m[1].trim() } : {});
  },
  async run({ town }, ctx) {
    const where = town?.trim() || ctx.store('settings').get('town');
    if (!where) throw new Error('I need to know your town. You can add it in my settings, or ask about a place');
    const w = await forecast(where, ctx.fahrenheit);
    return `In ${w.town} it's ${w.now} degrees and ${SAID[w.kind]}${Math.abs(w.feels - w.now) > 2 ? `, though it feels like ${w.feels}` : ''}. Today goes from ${w.low} to ${w.high}.`;
  },
};
