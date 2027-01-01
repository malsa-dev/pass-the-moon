import {setTimeout as pause} from 'node:timers/promises';
import {cities} from '../public/cities.mjs';

const endpoint = 'https://api.met.no/weatherapi/locationforecast/2.0/compact';
const hour = 3_600_000;

export function readForecast(doc, now) {
  const {timeseries,meta} = doc.properties;
  const issued = Date.parse(meta.updated_at);
  if (!Number.isFinite(issued) || issued > now + 5 * 60_000 || issued < now - 12 * hour ||
      !Array.isArray(timeseries) || meta.units.cloud_area_fraction !== '%') {
    throw new Error('Forecast out of range');
  }
  const hours = {};
  for (const sample of timeseries) {
    const t = Date.parse(sample?.time);
    const cover = sample?.data?.instant?.details?.cloud_area_fraction;
    if (!Number.isInteger(t / hour) || !Number.isFinite(cover) || cover < 0 || cover > 100) continue;
    const h = t / hour;
    if (Object.hasOwn(hours, h) && hours[h] !== cover) throw new Error('Conflicting forecasts');
    hours[h] = cover;
  }
  if (!Object.keys(hours).length) throw new Error('No cloud data');
  return {issued, hours};
}

// City-level lookups only. Serialize requests and share one freshness cache
// between visitors. Never expose the visitor's IP address to the provider.
export function forecastClient({request = fetch, now = Date.now, agent,
  spacing = 200, delay = pause, waitMs = 6500} = {}) {
  const saved = new Map(), inFlight = new Map();
  let queue = Promise.resolve();

  async function load(id) {
    const last = saved.get(id);
    if (last?.expires > now()) return last.value;
    if (!agent || !cities[id] || !Object.hasOwn(cities, id)) return null;
    const {lat,lon} = cities[id];
    const headers = {'User-Agent': agent, Accept: 'application/json'};
    if (last?.value && last.modified) headers['If-Modified-Since'] = last.modified;
    try {
      const r = await request(endpoint + '?lat=' + lat + '&lon=' + lon, {
        headers, signal: AbortSignal.timeout(4200), redirect: 'error'
      });
      const expires = Date.parse(r.headers.get('expires')) || now() + 15 * 60_000;
      const modified = r.headers.get('last-modified') || last?.modified;
      let value;
      if (r.status === 304 && last?.value) value = last.value;
      else if (r.ok) value = readForecast(await r.json(),now());
      else {
        await r.body?.cancel();
        throw new Error('Forecast unavailable');
      }
      if (value.issued < now() - 12 * hour) throw new Error('Forecast stale');
      saved.set(id,{expires: Math.min(value.issued + 12 * hour, Math.max(now()+60_000,expires)), modified, value});
      return value;
    } catch {
      // A failed refresh must never be presented as clear skies.
      saved.set(id,{expires: now() + 15 * 60_000, value: null});
      return null;
    }
  }

  function city(id) {
    if (inFlight.has(id)) return inFlight.get(id);
    const cached = saved.get(id);
    if (cached?.expires > now()) return Promise.resolve(cached.value);
    const run = queue.then(() => load(id));
    queue = run.then(() => delay(spacing),() => delay(spacing));
    inFlight.set(id, run);
    return run.finally(() => inFlight.delete(id));
  }
  return async function fetchSky(ids, start) {
    if (!agent || start >= now() + 60 * hour || start + 24 * hour <= now()) return {};
    // Give the second calendar read time to finish even if one city is slow.
    // Shared requests can still populate the cache. Return a snapshot, so
    // later arrivals cannot change the forecast used in an existing plan.
    const ready = new Map();
    const batch = Promise.all([...new Set(ids)].map(async id => {
      const forecast = await city(id);
      if (forecast) ready.set(id,forecast);
    }));
    let timer;
    try {
      await Promise.race([batch, new Promise(resolve => { timer = setTimeout(resolve,waitMs); })]);
      return Object.fromEntries(ready);
    } finally {
      clearTimeout(timer);
    }
  };
}
