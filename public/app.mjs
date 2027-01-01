import {validateDay, validateTrip, daysAhead} from './plan.mjs';
import {story,storyBusy,weatherGroup,cloudyDay,tomorrowGroup} from './circles.mjs';
import {town,timing,timeChecks,coverText,whyPlan,dayText,cloudNote,searchPeriod} from './presentation.mjs';
import {checkPacket,signature} from './bridge.mjs';
import {agentOrigin} from './runtime.mjs';
import {$,say,drawStars,timetable,title,chart,play,stopShow} from './stage.mjs';
import {edit,openSettings,prepareExport} from './editor.mjs';

let current, work, net, sequence=0, source={}, running=false;
const focus = id => {$(id).focus({preventScroll:true});$(id).scrollIntoView({block:'nearest'});};
function enable(busy) {
  running=busy;
  for (const id of ['decline','save','nextNight','watch','weather','replay','update','original','editCities','current','previous','tomorrow','why']) {
    $(id).disabled=busy;
  }
  if (!busy && current) {
    $('previous').disabled=current.query.day==='2026-01-01';
    $('tomorrow').disabled=daysAhead(current.query.day)===0;
  }
  $('night').setAttribute('aria-busy',String(busy));
}
function reset() {
  ++sequence;
  if(net) net.abort();
  net=null;
  if(work) work.terminate();
  work=null;
  $('cancel').hidden=true;
  stopShow(current);
  enable(false);
}
function fail(text) {
  reset();
  $('warning').hidden=false;
  say('warning',text);
  say('note','');
}

function setWhy(visible,move=false) {
  $('why').setAttribute('aria-expanded',String(visible));
  $('evidence').hidden=!visible;
  $('why').querySelector('span').textContent=visible?'Hide details':current?.legs.length===0?'Why no call?':'Why these times?';
  if (visible && move) focus('evidence');
}
function clash(p,context) {
  return context.sample==='story' && p.legs.length===2 && p.legs[0].to.city==='london';
}
function changeNote(p) {
  const before=source.previous;
  if (!before) return '';
  const {city,original}=before;
  const msg=source.sample==='changed'?'London is busy from 20:09 to 20:10. ':town(city)+' is unavailable for this day. ';
  const first=original.tallies.find(t=>t.id===city)?.first;
  const remaining=p.tallies.find(t=>t.id===city)?.first;
  const tally=first && !remaining?(first===1?'The only first-call start is lost. ':'All '+first+' first-call starts are lost. '):'';
  if (p.legs.length!==2) return msg+tally;
  const same=p.legs.every((l,i)=>l.at===original.legs[i].at);
  return msg+tally+town(p.legs[0].to.city)+(same?' keeps both times. ':' can take both calls. ');
}
function titleStatus(p) {
  const {kind,report}=source;
  const privatePlan=kind==='private';
  const now=Date.now();
  const past=p.legs.filter(l=>l.at<now).length;
  const caution=p.risk===2?'The forecast shows over 70% cloud near a call. Check again before you go.':'';
  const warning=kind==='replay'?
    (p.risk===2?'The recorded forecast still showed heavy cloud. This example is for comparison only.':'These times use a recorded forecast for 2 January 2027.'):
    [past?(past===p.legs.length?'These start times have passed. Choose a future date.':'The first start time has passed. Choose a new time for the relay.'):'',caution].filter(Boolean).join(' ');
  say('warning',warning);
  $('warning').hidden=!warning;
  say('groupLabel',privatePlan?'Your cities, on this device':'Example circle');
  const explanation=privatePlan?'This plan stays on your device. Only the examples contact the remote agent.':
    'The friends and their calendars are fictional. The sky is calculated for each city.';
  say('status',report||explanation);
  say('liveTitle',privatePlan?'Explore the examples':'Try a change of plans');
  const dates=p.legs.flatMap(l=>[l.from.start.date,l.to.start.date]);
  const onAnotherDay=dates.length && dates.every(day=>day===dates[0]) && dates[0]!==p.query.day;
  const localNote=onAnotherDay?'Both clocks show '+dayText(dates[0],true)+' for this UTC search. ':
    'Each call starts at the same instant on both clocks. ';
  const detail=changeNote(p) || cloudNote(p) || (clash(p,source) && p.direct===0?whyPlan(p).split('. ')[0]+'. ':
    p.legs.length?localNote:'');
  const weather=p.risk===1?'Weather unconfirmed.':p.risk!==null?'Cloud data from MET Norway. See details.':'';
  const localDay=privatePlan && p.floor>0;
  const lead=kind==='replay'?'Forecast replay for 2 Jan 2027. ':
    source.sample==='clouds' && kind==='demo'?'Tomorrow in UTC. Forecast unavailable. ':
    localDay?'Today, remaining times only. ':privatePlan?'Local plan. ':kind==='remote'?'Shared demo. ':'Example. ';
  const alternative=!p.legs.length && source.sample==='clouds'?'Try Replay 2 Jan below to see how a forecast changes the route. ':'';
  say('note',lead+alternative+detail+weather);
}
function present(p,context,nav) {
  current=p;
  source=context;
  enable(false);
  $('cancel').hidden=true;
  stopShow();
  title(p);
  timetable(p);
  const relay=p.legs.length===2;
  $('decline').hidden=!source.previous && !relay;
  const label=$('decline').querySelector('span');
  if (source.previous) label.textContent='Bring back '+town(source.previous.city);
  else if (clash(p,source)) label.textContent='Block 20:09 in London';
  else if (relay) label.textContent=town(p.legs[0].to.city)+' is busy';
  $('decline').title=clash(p,source)?'Give London a one-minute conflict in the shared example':'';
  $('save').hidden=!p.legs.length || context.kind==='replay';
  $('nextNight').hidden=!!p.legs.length || daysAhead(p.query.day)===0;
  chart(p);
  say('explain',whyPlan(p));
  say('counts',timeChecks(p));
  say('clouds',coverText(p));
  titleStatus(p);
  $('why').querySelector('span').textContent=$('evidence').hidden?(p.legs.length?'Why these times?':'Why no call?'):'Hide details';
  say('announce',changeNote(p)+(p.legs.length?timing(p):'No route on '+dayText(p.query.day,true)));
  if (nav==='top') window.scrollTo(0,0);
  if (nav==='times') focus('times');
  if (nav==='alternate') focus('decline');
}

