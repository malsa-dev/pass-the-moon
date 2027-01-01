import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {once} from 'node:events';
import {connect,digest} from '../agent/connector.mjs';
import {createAgent} from '../agent/agent.mjs';
import {createApp,settings} from '../agent/server.mjs';
import {readForecast,forecastClient} from '../agent/weather.mjs';
import {makeCache, plan} from '../public/plan.mjs';
import {checkPacket,signature} from '../public/bridge.mjs';
import {story,storyBusy} from '../public/circles.mjs';

const file=readFileSync(new URL('../demo/circle.json',import.meta.url));
const template=JSON.parse(file.toString());
const circle={doc:template,digest:digest(file),provider:'Box'};
const cache=makeCache(12);
const now=()=>Date.parse('2027-01-01T02:00:00Z');
const none=async()=>({});
const build=(read=async()=>circle,weather=none)=>createAgent({read,weather,now,cache});
const revision=doc=>({...circle,doc,digest:digest(JSON.stringify(doc))});

test('the exported circle matches the on-device example and one-minute change',()=>{
  const {busy,change,...spec}=template.story;
  assert.deepEqual(busy,{});
  assert.deepEqual(spec,story);
  assert.deepEqual(change,storyBusy);
});

test('a simulated gateway reads the two allowed calendar formats and limits downloads',async()=>{
  let names=[],urls=[];
  const find=async name=>{names.push(name);return 'https://gateway.example/source'};
  const request=async (url,opts)=>{
    urls.push(String(url));
    assert.equal(opts.redirect,'manual');
    assert.equal(opts.headers,undefined);
    if (urls.length===1) return Response.redirect('https://dl.boxcloud.com/fictional',302);
    return new Response(file);
  };
  const first=await connect({file:'123',find,request})();
  assert.deepEqual(first,circle);
  const second=await connect({provider:'Shared calendar',find,request})();
  assert.deepEqual(second,{...circle,provider:'Shared calendar'});
  assert.deepEqual(names,['box','moon-hours']);
  assert.deepEqual(urls,['https://gateway.example/source/2.0/files/123/content',
    'https://dl.boxcloud.com/fictional','https://gateway.example/source/circle']);
  assert.throws(()=>connect({file:'bad id'}));
  for(const response of [new Response('missing',{status:404}),new Response(' '.repeat(16385)),new Response('no JSON')]) {
    await assert.rejects(connect({file:'123',find,request:async()=>response}));
  }
});

test('same-time visitors share one search. Only the route and public times travel back',async()=>{
  let reads=0,lookups=0;
  const propose=build(async()=>{++reads;return {...circle,doc:{...template,unused:'not part of the answer'}}},
    async()=>{++lookups;return {}});
  const [a,b]=await Promise.all([propose('story'),propose('story')]);
  assert.deepEqual(a,b);
  assert.equal(reads,2);
  assert.equal(lookups,1);
  assert.equal(JSON.stringify(a).includes('not part of the answer'),false);
  for (const [packet,via,total] of [[a,'london',420],[await propose('story',true),'lisbon',210]]) {
    const {input,options}=checkPacket(packet,'story',total===210);
    const p=plan(input,{...options,cache});
    assert.equal(packet.witness,signature(p));
    assert.equal(p.pairs,total);
    assert.equal(p.legs[0].to.city,via);
    assert.equal(packet.replanned,false);
  }
  assert.equal(reads,4);
  assert.throws(()=>checkPacket(a,'story',true));
  assert.throws(()=>checkPacket({...a,changed:true},'story'));
  assert.throws(()=>checkPacket({...a,busy:{london:[[8,8]]}},'story'));
  assert.throws(()=>checkPacket({...a,forecasts:{nyc:{issued:a.at,hours:{1:0}}}},'story'));
  await assert.rejects(()=>propose('clouds',true));
  await assert.rejects(()=>propose('unknown'));
});

test('re-reading can invalidate an answer. A second change yields no stale result',async()=>{
  const changed=structuredClone(template);
  changed.story.busy=storyBusy;
  const next=revision(changed);
  const inputs=[circle,next,next];
  const packet=await build(async()=>inputs.shift())('story');
  assert.equal(packet.replanned,true);
  assert.equal(packet.digest,next.digest);
  assert.equal(packet.witness,signature(plan(story,{cache,busy:storyBusy})));
  assert.equal(inputs.length,0);
  const again=[circle,next,circle];
  await assert.rejects(()=>build(async()=>again.shift())('story'),/changed twice/);
  assert.equal(again.length,0);
});

const oneHour=3600000;
function observation(t,p) {
  return {time:new Date(t).toISOString(),data:{instant:{details:{cloud_area_fraction:p}}}};
}
function weatherDoc(t, extra=[]) {
  return {properties:{meta:{updated_at:new Date(t).toISOString(),units:{cloud_area_fraction:'%'}},
    timeseries:[observation(t,0),observation(t+oneHour,63),...extra]}};
}
test('hourly data treats zero, a missing hour, a conflict and a stale issue separately',()=>{
  const t=now();
  const doc=weatherDoc(t,[observation(t+2*oneHour,101),observation(t+3*oneHour,null)]);
  assert.deepEqual(Object.values(readForecast(doc,t).hours),[0,63]);
  assert.throws(()=>readForecast(doc,t+13*oneHour));
  assert.throws(()=>readForecast(doc,t-6*60000));
  assert.throws(()=>readForecast(weatherDoc(t,[observation(t,1)]),t));
});

