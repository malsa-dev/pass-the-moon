import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {clock, utcOffset} from '../public/cities.mjs';
import {observe, compass} from '../public/sky.mjs';
import {makeCache, plan, ceiling, passes, runs, validateTrip, validateDay} from '../public/plan.mjs';
import {calendar, message, fold} from '../public/calendar.mjs';
const cache = makeCache();
const demo = {day:'2027-01-20',from:'seoul',to:'nyc',via:['london','lisbon']};
const at = iso => Date.parse('2027-01-20T'+iso+':00Z');

test('31 lunar and 27 solar topocentric observations against JPL Horizons', () => {
  const cases = JSON.parse(readFileSync(new URL('horizons.json',import.meta.url),'utf8'));
  assert.equal(cases.filter(r => r.body === 'moon').length,31);
  assert.equal(cases.filter(r => r.body === 'sun').length,27);
  for (const v of cases) {
    const o = observe(v.city,Date.parse(v.stamp));
    const lunar = v.body === 'moon';
    assert.ok(Math.abs(v.alt-(lunar ? o.alt : o.sun)) < .002,v.stamp);
    if (lunar) {
      assert.ok(Math.abs((v.az-o.bearing+540)%360-180)<.003,v.stamp);
      assert.ok(Math.abs(o.light * 100 - v.light) < .01,v.stamp);
    }
  }
});

test('the 14 overlapping instants are too early in New York', () => {
  const p = plan(demo,{cache});
  assert.deepEqual(p.overlap,[[551,564]]);
  assert.equal(p.opportunities,4);
  assert.equal(p.direct,0);
  assert.deepEqual(p.tallies, demo.via.map(id => ({id,first:10,last:21,count:210})));
  assert.equal(p.pairs,420);
  assert.equal(p.elapsed,187);
  assert.equal(p.legs[0].to.city,'london');
  assert.deepEqual(p.legs.map(l=>l.at),[at('20:03'),at('23:00')]);
  assert.equal(p.legs[0].from.start.date,'2027-01-21');
  assert.equal(p.legs[0].from.start.time,'05:03');
  assert.equal(p.legs[1].to.start.date,'2027-01-20');
  assert.equal(p.legs[1].to.start.time,'18:00');
  assert.ok(Math.abs(p.legs[0].min-13.153674)<.000001);
  assert.equal(p.risk,1);
  assert.equal(p.legs[0].from.cover,null);
});

test('a changed calendar removes London. A rejected booking is never revived', () => {
  const p = plan(demo,{cache,busy:{london:[[1209,1210]]}});
  assert.equal(p.pairs,210);
  assert.equal(p.legs[0].to.city,'lisbon');
  assert.deepEqual(plan({...demo,via:['lisbon']},{cache}).legs,p.legs);
  assert.equal(plan({...demo,via:[]},{cache}).legs.length,0);
  assert.equal(plan(demo,{cache,after:at('20:09')+1}).legs.length,0);
  assert.equal(plan(demo,{cache,after:at('20:09')}).pairs,42);
});

test('direct, different hours, no visible route and set boundary', () => {
  const free = plan({...demo,hours:{nyc:'night'}},{cache});
  assert.equal(free.direct,4);
  assert.equal(free.legs.length,1);
  assert.equal(plan({...demo,day:'2027-01-21'},{cache}).direct,13);
  assert.equal(plan({...demo,day:'2027-01-06'},{cache}).legs.length,0);
  assert.equal(plan({...demo,hours:{seoul:'late'}},{cache}).legs.length,0);
  assert.ok(passes({sun:-6,alt:12,light:.05}));
  assert.equal(passes({sun:-6,alt:11.999,light:.5}),false);
  assert.deepEqual(runs([false,true,false,true,true]),[[1,1],[3,4]]);
});

