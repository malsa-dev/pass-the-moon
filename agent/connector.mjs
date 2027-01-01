import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';

const run = promisify(execFile);
export const digest = b=>createHash('sha256').update(b).digest('hex').slice(0,12);

export async function findGateway(name) {
  if (!['box','moon-hours'].includes(name)) throw new Error('Unknown provider');
  const {stdout} = await run('sprite-env',['connectors','find',name],{
    timeout:4000,maxBuffer:128*1024,windowsHide:true
  });
  const ans = JSON.parse(stdout);
  if (ans.match !== 'connected' || !ans.connector?.gateway_base_url) throw new Error('Connect the schedule provider');
  const url = new URL(ans.connector.gateway_base_url);
  if (!['http:','https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('Invalid gateway');
  return url.href.replace(/\/$/,'');
}

async function readSmall(r) {
  if (r.status !== 200 || Number(r.headers.get('content-length'))>16384) {
    await r.body?.cancel();
    throw new Error('Calendar unavailable');
  }
  const buffers=[];
  let n=0;
  for await (const part of r.body) {
    n+=part.byteLength;
    if (n>16384) throw new Error('Calendar too large');
    buffers.push(part);
  }
  return Buffer.concat(buffers);
}

// No provider secret is in this process, in a URL parameter, or in the app.
// Only the connector in the Sprite's own access policy can supply the file.
export function connect({file,find=findGateway,request=fetch,provider='Box'}) {
  if (!['Box','Shared calendar'].includes(provider)) throw new Error('Choose a calendar connector');
  if (provider==='Box' && !/^\d{1,24}$/.test(file||'')) throw new Error('Set the Box file ID');
  return async function readCalendar() {
    const box=provider==='Box';
    const base=await find(box?'box':'moon-hours');
    const path=box?'/2.0/files/'+file+'/content':'/circle';
    const signal=AbortSignal.timeout(6000);
    const opts={redirect:'manual',cache:'no-store',signal};
    let result=await request(base+path,opts);
    if (box && result.status===302) {
      const target=new URL(result.headers.get('location'));
      await result.body?.cancel();
      if (target.protocol!=='https:'||target.username||target.password||target.port||
          !(target.hostname==='dl.boxcloud.com'||target.hostname.endsWith('.boxcloud.com'))) {
        throw new Error('Unexpected download host');
      }
      // Box issues a temporary download URL. Follow only this single hop without headers.
      result=await request(target,opts);
    }
    const data=await readSmall(result);
    const doc=JSON.parse(data.toString('utf8'));
    return {provider,doc,digest:digest(data)};
  };
}
