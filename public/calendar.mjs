import {cities, utcOffset} from './cities.mjs';
import {compass} from './sky.mjs';

const enc = new TextEncoder();
const iso = ms => new Date(ms).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
const esc = text => text.replace(/\\/g,'\\\\').replace(/\r\n?|\n/g,'\\n').replace(/[,;]/g,'\\$&');

export function fold(text) {
  let bytes = 0, line = '';
  for (const ch of text) {
    const n = enc.encode(ch).length;
    if (bytes + n > 75) {
      line += '\r\n ';
      bytes = 1;
    }
    line += ch;
    bytes += n;
  }
  return line;
}

// A handoff is only viable while every part is still in the future. A
// recipient downloading only the second event still needs the first call.
export function exportWarning(plan, now = Date.now()) {
  if (!plan?.legs?.length || !Number.isFinite(now) || plan.legs.some(l=>!Number.isSafeInteger(l.at))) {
    return 'No call is available. Choose cities to find a time.';
  }
  if (plan.legs.every(l=>l.at>now)) return '';
  return plan.legs.length===1
    ? 'This call’s start time has passed. Close this window and choose a new time.'
    : 'The first call’s start time has passed. Close this window and plan a new relay.';
}

export function localNote(view) {
  const {city, start, end, alt, bearing} = view;
  const finish = (end.date === start.date ? '' : end.date + ' ') + end.time;
  return cities[city].name + ', ' + start.date + ' ' + start.time + '–' + finish + ' (' +
    utcOffset(start.offset) + ')\nLook ' + compass(bearing) + ' at ' + (Math.round(bearing)%360) +
    '° from true north, ' + Math.round(alt) + '° above the horizon at the start.';
}

export function message(plan, who = 'all') {
  if (!plan.legs.length || (who !== 'all' && !plan.legs.some(l => [l.from.city,l.to.city].includes(who)))) throw new RangeError('No handoff for this person');
  const lines = ['Pass the Moon'];
  for (const [index,leg] of plan.legs.entries()) {
    if (who !== 'all' && ![leg.from.city,leg.to.city].includes(who)) continue;
    lines.push('Call ' + (index + 1) + ' of ' + plan.legs.length + '\n' +
      localNote(leg.from) + '\n' + localNote(leg.to));
  }
  lines.push('Check the weather and your view before calling. Nothing has been sent.');
  return lines.join('\n\n');
}

// UTC instants avoid floating-time shifts on import. No attendees, meeting
// links, notifications, calendar reads, or invitations.
export function calendar(plan, who = 'all', now = Date.now()) {
  const lines = ['BEGIN:VCALENDAR','PRODID:-//Malsa Studio//Pass the Moon 1.0//EN','VERSION:2.0','CALSCALE:GREGORIAN'];
  for (const [index,leg] of plan.legs.entries()) {
    const a = leg.from.city, b = leg.to.city;
    if (who !== 'all' && who !== a && who !== b) continue;
    const route = cities[a].name + ' to ' + cities[b].name;
    const title = plan.legs.length === 1 ? route : (index + 1) + '/2 — ' + route;
    const detail = [localNote(leg.from),localNote(leg.to),
      'A ten-minute call. Check the weather and your view before you step outside.'].join('\n\n');
    lines.push('BEGIN:VEVENT','UID:' + [iso(leg.at),a,b].join('-') + '@pass-the-moon.malsastudio.com',
      'DTSTAMP:' + iso(now),'DTSTART:' + iso(leg.at),'DTEND:' + iso(leg.end),
      'SUMMARY:' + esc('Pass the Moon — ' + title),'DESCRIPTION:' + esc(detail),
      'STATUS:TENTATIVE','TRANSP:TRANSPARENT','END:VEVENT');
  }
  if (!lines.includes('BEGIN:VEVENT')) throw new RangeError('No events to save');
  return [...lines,'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}
