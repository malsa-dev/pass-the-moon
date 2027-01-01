import {cities, clock} from './cities.mjs';
import {observe, phase} from './sky.mjs';

export const minute = 60_000;
export const duration = 10;
export const pause = 10;
export const maxSpan = 12 * 60;
export const cloudLimit = 70;

export const schedules = Object.freeze({
  both: [[300, 480], [1080, 1410]],
  early: [[300, 480]],
  late: [[1080, 1410]],
  short: [[360, 480], [1140, 1320]],
  night: [[0, 1440]]
});

export function validateDay(day) {
  if (typeof day !== 'string' || !/^20(2[6-9]|3[0-5])-\d\d-\d\d$/.test(day)) throw new RangeError('Pick a day in 2026–2035');
  const time = Date.parse(day + 'T00:00:00Z');
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0,10) !== day) throw new RangeError('Pick a calendar day');
  return time;
}

export function daysAhead(day) {
  const remaining = (Date.UTC(2035,11,31) - validateDay(day)) / (1440 * minute);
  return Math.min(30, remaining);
}

// A visitor may explore a past date. On today's UTC date, only offer
// starts still available at the instant they asked. Examples keep their clock.
export function windowStart(day, requestedAt) {
  const first = validateDay(day);
  if (requestedAt == null) return 0;
  if (!Number.isSafeInteger(requestedAt)) throw new RangeError('Invalid search time');
  return requestedAt >= first && requestedAt < first + 1440 * minute ? requestedAt : 0;
}

export function validateTrip(input) {
  if (!input || typeof input !== 'object' || !Array.isArray(input.via) || input.via.length > 3) throw new RangeError('Choose up to three friends');
  const {from, to, via, day} = input;
  const start = validateDay(day);
  const ids = [from, to, ...via];
  if (ids.some(id => typeof id !== 'string' || !Object.hasOwn(cities, id))) throw new RangeError('Select a city from the list');
  if (new Set(ids).size !== ids.length) throw new RangeError('Give each person a different city');
  const hours = {};
  for (const id of ids) {
    const key = input.hours?.[id] ?? 'both';
    if (typeof key !== 'string' || !Object.hasOwn(schedules, key)) throw new RangeError('Select local hours');
    hours[id] = key;
  }
  return {day, from, to, via: [...via], ids, start, hours};
}

const minLight = 0.05;
export const passes = v => v.alt >= 12 && v.sun <= -6 && v.light >= minLight;

export function makeCache(capacity = 12) {
  const days = new Map();
  return (id, start) => {
    const key = id + '/' + start;
    if (days.has(key)) return days.get(key);
    const sky = [], wall = [];
    for (let i = 0; i <= 1440; ++i) {
      const t = start + i * minute;
      sky.push(observe(id,t));
      wall.push(clock(id,t));
    }
    const samples = {sky, wall};
    if (days.size >= capacity) days.delete(days.keys().next().value);
    days.set(key, samples);
    return samples;
  };
}

// An incomplete bracket cannot establish a maximum. Keep its known
// readings so a missing neighbour never erases a heavy cloud warning.
function cloudWindow(forecast, t0, t1) {
  const hour = 60 * minute;
  const first = Math.floor(t0 / hour);
  const last = Math.ceil(t1 / hour);
  let peak = null, complete = true;
  for (let h = first; h <= last; ++h) {
    const n = forecast?.hours?.[h];
    if (!Number.isFinite(n) || n < 0 || n > 100) complete = false;
    else peak = Math.max(peak ?? 0,n);
  }
  return {cover:complete ? peak : null,knownPeak:peak};
}

export function ceiling(forecast, t0, t1) {
  return cloudWindow(forecast,t0,t1).cover;
}

function trace(id, context, cache, forecasts, busy) {
  const {start, hours} = context;
  const {sky, wall} = cache(id, start);
  const allowed = schedules[hours[id]];
  const visible = sky.map(passes);
  const free = wall.map(({minute: m}, i) =>
    allowed.some(([a,b]) => m >= a && m < b) &&
    !(busy[id] || []).some(([a,b]) => a <= i && i < b));
  const calls = [], crossed = new Set();
  for (let i = 0; i <= 1440 - duration; ++i) {
    const end = i + duration;
    let min = 90, good = true, clockChange = false;
    for (let j = i; j <= end; ++j) {
      if (!visible[j] || (j < end && !free[j])) {
        good = false;
        break;
      }
      if (wall[j].offset !== wall[i].offset) clockChange = true;
      min = Math.min(min, sky[j].alt);
    }
    if (good && clockChange) crossed.add(i);
    else if (good) calls[i] = {min, ...cloudWindow(forecasts[id], start + i * minute, start + end * minute)};
  }
  return {id, sky, wall, visible, free, calls, crossed};
}

export function runs(flags) {
  const ranges = [];
  for (let i=0;i<flags.length;i++) {
    if (!flags[i]) continue;
    const a = i;
    while (flags[i+1] && i+1 < flags.length) ++i;
    ranges.push([a,i]);
  }
  return ranges;
}

function pair(a, b, earliest) {
  const starts = [];
  for (let i=earliest; i <= 1440 - duration; ++i) {
    const x = a.calls[i], y = b.calls[i];
    if (!x || !y) continue;
    const peak = Math.max(x.knownPeak ?? -1, y.knownPeak ?? -1);
    starts.push({i, a, b, min: Math.min(x.min, y.min), peak,
      risk: peak > cloudLimit ? 2 : (x.cover === null || y.cover === null) ? 1 : 0});
  }
  return starts;
}

