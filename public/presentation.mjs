import {cities,clock,utcOffset} from './cities.mjs';
import {compass} from './sky.mjs';
import {minute,duration} from './plan.mjs';

export function searchPeriod(days) {
  if (!Number.isInteger(days) || days < 1 || days > 30) throw new RangeError('Invalid search length');
  return days === 1 ? 'the next UTC day' : 'the next '+days+' UTC days';
}

export const town = id => cities[id].name;
const dateFormat = opts => new Intl.DateTimeFormat('en-GB',{...opts,timeZone:'UTC'});
const shortDay = dateFormat({weekday:'short',day:'numeric',month:'short'});
const fullDay = dateFormat({year:'numeric',day:'numeric',month:'short'});
export function dayText(day,year = false) {
  return (year ? fullDay : shortDay).format(new Date(day+'T00:00:00Z'));
}
// Probe both sides of the local date, then round-trip the alternative
// offset. Do not assume a one-hour change or make every date carry a zone.
function repeatedStart({city,start}) {
  const civil = Date.parse(start.date+'T'+start.time+'Z');
  const ms = civil - start.offset*minute;
  for (const t of [ms-86400000,ms+86400000]) {
    const other = clock(city,t).offset;
    if (other===start.offset) continue;
    const candidate = clock(city,civil-other*minute);
    if (candidate.date===start.date && candidate.time===start.time) return true;
  }
  return false;
}
export function startText(view) {
  const suffix = repeatedStart(view) ? ' '+utcOffset(view.start.offset) : '';
  return town(view.city) + ' at ' + view.start.time + suffix + ' on ' + dayText(view.start.date);
}
export function timing(plan) {
  return plan.legs.map(l => startText(l.from) + ' with ' + startText(l.to)).join('. Then ');
}
export function coverText(plan) {
  if (plan.risk === null) return 'No call to check.';
  const views = plan.legs.flatMap(l=>[l.from,l.to]);
  if (views.every(v=>v.cover===null && v.knownPeak==null)) return 'No hourly forecast for these times. Check the weather before calling.';
  const listed = views.map(v=>{
    const forecast = v.cover!==null ? v.cover+'%' :
      v.knownPeak==null ? 'unknown' : 'at least '+v.knownPeak+'% (partial forecast)';
    return town(v.city)+' '+v.start.time+' — '+forecast;
  });
  return 'Peak cloud cover around each call. ' + listed.join(', ') + '.';
}

// Explain the first obstruction using the same minutes as the search.
export function noCallReason(p) {
  if (p.legs.length) return '';
  if (p.floor > 1440-duration) return 'There is too little time left for a ten-minute call today in UTC.';
  const ends = [p.query.from,p.query.to].map(id=>p.intervals.find(v=>v.id===id));
  const dim = ends.find(row=>row.dimAllDay);
  if (dim) return 'Less than 5% of the Moon is lit at every minute checked in '+town(dim.id)+'.';
  const closed = ends.find(row=>!row.starts);
  if (closed) return town(closed.id)+' has no ten-minute opening that fits the sky, local hours and clock rules.';
  if (!p.tallies.length) return whyPlan(p);
  if (!p.tallies.some(row=>row.first && row.last)) {
    return 'There is no direct call, and no single friend has a ten-minute opening with each of you.';
  }
  return 'There is no direct call. The two calls must fit in order within 12 hours, with at least ten minutes between them.';
}

