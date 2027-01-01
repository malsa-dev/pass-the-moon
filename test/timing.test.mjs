import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {story,storyBusy,cloudyDay,weatherGroup,tomorrowGroup} from '../public/circles.mjs';
import {plan,makeCache,assess,windowStart,daysAhead} from '../public/plan.mjs';
import {calendar,localNote,exportWarning} from '../public/calendar.mjs';
import {whyPlan,noCallReason,describe,cloudNote,coverText,searchPeriod,timing,timeChecks} from '../public/presentation.mjs';

const ref=JSON.parse(readFileSync(new URL('meridian.json',import.meta.url),'utf8'));
const real=makeCache();
const names=['seoul','london','nyc'];
const query={...story,via:['london'],hours:Object.fromEntries(names.map(k=>[k,'night']))};

// A synthetic sky that only passes in two disjoint eleven-sample windows.
// Every sample sits exactly on all three cutoffs. Times are UTC minutes.
function twoWindows(first,last,{offsetChange=Infinity,missing=-1}={}) {
  return (id,start)=>{
    const sky=[],wall=[];
    for(let t=0;t<=1440;t++) {
      const visible=(id!=='nyc' && t>=first && t<=first+10) ||
        (id!=='seoul' && t>=last && t<=last+10);
      sky.push({alt:visible && t!==missing?12:11.9,bearing:0,sun:-6,light:.05});
      const offset=t>=offsetChange?60:0;
      const iso=new Date(start+(t+offset)*60000).toISOString();
      wall.push({offset,minute:(t+offset)%1440,time:iso.slice(11,16),date:iso.slice(0,10)});
    }
    return {sky,wall};
  };
}
test('the four observed sky windows agree with 5,764 JPL city minutes',()=>{
  const p=plan(story,{cache:real});
  assert.equal(p.query.start,Date.parse(ref.startUTC));
  assert.equal(p.intervals.length*1441,ref.cityMinutes);
  for (const v of p.intervals) assert.deepEqual(v.sky,ref.sites[v.id].passesAtMinutesInclusive);
  assert.match(whyPlan(p),/04:11–04:24 in New York/);
  const replaced=plan(story,{cache:real,busy:storyBusy});
  assert.equal(replaced.tallies[0].first,0);
  assert.equal(replaced.tallies[0].last,21);
  assert.equal(replaced.tallies[1].count,210);
  assert.deepEqual(p.legs.map(l=>l.at),replaced.legs.map(l=>l.at));
});
test('ten-minute transfer and twelve-hour span accept equality and reject one minute outside',()=>{
  for(const [delta,expected] of [[19,0],[20,1],[710,1],[711,0]]) {
    const result=plan(query,{cache:twoWindows(0,delta)});
    assert.equal(result.direct,0);
    assert.equal(result.pairs,expected);
    if(expected) assert.equal(result.elapsed,delta+10);
  }
});
test('availability is half-open. The sky and clock offset include the endpoint',()=>{
  const count=(opts={},busy={})=>plan(query,{cache:twoWindows(12,32,opts),busy}).pairs;
  assert.equal(count({}, {london:[[22,32]]}),1);
  assert.equal(count({}, {london:[[21,22]]}),0);
  assert.equal(count({}, {london:[[32,33]]}),0);
  assert.equal(count({missing:22}),0);
  assert.equal(count({missing:42}),0);
  assert.equal(count({offsetChange:22}),0);
  assert.equal(count({offsetChange:23}),1);
});
test('last possible call can end at 00:00 on the next date',()=>{
  const p=plan(query,{cache:twoWindows(1410,1430)});
  assert.equal(p.pairs,1);
  const v=p.legs[1].to;
  assert.equal(v.end.date,'2027-01-21');
  assert.match(localNote(v),/23:50–2027-01-21 00:00/);
  assert.match(describe(v).full,/00:00 on Thu,? 21 Jan/);
  assert.match(calendar(p,'nyc'),/DTEND:20270121T000000Z/);
});

