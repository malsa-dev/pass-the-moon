import {cities} from './cities.mjs';
import {validateTrip} from './plan.mjs';
import {calendar,message,exportWarning} from './calendar.mjs';
import {town,dayText,describe} from './presentation.mjs';
import {$,say,icon,element} from './stage.mjs';

const zones=Object.keys(cities).sort((a,b)=>town(a).localeCompare(town(b),'en'));
const windows=[
  ['both','05–08 & 18–23:30'],['early','05:00–08:00'],['late','18:00–23:30'],
  ['short','06–08 & 19–22'],['night','Any hour']
];

function person(id,availability,role) {
  const group=element('fieldset');
  const label=element('label','',role);
  const city=element('select','town');
  const hours=element('select','period');
  for (const name of zones) city.add(new Option(town(name),name));
  city.value=id;
  for (const [key,name] of windows) hours.add(new Option(name,key));
  hours.value=availability||'both';
  const period=element('label','','Local hours');
  period.append(hours);
  hours.setAttribute('aria-label',role+', local hours');
  label.append(city);
  group.append(label,period);
  if(role.startsWith('Friend')) {
    const remove=element('button','iconButton');
    remove.type='button';
    remove.setAttribute('aria-label','Remove '+role.toLowerCase());
    remove.append(icon('x'));
    remove.addEventListener('click',()=>{
      group.remove();
      const saved=rows();
      rebuild(saved);
      $('add').focus();
    });
    group.append(remove);
  }
  return group;
}

function rows() {
  return [...$('people').children].map(g=>[g.querySelector('.town').value,g.querySelector('.period').value]);
}
function rebuild(values) {
  $('people').replaceChildren(...values.map(([id,h],i)=>person(id,h,i===0?'From':i===1?'To':'Friend '+(i-1))));
  $('add').hidden=values.length>=5;
  say('editError','');
}

export function openSettings(p, focusDate) {
  $('date').value=p.day;
  rebuild([p.from,p.to,...p.via].map(k=>[k,p.hours?.[k]]));
  $('settings').showModal();
  $('settings').scrollTop=0;
  if (focusDate) $('date').focus();
}
export function edit(run) {
  $('trip').addEventListener('input',()=>say('editError',''));
  $('trip').addEventListener('change',()=>say('editError',''));
  $('add').addEventListener('click',()=>{
    const ids=rows().map(r=>r[0]);
    const id=['london','lisbon','rome','tokyo','nyc',...zones].find(x=>!ids.includes(x));
    if (ids.length>=5) return;
    say('editError','');
    const choice=person(id,'both','Friend '+(ids.length-1));
    $('people').append(choice);
    $('add').hidden=ids.length+1>=5;
    choice.querySelector('.town').focus();
  });
  $('trip').addEventListener('submit',e=>{
    e.preventDefault();
    const values=rows();
    const [from,to,...via]=values.map(x=>x[0]);
    const input={day:$('date').value,from,to,via,hours:Object.fromEntries(values)};
    try {
      validateTrip(input);
    } catch(error) {
      say('editError',error.message);
      const duplicate=values.findIndex(([k],i)=>values.slice(0,i).some(([p])=>p===k));
      if (duplicate>=0) $('people').children[duplicate].querySelector('.town').focus();
      else $('date').focus();
      return;
    }
    $('settings').close();
    run(input);
  });
  for(const close of document.querySelectorAll('dialog .close')) close.addEventListener('click',()=>close.closest('dialog').close());
  function guide(credits) {
    $('guide').showModal();
    $('guide').scrollTop=credits?$('guide').scrollHeight:0;
  }
  $('how').addEventListener('click',()=>guide(false));
  $('sources').addEventListener('click',()=>guide(true));
}

export function prepareExport(getPlan) {
  function available(plan, now) {
    const warning=exportWarning(plan,now);
    $('download').disabled=$('copyText').disabled=!!warning;
    if (warning) {
      say('receipt',warning);
      if ($('export').open) $('receipt').scrollIntoView({block:'nearest'});
    }
    return !warning;
  }
  function showText() {
    const plan=getPlan(), who=$('person').value;
    const notes=document.createDocumentFragment();
    for (const leg of plan.legs) {
      if (who!=='all' && who!==leg.from.city && who!==leg.to.city) continue;
      const row=element('li');
      for (const view of [leg.from,leg.to]) {
        const item=element('div');
        const end=(view.start.date===view.end.date?'':dayText(view.end.date)+' ')+view.end.time;
        item.append(element('strong','',town(view.city)),
          element('span','',view.start.time+'–'+end),element('small','',describe(view).date+' '+view.start.date.slice(0,4)));
        row.append(item);
      }
      notes.append(row);
    }
    $('savedCalls').replaceChildren(notes);
    say('letter',message(plan,who));
    if (available(plan,Date.now())) say('receipt','Tentative calendar entries only. No alarms or invitations.');
  }
  $('save').addEventListener('click',()=>{
    const p=getPlan();
    const ids=new Set(p.legs.flatMap(l=>[l.from.city,l.to.city]));
    $('person').replaceChildren(new Option('Everyone','all'),...[...ids].map(id=>new Option(town(id),id)));
    $('notePreview').open=false;
    showText();
    $('export').showModal();
    $('export').scrollTop=0;
  });
  $('person').addEventListener('change',showText);
  $('download').addEventListener('click',()=>{
    const p=getPlan(), id=$('person').value;
    const now=Date.now();
    if (!available(p,now)) return;
    const file=new Blob([calendar(p,id,now)],{type:'text/calendar;charset=utf-8'});
    const url=URL.createObjectURL(file);
    const link=element('a');
    link.href=url;
    link.download='pass-the-moon-'+p.query.day+'-'+id+'.ics';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),15000);
    say('receipt','Open the .ics file in your calendar to review the times. No invitations were sent.');
  });
  $('copyText').addEventListener('click',async()=>{
    if (!available(getPlan(),Date.now())) return;
    try {
      await navigator.clipboard.writeText($('letter').textContent);
      say('receipt','Copied. Share the note when you’re ready.');
    } catch {
      $('notePreview').open=true;
      $('letter').scrollIntoView({block:'nearest'});
      const range=document.createRange();
      range.selectNodeContents($('letter'));
      const selected=window.getSelection();
      selected.removeAllRanges();
      selected.addRange(range);
      say('receipt','Copy the selected text with your device’s Copy command.');
    }
  });
}