export function whyPlan(p) {
  const {query:q,opportunities,direct,legs,overlap} = p;
  const arrived = p.floor > 0 ? ' after the search start' : '';
  if (legs.length===1) return 'Both of you have ten minutes under the same Moon. A friend can sit this one out.';
  if (direct && legs.length) return 'You have a direct opening. A relay ranks higher because of the available cloud forecasts.';
  if (!opportunities) {
    if (p.floor >= 1440) return 'This UTC day has ended. Try the next one.';
    return town(q.from) + ' and ' + town(q.to) + ' have no shared ten-minute stretch' + arrived +
      ' with enough moonlight, height and darkness.';
  }
  const detail = [];
  if (p.clockStops) {
    detail.push('Each opening in your shared hours includes a clock change. Calls need ten minutes on a steady clock.');
  }
  if (!detail.length && p.floor === 0 && overlap.length === 1) {
    const [a,b] = overlap[0];
    for (const id of [q.to,q.from]) {
      const person = p.intervals.find(row=>row.id===id);
      if (!person.free.some(([x,y])=>x<=b && y>=a)) {
        const when = i=>clock(id,q.start + i*minute);
        const start = when(a), end = when(b);
        const dates = start.date !== end.date;
        const shift = start.offset !== end.offset;
        const point = t => (dates ? dayText(t.date)+' ' : '') + t.time + (shift ? ' '+utcOffset(t.offset) : '');
        const window = point(start) + (shift || dates ? ' to ' : '–') + point(end);
        detail.push('The two skies line up at ' + window + ' in ' + town(id) + ', outside your available hours.');
        if (shift) detail.push('The clock moves ' + (start.offset>end.offset?'back':'forward') + ' during this window.');
        break;
      }
    }
  }
  if (!detail.length) detail.push('The skies line up, but your available hours don’t leave ten minutes together.');
  if (legs.length===2) {
    const stay = (legs[1].at - legs[0].end) / minute;
    const h = Math.floor(stay / 60), m = stay % 60;
    detail.push(town(legs[0].to.city)+' can take both calls with a '+(h ? h+' hr ' : '')+(m ? m+' min ' : '')+'break.');
  }
  return detail.join(' ');
}

export function timeChecks(p) {
  const n = p.opportunities;
  const options = p.tallies.filter(t=>t.count).map(t=>t.count.toLocaleString('en-US') + ' via ' + town(t.id));
  return 'Of ' + n.toLocaleString('en-US') + ' possible direct ' + (n===1?'start':'starts') +
    ' under the sky limits, ' + p.direct.toLocaleString('en-US') +
    (p.clockStops ? (p.direct===1?' meets':' meet') + ' all call conditions. ' :
      (p.direct===1?' fits':' fit') + ' both schedules. ') +
    (p.clockStops ? p.clockStops+' more '+(p.clockStops===1?'crosses':'cross')+' a clock change. ' : '') + (options.length ?
      'Valid pairs of calls include ' + options.join(' and ') + '.' :
      p.query.via.length ? 'No two-call route fits.' : 'No relay friends selected.');
}

export function describe(view) {
  const repeated = repeatedStart(view);
  const offset = utcOffset(view.start.offset);
  const date = dayText(view.start.date) + (repeated ? ' '+offset : '');
  const iso = view.start.date+'T'+view.start.time+offset.slice(3).replace('−','-');
  const direction = compass(view.bearing);
  const elevation = Math.round(view.alt);
  const angle = Math.round(view.bearing) % 360;
  const finish = view.end.time + (view.end.date===view.start.date?'':' on '+dayText(view.end.date));
  const full = startText(view) + ', ending at ' + finish + (repeated ? '' : ' ('+offset+')') +
    '. Face ' + angle + ' degrees from true north, ' + elevation + ' degrees above the horizon.';
  return {date,direction,elevation,angle,full,iso};
}

// Vertical phase diagram. An elliptical terminator encloses exactly the
// specified fraction. The apparent tilt in a person's sky will vary.
export function limb(fraction, waxing) {
  const f = Math.min(1,Math.max(0,fraction));
  if (f <= 0) return 'M100 0Z';
  const side = waxing ? 1 : 0;
  const right = 'M100 0 A100 100 0 0 '+side+' 100 200 ';
  if (f === .5) return right+'L100 0Z';
  const back = f > .5 ? side : 1-side;
  return right + 'A' + Math.abs(2*f-1)*100 + ' 100 0 0 ' + back + ' 100 0Z';
}

export function callRange(p, leg) {
  const begin = (leg.at - p.query.start)/minute;
  return [begin,begin+duration];
}

export function cloudNote(p) {
  const c=p.cloudChoice;
  if(!c?.changed) return '';
  const route=city=>city?'via '+town(city):'direct';
  const change=c.previous!==c.proposed
    ? 'The forecast changed the plan from '+route(c.previous)+' to '+route(c.proposed)+'. '
    : 'The forecast changed the time of your call'+(p.legs.length===2?'s':'')+'. ';
  const peak=c.before!==null && c.after!==null && c.before>c.after
    ? 'Peak cloud cover falls from '+c.before+'% to '+c.after+'%. ': '';
  return change+peak;
}