function earlier(score, best) {
  if (!best) return true;
  for (let k=0; k<score.length; k++) {
    if (score[k] !== best[k]) return score[k] < best[k];
  }
  return false;
}

// Prefer fully forecast, lower-cloud plans. Unknown weather outranks a known
// high-cloud warning. Keep the direct route when its weather class is as good.
function rank(a, b, index) {
  const risk = Math.max(a.risk, b.risk);
  const elapsed = b.i - a.i + duration;
  const alignment = Number(a.i % 10 !== 0) + Number(b !== a && b.i % 10 !== 0);
  return [risk, Number(a !== b), risk === 1 ? 0 : Math.max(a.peak,b.peak),
    -Math.floor(Math.min(a.min,b.min)), elapsed, alignment, a.i, index];
}

function moment(trace, i) {
  const {alt, bearing, sun, light} = trace.sky[i];
  return {
    city: trace.id, start: trace.wall[i], end: trace.wall[i+duration],
    cover: trace.calls[i].cover, knownPeak: trace.calls[i].knownPeak, alt, bearing, sun, light
  };
}

function packLeg(start, leg) {
  return {
    at: start + leg.i * minute, end: start + (leg.i+duration) * minute,
    from: moment(leg.a,leg.i), to: moment(leg.b,leg.i), min: leg.min
  };
}

export function plan(input, {cache = makeCache(), forecasts = {}, busy = {}, after = 0} = {}) {
  const spec = validateTrip(input);
  if (!Number.isFinite(after)) throw new RangeError('Invalid earliest start');
  const floor = Math.max(0, Math.ceil((after - spec.start) / minute));
  const traces = Object.fromEntries(spec.ids.map(id => [id, trace(id, spec, cache, forecasts, busy)]));
  const a = traces[spec.from], z = traces[spec.to];
  const shared = a.visible.map((v,i) => v && z.visible[i]);
  const direct = pair(a,z,floor);
  // Count a start only if both people could take the call except for
  // the offset changing. A simultaneous change counts just once.
  let clockStops = 0;
  for (const i of new Set([...a.crossed, ...z.crossed])) {
    if (i >= floor && (a.calls[i] || a.crossed.has(i)) && (z.calls[i] || z.crossed.has(i))) clockStops++;
  }
  const skyRuns = runs(shared);
  const opportunities = skyRuns.reduce((sum,[l,r]) => sum + Math.max(0, r - Math.max(l,floor) - duration + 1), 0);
  const tallies = [];
  let best = null, winner = null, pairs = 0;
  function consider(x,y,n) {
    const score = rank(x,y,n);
    if (!earlier(score,best)) return;
    best = score;
    winner = x === y ? [x] : [x,y];
  }
  for (const entry of direct) consider(entry,entry,-1);
  for (const [n, id] of spec.via.entries()) {
    const m = traces[id];
    const left = pair(a,m,floor);
    const right = pair(m,z,floor);
    let count = 0;
    for (const x of left) {
      for (const y of right) {
        if (y.i < x.i + duration + pause) continue;
        if (y.i + duration - x.i > maxSpan) break;
        ++count;
        consider(x,y,n);
      }
    }
    pairs += count;
    tallies.push({id, first: left.length, last: right.length, count});
  }
  const intervals = spec.ids.map(id => {
    const {visible, free, calls} = traces[id];
    return {
      id,
      dimAllDay: traces[id].sky.every(v => v.light < minLight),
      sky: runs(visible), free: runs(free.slice(0,1440)),
      usable: runs(visible.slice(0,1440).map((v,i) => v && free[i] && i >= floor)),
      starts: calls.filter((x,i) => x && i >= floor).length
    };
  });
  const legs = winner ? winner.map(leg => packLeg(spec.start,leg)) : [];
  return {query: spec, floor, legs, phase: phase(legs[0]?.at ?? spec.start + 720 * minute),
    risk: best?.[0] ?? null, elapsed: best?.[4] ?? null,
    direct: direct.length, pairs, tallies, intervals,
    overlap: skyRuns, opportunities, clockStops};
}

// Compare the same people and hours with and without the cloud information.
// The second pass uses the same ephemeris cache and makes no external calls.
export function assess(input,options={}) {
  const cache=options.cache??makeCache();
  const result=plan(input,{...options,cache});
  if(!result.legs.length || !Object.keys(options.forecasts??{}).length) return result;
  const baseline=plan(input,{...options,cache,forecasts:{}});
  function peak(legs) {
    const readings=legs.flatMap(l=>[l.from,l.to].map(v=>
      ceiling(options.forecasts[v.city],l.at,l.end)));
    return readings.every(v=>v!==null)?Math.max(...readings):null;
  }
  const changed=baseline.legs.length!==result.legs.length ||
    result.legs.some((l,i)=>l.at!==baseline.legs[i].at || l.to.city!==baseline.legs[i].to.city);
  result.cloudChoice={
    changed,
    previous:baseline.legs.length===2?baseline.legs[0].to.city:null,
    proposed:result.legs.length===2?result.legs[0].to.city:null,
    before:peak(baseline.legs),after:peak(result.legs)
  };
  return result;
}