test('forecast sharing honours expiration, conditional GET and failed refresh',async()=>{
  let t=now();
  const modified=new Date(t).toUTCString();
  const sent=[];
  async function request(url,opts) {
    sent.push(opts.headers);
    assert.match(url,/lat=37\.5665&lon=126\.978$/);
    const headers={expires:new Date(t+oneHour).toUTCString(),'last-modified':modified};
    if (sent.length===1) return Response.json(weatherDoc(t),{headers});
    if (sent.length===2) return new Response(null,{status:304,headers});
    return new Response(null,{status:503});
  }
  const forecasts=forecastClient({agent:'fixture',request,now:()=>t,delay:async()=>{}});
  const run=()=>forecasts(['seoul','seoul'],t);
  const [a,b]=await Promise.all([run(),run()]);
  assert.deepEqual(a,b);
  assert.equal(a.seoul.hours[t/oneHour],0);
  await run();
  assert.equal(sent.length,1);
  t+=oneHour;
  assert.deepEqual(await run(),a);
  assert.equal(sent[1]['If-Modified-Since'],modified);
  assert.equal(sent[0]['User-Agent'],'fixture');
  t+=oneHour;
  assert.deepEqual(await run(),{});
  assert.deepEqual(await run(),{});
  assert.deepEqual(await forecasts(['seoul'],t+70*oneHour),{});
  assert.equal(sent.length,3);
});

test('a lower-cloud relay replaces the original even when the final route has no warning',async()=>{
  const weather=async(ids,day)=>Object.fromEntries(ids.map(id=>[id,{issued:now(),hours:
    Object.fromEntries(Array.from({length:25},(_,i)=>[day/oneHour+i,id==='singapore'?100:0]))}]));
  const packet=await build(async()=>circle,weather)('clouds');
  assert.equal(packet.trip.day,'2027-01-02');
  const {input,options}=checkPacket(packet,'clouds',false);
  assert.equal(plan(input,{cache}).legs[0].to.city,'singapore');
  const replay=plan(input,{cache,...options});
  assert.notEqual(replay.legs[0].to.city,'singapore');
  assert.equal(replay.risk,0);
  assert.equal(packet.weatherChangedRoute,true);
  assert.equal(signature(replay),packet.witness);
});

async function serve(options,check) {
  const app=createApp(options);
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  const url='http://127.0.0.1:'+app.address().port;
  try {await check((path,opts)=>fetch(url+path,opts))}
  finally {await new Promise(resolve=>app.close(resolve))}
}
test('web service offers a static fallback with no accounts configured',async()=>{
  await serve(settings({}),async get=>{
    assert.match(await (await get('/')).text(),/<title>Pass the Moon/);
    assert.match((await get('/app.mjs')).headers.get('content-type'),/javascript/);
    assert.equal((await get('/demo/circle.json')).status,404);
    assert.equal((await get('/api/plan/story')).status,503);
    assert.equal((await (await get('/status')).json()).shared,false);
  });
});
test('fixed examples are read-only and throw no provider details to the page',async()=>{
  const doPlan=build();
  const propose=async (sample,changed)=>{
    if(sample==='clouds') throw new Error('fixture error');
    return doPlan(sample,changed);
  };
  const origin='https://studio.example';
  await serve({propose,origins:[origin],apiOnly:true},async get=>{
    assert.equal((await get('/')).status,404);
    const good=await get('/api/plan/changed',{headers:{origin}});
    assert.equal(good.headers.get('access-control-allow-origin'),origin);
    assert.equal((await good.json()).changed,true);
    const local=await get('/api/plan/story');
    assert.equal(local.headers.get('access-control-allow-origin'),null);
    assert.equal((await local.json()).changed,false);
    assert.equal((await get('/api/plan/other')).status,404);
    assert.equal((await get('/api/plan/story',{method:'POST'})).status,405);
    const down=await get('/api/plan/clouds');
    assert.equal(down.status,503);
    assert.ok(!(await down.text()).includes('fixture error'));
  });
});

test('a slow forecast cannot hold the calendar or change an earlier answer',async()=>{
  const t=now();
  let release;
  const slow=new Promise(resolve=>{release=resolve});
  let requests=0;
  const forecasts=forecastClient({
    agent:'fixture', now, waitMs:40, delay:async()=>{},
    request:async()=>{
      requests++;
      if (requests===2) await slow;
      return Response.json(weatherDoc(t));
    }
  });
  const ids=['seoul','london'];
  const first=await forecasts(ids,t);
  assert.deepEqual(Object.keys(first),['seoul']);
  assert.equal(first.seoul.hours[t/oneHour],0);
  assert.equal(requests,2);
  const next=forecasts(ids,t);
  release();
  const full=await next;
  assert.deepEqual(Object.keys(full).sort(),['london','seoul']);
  assert.deepEqual(Object.keys(first),['seoul']);
  assert.equal(requests,2);
});
