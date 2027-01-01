// Local integration test. Only the Fly gateway and MET requests are simulated.
import {once} from 'node:events';
import {createServer} from 'node:http';
import {randomBytes,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {calendarServer} from '../demo/hours.mjs';
import {createApp} from '../agent/server.mjs';
import {connect,digest} from '../agent/connector.mjs';
import {createAgent} from '../agent/agent.mjs';
import {plan,makeCache} from '../public/plan.mjs';
import {cloudyDay} from '../public/circles.mjs';
import {checkPacket,signature} from '../public/bridge.mjs';

import {test} from 'node:test';
import {endpointFor,agentOrigin} from '../public/runtime.mjs';

test('the public service is reserved for its own front end',()=>{
  assert.equal(endpointFor('https://malsa-dev.github.io'),agentOrigin);
  assert.equal(endpointFor('http://127.0.0.1:8080'),'');
  assert.equal(endpointFor('https://standalone.example'),'');
});

test('reload the circle before sharing a plan and stop if it changes twice',async()=>{
  const original=await readFile(new URL('../demo/circle.json',import.meta.url));
  const updated=JSON.parse(original);
  updated.story.busy.london=[[1209,1210]];
  const alternate=Buffer.from(JSON.stringify(updated));
  const key=randomBytes(32).toString('base64url');
  const expected=createHash('sha256').update(key).digest('hex');
  const servers=[];
  async function listen(server) {
    servers.unshift(server);
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    return 'http://127.0.0.1:'+server.address().port;
  }
  const stats={clock:new Date(cloudyDay.at).toISOString(),cases:[],reads:0,finds:0,forwards:0};
  const circle=async()=>{
    stats.reads++;
    return load();
  };
  let load=()=>original;
  const label='Shared calendar';
  const origin='https://malsa-dev.github.io';
  try {
    const source=await listen(calendarServer({expected,load:circle}));
    const probe=await fetch(source+'/circle');
    assert.equal(probe.status,401); assert.equal(await probe.text(),''); assert.equal(stats.reads,0);
    const gateway=await listen(createServer(async(req,res)=>{
      assert.equal(req.method,'GET'); assert.equal(req.url,'/circle'); assert.equal(req.headers.authorization,undefined);
      stats.forwards++;
      const headers=new Headers();
      headers.set('Authorization','Bearer '+key);
      const out=await fetch(source+'/circle',{headers});
      res.writeHead(out.status,{'Content-Type':out.headers.get('content-type')});
      res.end(new Uint8Array(await out.arrayBuffer()));
    }));
    const read=connect({provider:label,find:async id=>{stats.finds++;assert.equal(id,'moon-hours');return gateway}});
    const propose=createAgent({read,weather:async ids=>ids.includes('manila')?cloudyDay.forecasts:{},now:()=>cloudyDay.at});
    const agent=await listen(createApp({propose,origins:[origin],apiOnly:true}));
    const cache=makeCache(12);
    async function request(name,code=200) {
      const r=await fetch(agent+'/api/plan/'+name,{headers:{origin}});
      const body=await r.text();
      assert.equal(r.status,code);
      assert.equal(r.headers.get('access-control-allow-origin'),origin);
      assert.ok(!body.includes(key)&&!body.includes(expected)&&!body.includes(source));
      if (code!==200) { assert.equal(body,'The example is unavailable. Use the device planner.');return; }
      const packet=JSON.parse(body);
      assert.equal(packet.provider,label);
      const {input,options}=checkPacket(packet,name==='clouds'?name:'story',name==='changed');
      const result=plan(input,{cache,...options});
      assert.equal(signature(result),packet.witness);
      stats.cases.push([name,result.legs[0].to.city,result.pairs,packet.replanned,packet.weatherChangedRoute]);
      return packet;
    }
    const stable=await request('story');
    assert.equal(stable.digest,digest(original));
    assert.deepEqual(stats.cases.at(-1),['story','london',420,false,false]);
    await request('changed');
    assert.deepEqual(stats.cases.at(-1),['changed','lisbon',210,false,false]);
    await request('clouds');
    assert.equal(stats.cases.at(-1)[1],'taipei');assert.equal(stats.cases.at(-1)[4],true);
    let reads=0;
    load=()=>++reads===1?original:alternate;
    const newest=await request('story');
    assert.equal(reads,3);assert.equal(newest.digest,digest(alternate));
    assert.deepEqual(stats.cases.at(-1),['story','lisbon',210,true,false]);
    reads=0;
    load=()=>++reads===2?alternate:original;
    await request('story',503);assert.equal(reads,3);
    load=()=>Buffer.from('unavailable');
    await request('story',503);
    load=()=>original;
    assert.equal((await request('story')).digest,stable.digest);
    assert.equal(stats.reads,15);assert.equal(stats.finds,stats.forwards);assert.equal(stats.finds,stats.reads);
    assert.equal(stats.cases.length,5);
  } finally {
    for (const server of servers) {
      server.closeAllConnections();
      await new Promise(resolve=>server.close(resolve));
    }
  }
});
