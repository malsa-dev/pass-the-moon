import {town,dayText,describe,callRange,limb,startText,searchPeriod,noCallReason} from './presentation.mjs';
import {minute,daysAhead} from './plan.mjs';

export const $ = id => document.getElementById(id);
export const say = (id,text) => { $(id).textContent=text; };
export function element(tag,classes,text) {
  const el=document.createElement(tag);
  if (classes) el.className=classes;
  if (text !== undefined) el.textContent=text;
  return el;
}
export function vector(tag,attrs) {
  const el=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for (const [k,v] of Object.entries(attrs)) el.setAttribute(k,v);
  return el;
}
export function icon(id) {
  const svg=vector('svg',{'aria-hidden':'true',class:'ico'});
  svg.append(vector('use',{href:'#'+id}));
  return svg;
}

export function drawStars() {
  const sky=$('stars');
  const marks=document.createDocumentFragment();
  let seed=764;
  function draw() {
    seed=(seed*16807)%2147483647;
    return seed/2147483647;
  }
  for(let i=0;i<222;i++) {
    const x=draw(), y=draw(), k=draw();
    if (Math.abs(x-.5)<.24 && y>.23 && y<.66) continue;
    const point=vector('circle',{cx:x*100+'%',cy:y*100+'%',r:Math.max(.48,k*1.52),
      fill:i%3?'#ffe2b4':'#c5afe8',opacity:.24+draw()*.66});
    marks.append(point);
  }
  for (const [x,y,w] of [[7,23,12],[19,20,17],[27,28,9],[36,21,12],[65,15,10],
      [73,27,15],[84,30,10],[93,22,11],[12,35,7],[55,12,7],[21,42,12],[79,41,8]]) {
    const holder=vector('svg',{x:x+'%',y:y+'%',width:w,height:w*1.24,viewBox:'-12 -15 24 30'});
    holder.append(vector('path',{d:'M0-15Q1-1 12 0Q1 1 0 15Q-1 1-12 0Q-1-1 0-15',fill:'#ffce91'}));
    marks.append(holder);
  }
  sky.replaceChildren(marks);
}

function endpoint(view) {
  const {date,direction,elevation,full,iso}=describe(view);
  const block=element('div','person');
  block.setAttribute('role','group');
  block.setAttribute('aria-label',full);
  const time=element('time','num',view.start.time);
  time.dateTime=iso;
  const pointing=element('span','viewpoint');
  pointing.append(icon('compass'),direction + ', ' + elevation + '° up');
  block.append(element('strong','place',town(view.city)), time, element('span','localDay',date),pointing);
  return block;
}

export function timetable(p) {
  const list=$('times');
  const n=p.legs.length;
  list.replaceChildren();
  list.className = ['none','direct','relay'][n];
  if (!n) {
    const days=daysAhead(p.query.day);
    const tip=days ? 'We can check '+searchPeriod(days)+' with these cities and local hours, using sky positions only.'
      : 'The calendar ends here. Try an earlier date or change the local hours.';
    list.append(element('h2','','No time together on this UTC day'), element('p','',noCallReason(p)), element('p','',tip));
    return;
  }
  for(const [i,l] of p.legs.entries()) {
    const card=element('article','call');
    const heading=element('h3','', n===1 ? 'Direct call' : i===0 ? 'First call' : 'Second call');
    heading.append(element('span','','10 minutes'));
    const flight=element('span','flight');
    flight.append(icon('plane'));
    card.append(heading,endpoint(l.from),flight,endpoint(l.to));
    list.append(card);
  }
}
export function title(p) {
  const {from,to}=p.query;
  say('fromCity',town(from));
  say('join','to');
  say('toCity',town(to));
  $('show').classList.toggle('compact',town(from).length+town(to).length>19);
  const n=p.legs.length;
  say('bridge',n===2?'via '+town(p.legs[0].to.city):n===1?'under one Moon':'no shared window');
  $('trail').dataset.route=['none','direct','relay'][n];
  const fraction=p.legs[0]?.from.light ?? (1-Math.cos(p.phase*Math.PI/180))/2;
  $('limb').setAttribute('d',limb(fraction,p.phase<180));
  say('dayText',dayText(p.query.day,true));
  $('current').setAttribute('aria-label','Change search day, '+dayText(p.query.day,true)+' UTC');
  $('previous').disabled=p.query.day==='2026-01-01';
  $('tomorrow').disabled=daysAhead(p.query.day)===0;
  $('watch').hidden=!n;
  $('watch').querySelector('span').textContent=n===1?'See the call':'Watch the relay';
  $('watch').querySelector('use').setAttribute('href','#play');
  $('watch').setAttribute('aria-pressed','false');
  $('scene').hidden=true;
  restSpark(p);
}
function locate(path,r) {
  const el=$(path);
  const pos=el.getPointAtLength(el.getTotalLength()*r);
  $('spark').setAttribute('transform','translate('+pos.x+' '+pos.y+')');
}
function restSpark(p) {
  if (p.legs.length) locate(p.legs.length===2?'leg1':'oneWay',.22);
}