test('cloud coverage needs complete bracketing samples and zero is a number', () => {
  const h = Math.floor(at('20:00')/3600000);
  const cover = {hours:{[h]:0,[h+1]:0,[h+3]:90}};
  assert.equal(ceiling(cover,at('20:00'),at('20:10')),0);
  assert.equal(ceiling(cover,at('20:50'),at('21:00')),0);
  assert.equal(ceiling(cover,at('20:51'),at('21:01')),null);
  assert.equal(ceiling(cover,at('20:51'),at('23:00')),null);
  const forecasts = Object.fromEntries(['seoul','london','lisbon','nyc'].map(id=>[id,
    {hours:Object.fromEntries(Array.from({length:5},(_,i)=>[h+i,id==='london'?90:0]))}]));
  let p = plan(demo,{cache,forecasts});
  assert.equal(p.legs[0].to.city,'lisbon');
  assert.equal(p.risk,0);
  forecasts.lisbon.hours[h]=71;
  assert.equal(plan(demo,{cache,forecasts}).risk,2);
  forecasts.lisbon.hours[h]=70;
  assert.equal(plan(demo,{cache,forecasts}).risk,0);
});

test('IANA local times include quarter hours, calendar rollovers and both DST jumps', () => {
  assert.equal(utcOffset(clock('kathmandu',at('00:00')).offset),'UTC+05:45');
  assert.equal(utcOffset(clock('nyc',at('00:00')).offset),'UTC−05:00');
  const local = t=>clock('nyc',Date.parse(t));
  assert.equal(local('2027-03-14T06:59Z').time,'01:59');
  assert.equal(local('2027-03-14T07:00Z').time,'03:00');
  assert.equal(local('2027-11-07T05:30Z').time,local('2027-11-07T06:30Z').time);
  assert.notEqual(local('2027-11-07T05:30Z').offset,local('2027-11-07T06:30Z').offset);
  assert.equal(clock('honolulu',at('01:00')).date,'2027-01-19');
  assert.equal(clock('auckland',at('23:00')).date,'2027-01-21');
  assert.equal(compass(359.9),'N');
});

test('iCalendar uses stable UTC times and gives each participant only their own calls', () => {
  const p = plan(demo,{cache});
  const body = calendar(p,'all',at('00:00'));
  const lines = body.split('\r\n');
  assert.ok(lines.every(l=>Buffer.byteLength(l) <= 75));
  assert.equal(new Set(lines.filter(l=>l.startsWith('UID:'))).size,2);
  assert.match(body,/DTSTART:20270120T200300Z\r\nDTEND:20270120T201300Z/);
  assert.match(body,/DTSTART:20270120T230000Z\r\nDTEND:20270120T231000Z/);
  assert.doesNotMatch(body,/ATTENDEE|VALARM|ORGANIZER|METHOD:REQUEST/);
  assert.ok(body.endsWith('END:VCALENDAR\r\n'));
  for (const [who,count] of [['seoul',1],['london',2],['nyc',1]]) {
    const file = calendar(p,who);
    assert.equal(file.split('BEGIN:VEVENT').length-1,count);
    assert.equal(message(p,who).split('Call ').length-1,count);
  }
  assert.doesNotMatch(calendar(p,'seoul'),/New York/);
  assert.doesNotMatch(calendar(p,'nyc'),/Seoul/);
  assert.throws(()=>calendar(p,'lisbon'),RangeError);
  const unicode = 'a'.repeat(73)+'月'.repeat(65);
  assert.equal(fold(unicode).replaceAll('\r\n ',''),unicode);
  assert.ok(fold(unicode).split('\r\n').every(l=>Buffer.byteLength(l)<=75));
});

test('city IDs are unique and date inputs never roll over silently', () => {
  assert.throws(()=>validateDay('2027-02-29'),RangeError);
  assert.equal(validateDay('2028-02-29'),Date.UTC(2028,1,29));
  for (const via of [['seoul'],['__proto__'],['london','london'],['nyc'],['rome','paris','oslo','lisbon']]) {
    assert.throws(()=>validateTrip({...demo,via}),RangeError);
  }
  assert.throws(()=>validateTrip({...demo,hours:{nyc:'maybe'}}),RangeError);
});