function local(input, context = {}) {
  const {nav='',forward=false,options={},witness}=context;
  const id=++sequence;
  stopShow(current);
  enable(true);
  say('warning','');
  $('warning').hidden=true;
  say('note',forward?'Checking '+searchPeriod(daysAhead(input.day))+'…':'Checking every minute…');
  $('cancel').hidden=!forward;
  try {
    if(!work) work=new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'});
    work.onerror=()=>sequence===id && fail('The sky calculation could not start. Reload to try again.');
    work.onmessage=({data})=>{
      if (sequence!==id || data.id!==id) return;
      if (data.search) {
        say('note','Checking '+dayText(data.search.day,true)+' ('+data.search.n+' of '+data.search.limit+')…');
      } else if ('empty' in data) {
        enable(false);
        $('cancel').hidden=true;
        say('note',data.empty?'No match in '+searchPeriod(data.empty)+'. Try different hours or another friend.'
          :'The calendar ends here. Try an earlier date.');
        $('editCities').focus();
      } else if (data.error || !data.result) {
        fail('Could not calculate these hours. Check the cities and date.');
      } else {
        if(witness!==undefined && witness!==signature(data.result)) return fail('The two calculations disagree. The previous result is still shown. Try again.');
        present(data.result,context,nav);
      }
    };
    const requestedAt=context.kind==='private'?Date.now():null;
    work.postMessage({id,input,options,forward,requestedAt});
  } catch {
    fail('Open this page on a web host that can load its calculation worker.');
  }
}
function choose(input,nav='top',kind='private') {
  setWhy(false);
  local(input,{kind,nav,sample:input===story?'story':''});
}
function changeDay(n) {
  if (!current||running) return;
  const date=new Date(validateDay(current.query.day)+n*86400000).toISOString().slice(0,10);
  choose({...current.query,day:date},'',source.kind==='private'?'private':'demo');
}
function replacement() {
  if(!current||running) return;
  if(source.previous) {
    const {original,context}=source.previous;
    present(original,context,'alternate');
    return;
  }
  const city=current.legs[0].to.city;
  const previous={city,original:current,context:source};
  if (clash(current,source)) return remote('changed',previous);
  const options={...source.options,busy:{...source.options?.busy,[city]:[[0,1440]]}};
  const report='Recalculated on your device with the same sky and weather data. The original calendar is unchanged.';
  local(current.query,{kind:source.kind,nav:'alternate',options,previous,report});
}
function demoFallback(sample,previous) {
  if(sample==='clouds') {
    const input=tomorrowGroup(Date.now());
    if (input.day>'2035-12-31' || input.day<'2026-01-01') return fail('Tomorrow is outside the 2026–2035 calendar.');
    local(input,{kind:'demo',sample,nav:'times',
      report:'The shared service is unavailable. This device checked tomorrow’s sky and local hours without a forecast.'});
  } else if (sample==='changed') {
    const options={...source.options,busy:{...source.options?.busy,london:[...(source.options?.busy?.london??[]),...storyBusy.london]}};
    local(current.query,{kind:'demo',sample,nav:'alternate',previous,options,
      report:'The shared service is unavailable. The one-minute change was applied to the displayed schedule on this device.'});
  } else {
    local(story,{kind:'demo',sample,nav:'times',report:'The shared service is unavailable. This example was computed here using the bundled hours.'});
  }
}
async function remote(sample,previous=null) {
  if(running) return;
  const id=++sequence;
  setWhy(false);
  stopShow(current);
  enable(true);
  const controller=new AbortController();
  net=controller;
  const timeout=setTimeout(()=>controller.abort(),19000);
  say('note',sample==='changed'?'Looking for another friend who can keep both calls…':'Checking the shared example…');
  say('status','Reading the example circle’s latest availability and checking the sky…');
  $('cancel').hidden=false;
  try {
    const url=new URL((agentOrigin || location.origin)+'/api/plan/'+sample);
    const res=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',redirect:'error',signal:controller.signal});
    if(!res.ok) throw new Error('Service unavailable');
    const packet=await res.json();
    if(sequence!==id) return;
    const changed=sample==='changed';
    const {input,options}=checkPacket(packet,changed?'story':sample,changed);
    if (!packet.witness || Math.abs(Date.now()-packet.at)>300000) throw new Error('Expired answer');
    if (sample==='clouds' && input.day!==tomorrowGroup(Date.now()).day) throw new Error('UTC date changed');
    const report='The Fly.io Sprite read the example hours through '+packet.provider+'. '+
      (packet.replanned?'The schedule changed during the search, so it searched again. ':'')+
      (packet.weatherChangedRoute?'Clouds changed the best route or start time. ':'')+
      'Your browser matched the route and counts. Checked at '+
      new Date(packet.at).toISOString().slice(11,16)+' UTC. Schedule reference '+packet.digest+'.';
    local(input,{sample,previous,kind:'remote',nav:changed?'alternate':'times',options,report,witness:packet.witness});
  } catch {
    if (sequence===id) demoFallback(sample,previous);
  } finally {
    clearTimeout(timeout);
    if (net===controller) net=null;
  }
}

