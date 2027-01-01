import {assess, makeCache, validateTrip} from '../public/plan.mjs';
import {story,weatherGroup} from '../public/circles.mjs';
import {signature,checkPacket} from '../public/bridge.mjs';

const day = 86400000;
const identity = t=>[t.from,t.to,...t.via].join('/');
function select(circle, sample, changed, now) {
  if (!['story','clouds'].includes(sample) || circle.doc.version !== 1) throw new Error('Unknown example');
  const profile=circle.doc[sample];
  const preset=sample==='story'?story:weatherGroup;
  const spec=validateTrip({...profile,day:sample==='story'?story.day:new Date(now+day).toISOString().slice(0,10)});
  if (identity(spec)!==identity(preset)) throw new Error('Unknown circle');
  const {from,to,via,hours}=spec;
  const trip={from,to,via,hours,day:spec.day};
  const busy=Object.fromEntries(spec.ids.map(city=>[city,[
    ...(profile.busy?.[city]??[]),
    ...(changed?(profile.change?.[city]??[]):[])
  ]]));
  const packet={sample,changed,at:now,trip,busy,provider:circle.provider,digest:circle.digest,forecasts:{},witness:''};
  checkPacket(packet,sample);
  return {spec,packet};
}

function trim(forecasts, spec) {
  const first=spec.start/3600000;
  const results={};
  for (const id of spec.ids) {
    const f=forecasts[id];
    if (!f) continue;
    const rows=Object.entries(f.hours).filter(([h])=>+h>=first && +h<=first+24);
    if (rows.length) results[id]={issued:f.issued,hours:Object.fromEntries(rows)};
  }
  return results;
}

// A visitor cannot supply a URL, a file ID, a location or a calendar body.
// Compare the source after searching. A changed schedule invalidates the plan.
export function createAgent({read, weather, now=Date.now, cache=makeCache(12)}) {
  const pending=new Map();
  async function compute(sample, changed) {
    let circle=await read();
    for (let pass=0;pass<2;++pass) {
      const {packet,spec}=select(circle,sample,changed,now());
      const forecasts=trim(await weather(spec.ids,spec.start),spec);
      const options={cache,forecasts,busy:packet.busy};
      const initial=assess(packet.trip,options);
      const after=await read();
      if (after.digest!==circle.digest || circle.provider!==after.provider) {
        circle=after;
        continue;
      }
      const payload={
        ...packet,forecasts,witness:signature(initial),
        replanned:pass===1,
        weatherChangedRoute:initial.cloudChoice?.changed??false
      };
      checkPacket(payload,sample);
      return payload;
    }
    throw new Error('The group changed twice. Request a fresh plan.');
  }
  return async function propose(sample,changed=false) {
    if (sample!=='story' && sample!=='clouds') throw new Error('Unknown request');
    if (changed && sample!=='story') throw new Error('Unknown change');
    const key=sample+Number(changed);
    if (pending.has(key)) return pending.get(key);
    const flight=compute(sample,changed);
    pending.set(key,flight);
    try { return await flight; } finally { pending.delete(key); }
  };
}