let frame=0;
export function stopShow(p) {
  cancelAnimationFrame(frame);
  frame=0;
  $('times').classList.remove('isRunning');
  for(const a of $('times').children) a.classList.remove('speaking');
  delete $('trail').dataset.number;
  $('scene').hidden=true;
  if (!p) return;
  $('watch').querySelector('span').textContent=p.legs.length===1?'See the call':'Watch the relay';
  $('watch').querySelector('use').setAttribute('href','#play');
  $('watch').setAttribute('aria-pressed','false');
  restSpark(p);
}

export function play(p) {
  const button=$('watch');
  if (button.getAttribute('aria-pressed')==='true') return stopShow(p);
  const less=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const single=p.legs.length===1;
  let step=-1;
  const begin=performance.now();
  const stride=4200;
  button.querySelector('span').textContent='End preview';
  button.querySelector('use').setAttribute('href','#x');
  button.setAttribute('aria-pressed','true');
  $('times').classList.add('isRunning');
  $('scene').hidden=false;
  function tick(t) {
    const playable=Math.max(0,(t-begin)/stride);
    const i=Math.floor(playable);
    if (i>=p.legs.length) {stopShow(p);return}
    const leg=p.legs[i];
    const path=single?'oneWay':'leg'+(i+1);
    if(step!==i) {
      step=i;
      $('trail').dataset.number=String(i+1);
      Array.from($('times').children).forEach((el,k)=>el.classList.toggle('speaking',k===i));
      const line=town(leg.from.city)+' '+leg.from.start.time+' to '+town(leg.to.city)+' '+leg.to.start.time;
      say('scene',line);
      say('announce',startText(leg.from)+' with '+startText(leg.to));
    }
    const u=Math.min(1,(playable-i)/.9);
    locate(path,less ? .52 : 1-Math.pow(1-u,2.25));
    frame=requestAnimationFrame(tick);
  }
  frame=requestAnimationFrame(tick);
}

export function chart(p) {
  const host=$('bars');
  const ticks=element('div','chart');
  ticks.append(element('strong','','UTC'));
  const axis=element('div','axis');
  for (const x of ['00','06','12','18','24']) axis.append(element('span','',x));
  ticks.append(axis);
  host.replaceChildren(ticks);
  const order = [...new Set([p.query.from,p.legs[0]?.to.city,...p.query.via,p.query.to].filter(Boolean))];
  for(const id of order) {
    const row=p.intervals.find(v=>v.id===id);
    const line=element('div','chart');
    const name=element('strong','',town(id));
    const box=element('div','track');
    const content=vector('svg',{viewBox:'0 0 1440 24',preserveAspectRatio:'none','aria-hidden':'true'});
    function band(start,width,top,height,fill) {
      content.append(vector('rect',{x:start,y:top,width,height,fill}));
    }
    for(const [a,b] of row.sky) band(a,Math.min(b+1,1440)-a,3,18,'#7564a1');
    for(const [a,b] of row.usable) band(a,b+1-a,8,8,'#ded1f7');
    for(const x of [360,720,1080]) band(x,2,0,24,'#b9a8d9');
    const calls=[];
    for(const leg of p.legs) {
      if (![leg.from.city,leg.to.city].includes(id)) continue;
      const [a,b]=callRange(p,leg);
      band(a,b-a,0,24,'#ffb574');
      calls.push(new Date(p.query.start+a*minute).toISOString().slice(11,16));
    }
    box.append(content,element('span','sr',row.starts+' possible starts, '+
      (calls.length?'call at '+calls.join(' and ')+' UTC':'no call selected')));
    line.append(name,box);
    host.append(line);
  }
}
