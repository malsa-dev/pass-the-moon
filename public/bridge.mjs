import {story, weatherGroup, tomorrowGroup} from './circles.mjs';
import {validateTrip} from './plan.mjs';

// The remote service only plans for two fictional groups. Client plans
// outside those groups never leave the browser.
export function signature(result) {
  return JSON.stringify([result.direct,result.pairs,result.risk,...result.legs.map(l=>[l.from.city,l.to.city,l.at])]);
}

export function checkPacket(packet, name, expectChange = packet?.changed) {
  if (!['story','clouds'].includes(name) || packet?.sample !== name || !Number.isSafeInteger(packet.at) ||
      typeof packet.changed!=='boolean' || packet.changed!==expectChange || (packet.changed && name!=='story') ||
      !['Box','Shared calendar'].includes(packet.provider) || !/^[a-f0-9]{12}$/.test(packet.digest)) {
    throw new Error('Unrecognised shared plan');
  }
  const spec = validateTrip(packet.trip);
  const group = name==='story'?story:weatherGroup;
  if (spec.from!==group.from || spec.to!==group.to || spec.via.join()!==group.via.join() ||
      (name==='story' && spec.day!==group.day) ||
      (name==='clouds' && spec.day!==tomorrowGroup(packet.at).day)) {
    throw new Error('Demo group changed');
  }
  if (packet.changed && !packet.busy?.london?.some(([a,b])=>a===1209 && b===1210)) throw new Error('Missing one-minute conflict');
  if (typeof packet.witness!=='string' || packet.witness.length > 250) throw new Error('Missing route check');
  for (const [id,items] of Object.entries(packet.busy||{})) {
    if (!spec.ids.includes(id) || !Array.isArray(items) || items.length>16 ||
        items.some(pair=>!Array.isArray(pair)||pair.length!==2||pair.some(i=>!Number.isInteger(i))||
          pair[0]<0||pair[1]>1440||pair[0]>=pair[1])) throw new RangeError('Invalid shared hours');
  }
  for (const [id,values] of Object.entries(packet.forecasts||{})) {
    if (!spec.ids.includes(id) || !Number.isFinite(values.issued) || !values.hours ||
        values.issued < packet.at - 12*3600000 || values.issued > packet.at + 300000 ||
        Object.keys(values.hours).some(h=>!/^\d+$/.test(h)||+h<spec.start/3600000||+h>spec.start/3600000+24) ||
        Object.keys(values.hours).length>25 || Object.values(values.hours).some(n=>!Number.isFinite(n)||n<0||n>100)) {
      throw new RangeError('Invalid weather');
    }
  }
  return {input:spec, options:{busy:packet.busy??{}, forecasts:packet.forecasts??{}}};
}