test('recorded cloud data changes the relay but still calls for caution',()=>{
  const options={cache:real,forecasts:cloudyDay.forecasts,after:cloudyDay.at};
  const p=assess(weatherGroup,options);
  assert.equal(p.risk,2);
  assert.equal(p.pairs,2299);
  assert.deepEqual(p.cloudChoice,{changed:true,previous:'singapore',proposed:'taipei',before:99.2,after:89.8});
  assert.deepEqual(p.legs.map(l=>new Date(l.at).toISOString().slice(11,16)),['21:40','22:00']);
  assert.match(cloudNote(p),/99\.2% to 89\.8%/);
  const rerouted=assess(weatherGroup,{...options,busy:{taipei:[[0,1440]]}});
  assert.equal(rerouted.tallies.find(t=>t.id==='taipei').count,0);
  assert.notEqual(rerouted.legs[0].to.city,'taipei');
  assert.notEqual(rerouted.legs[0].from.cover,null);
});

test('today uses the request clock while a historical date and a replay use the full day',()=>{
  const day=story.day;
  const last=Date.parse(day+'T20:09:00.000Z');
  const justAfter=last+1;
  const run=now=>plan(story,{cache:real,after:windowStart(day,now)});
  assert.equal(run(last).pairs,42);
  assert.equal(run(last).legs[0].at,last);
  assert.equal(run(justAfter).pairs,0);
  assert.equal(run(justAfter).legs.length,0);
  assert.equal(run(null).pairs,420);
  assert.equal(run(Date.parse(day+'T23:59:59.999Z')).pairs,0);
  assert.equal(run(Date.parse('2027-01-21T00:00:00.000Z')).pairs,420);
  assert.equal(windowStart('2027-01-21',last),0);
  assert.equal(windowStart(day,Date.parse('2027-01-20T00:00Z')),Date.parse('2027-01-20T00:00Z'));
  assert.throws(()=>windowStart(day,NaN));
});

test('the next opening never promises dates past the final supported UTC day',()=>{
  let seen=0;
  const start=new Date('2026-01-01T00:00:00Z');
  for (const d=new Date(start); d.getUTCFullYear()<2036; d.setUTCDate(d.getUTCDate()+1)) {
    const day=d.toISOString().slice(0,10);
    const remaining=d.getUTCFullYear()===2035 && d.getUTCMonth()===11 ? 31-d.getUTCDate() : 30;
    assert.equal(daysAhead(day),remaining);
    seen++;
  }
  assert.equal(seen,3652);
  assert.equal(searchPeriod(daysAhead('2035-12-01')),'the next 30 UTC days');
  assert.equal(searchPeriod(daysAhead('2035-12-29')),'the next 2 UTC days');
  assert.equal(searchPeriod(daysAhead('2035-12-30')),'the next UTC day');
  assert.throws(()=>searchPeriod(daysAhead('2035-12-31')));
  assert.throws(()=>daysAhead('2036-01-01'));
  assert.throws(()=>daysAhead('2035-02-29'));
});

test('Paris and Mexico City straddle the autumn clock change without reversing the explanation',()=>{
  const trip={day:'2028-10-29',from:'mexico',to:'paris',via:[]};
  const closed=plan(trip,{cache:real});
  assert.deepEqual(closed.overlap,[[27,66]]);
  assert.equal(closed.opportunities,30);
  assert.equal(closed.direct,0);
  assert.match(whyPlan(closed),/02:27 UTC\+02:00 to 02:06 UTC\+01:00/);
  assert.match(whyPlan(closed),/back/);
  assert.equal(closed.clockStops,0);
  const hours={mexico:'night',paris:'night'};
  const open=plan({...trip,hours},{cache:real});
  assert.equal(open.direct,23);
  assert.equal(open.clockStops,7);
  assert.match(timeChecks(open),/7 .*clock/);
  const late=plan({...trip,hours},{cache:real,after:Date.parse('2028-10-29T00:51Z')});
  assert.equal(late.opportunities,6);
  assert.equal(late.clockStops,6);
  assert.equal(late.direct,0);
  assert.doesNotMatch(whyPlan(late),/available hours|outside/);
  assert.match(whyPlan(late),/clock change/);
});