$('previous').addEventListener('click',()=>changeDay(-1));
$('tomorrow').addEventListener('click',()=>changeDay(1));
$('current').addEventListener('click',()=>openSettings(current?.query??story,true));
$('editCities').addEventListener('click',()=>{stopShow(current);openSettings(current?.query??story,false);});
$('decline').addEventListener('click',replacement);
$('watch').addEventListener('click',()=>play(current));
$('why').addEventListener('click',()=>setWhy($('evidence').hidden,true));
$('closeWhy').addEventListener('click',()=>{setWhy(false);$('why').focus();});
$('home').addEventListener('click',event=>{
  event.preventDefault();
  reset();
  choose(story,'top','demo');
});
$('original').addEventListener('click',()=>choose(story,'top','demo'));
$('weather').addEventListener('click',()=>remote('clouds'));
$('replay').addEventListener('click',()=>{
  if (running) return;
  setWhy(false);
  local(weatherGroup,{kind:'replay',sample:'archive',nav:'times',options:{forecasts:cloudyDay.forecasts,after:cloudyDay.at},
    report:'This example uses MET Norway forecasts collected on 1 Jan 2027 for 2 Jan UTC. It runs on this device.'});
});
$('update').addEventListener('click',()=>remote('story'));
$('nextNight').addEventListener('click',()=>{
  if (!current || running || daysAhead(current.query.day)===0) return;
  local(current.query,{kind:source.kind==='private'?'private':'demo',nav:'times',forward:true});
});
$('cancel').addEventListener('click',()=>{
  reset();
  if(current) {
    present(current,source,'times');
    say('announce','Search stopped. The last complete schedule is shown.');
  }
});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&!document.querySelector('dialog[open]')) {
    stopShow(current);
    if(!$('cancel').hidden) $('cancel').click();
  }
});
edit(input=>choose(input));
prepareExport(()=>current);
drawStars();
local(story,{kind:'demo',sample:'story'});