test('London callers can distinguish the two 01:00 starts on 29 October 2028',()=>{
  const trip={day:'2028-10-29',from:'recife',to:'london',via:[],hours:{recife:'night',london:'night'}};
  const early=plan(trip,{cache:real,busy:{london:[[10,1440]]}});
  const late=plan(trip,{cache:real,busy:{london:[[0,60],[70,1440]]}});
  assert.match(timing(early),/London at 01:00 UTC\+01:00/);
  assert.match(timing(late),/London at 01:00 UTC\+00:00/);
  assert.equal(describe(early.legs[0].to).iso,'2028-10-29T01:00+01:00');
  assert.equal(describe(late.legs[0].to).iso,'2028-10-29T01:00+00:00');
  assert.match(describe(early.legs[0].to).date,/UTC\+01:00/);
  assert.match(describe(late.legs[0].to).date,/UTC\+00:00/);
  assert.match(calendar(early,'london'),/DTSTART:20281029T000000Z/);
  assert.match(calendar(late,'london'),/DTSTART:20281029T010000Z/);
  assert.equal(describe(early.legs[0].from).iso,'2028-10-28T21:00-03:00');
  assert.doesNotMatch(describe(early.legs[0].from).date,/UTC/);
});

test('Tomorrow follows the UTC day and leaves the recorded example untouched',()=>{
  for (const [a,b] of [['2026-12-31','2027-01-01'],['2027-01-05','2027-01-06'],['2028-02-28','2028-02-29']]) {
    const input=tomorrowGroup(Date.parse(a+'T23:59:59.999Z'));
    assert.deepEqual(input,{...weatherGroup,day:b});
  }
  assert.equal(weatherGroup.day,'2027-01-02');
});

test('The first January opening follows two different reasons for no call',()=>{
  for (const d of [4,5,6,7,8,9,10,11,12]) {
    const p=plan(tomorrowGroup(Date.UTC(2027,0,d-1)),{cache:real});
    const why=noCallReason(p);
    if (d===12) {
      assert.equal(p.direct,44);
      assert.equal(p.legs.length,1);
      assert.equal(why,'');
    } else {
      assert.equal(p.pairs+p.direct,0);
      if (d===5) assert.match(why,/no ten-minute opening/);
      else if (d>=6 && d<=9) assert.match(why,/Less than 5%/);
      else assert.match(why,/no single friend/);
    }
  }
});

test('A closed search day takes precedence over the phase',()=>{
  const p=plan({...weatherGroup,day:'2027-01-07'},{after:Date.parse('2027-01-07T23:50:01Z'),cache:real});
  assert.equal(p.floor,1431);
  assert.match(noCallReason(p),/too little time/);
});

test('A missing hourly value cannot erase a heavy cloud warning or imply a precise peak',()=>{
  const h=Date.parse(story.day)/3600000;
  // From 00:51 to 01:01 we need the hourly values at 00, 01 and 02.
  for (const value of [0,70,70.1,100]) {
    for (const hours of [{[h]:value},{[h+1]:value},{[h+2]:value},{[h]:0,[h+2]:value}]) {
      const p=plan(query,{cache:twoWindows(51,71),forecasts:{seoul:{hours}}});
      assert.equal(p.pairs,1);
      assert.equal(p.risk,value>70 ? 2 : 1);
      const first=p.legs[0].from;
      assert.equal(first.cover,null);
      assert.equal(first.knownPeak,value);
      assert.ok(coverText(p).includes('at least '+value+'% (partial forecast)'));
    }
  }
});

test('calendar and copy guard the whole relay at the instant of action',()=>{
  const route=plan(story,{cache:real});
  const [first,last]=route.legs;
  assert.equal(exportWarning(route,first.at-1),'');
  assert.match(exportWarning(route,first.at),/first call/);
  assert.match(exportWarning(route,first.at+1),/new relay/);
  assert.match(exportWarning(route,last.at-1),/new relay/);
  assert.match(exportWarning(route,last.end),/new relay/);
  const direct={legs:[last]};
  assert.equal(exportWarning(direct,last.at-1),'');
  assert.match(exportWarning(direct,last.at),/start time has passed/);
  assert.match(exportWarning(direct,last.end),/choose a new time/);
  for(const legs of [[],[{at:NaN}],[{}]]) assert.match(exportWarning({legs},first.at),/No call/);
});
