import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createAgent} from './agent.mjs';
import {connect} from './connector.mjs';
import {forecastClient} from './weather.mjs';

const types = {html:'text/html',css:'text/css',mjs:'text/javascript',svg:'image/svg+xml',woff2:'font/woff2',webp:'image/webp',txt:'text/plain'};
const permitted = new Set(['index.html','style.css','mark.svg','art/lunation.webp','art/rooftops.webp',
  'app.mjs','bridge.mjs','cities.mjs','calendar.mjs','circles.mjs','editor.mjs','plan.mjs',
  'presentation.mjs','sky.mjs','stage.mjs','worker.mjs','runtime.mjs','vendor/astronomy.mjs',
  'vendor/figtree-latin-wght-normal.woff2','vendor/fraunces-latin-standard-normal.woff2',
  'vendor/fraunces-latin-standard-italic.woff2','vendor/figtree-license.txt','vendor/fraunces-license.txt']);
const publicRoot = fileURLToPath(new URL('../public/',import.meta.url));
const samples = new Map([
  ['/api/plan/story',['story',false]],
  ['/api/plan/changed',['story',true]],
  ['/api/plan/clouds',['clouds',false]]
]);

export function createApp({propose=null,origins=[],apiOnly=false}={}) {
  const server = createServer({requestTimeout:10_000,headersTimeout:7500,maxHeaderSize:8192},async (req,res)=>{
    const send=(status,text,mime='text/plain')=>{
      res.writeHead(status,{'Content-Type':mime + (mime.startsWith('text/')?'; charset=utf-8':'')});
      res.end(req.method==='HEAD'?undefined:text);
    };
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'; object-src 'none'");
    if (!['GET','HEAD'].includes(req.method)) return send(405,'Read only');
    const path=req.url.split('?')[0];
    try {
      if (samples.has(path)) {
        res.setHeader('Vary','Origin');
        const origin=req.headers.origin;
        if (origin && origins.includes(origin)) res.setHeader('Access-Control-Allow-Origin',origin);
        if (!propose) return send(503,'Shared schedule unavailable');
        const packet=await propose(...samples.get(path));
        return send(200,JSON.stringify(packet),'application/json');
      }
      if (path==='/status') return send(200,JSON.stringify({service:'pass-the-moon',shared:Boolean(propose)}),'application/json');
      const name=path==='/'?'index.html':path.slice(1);
      if (apiOnly||!path.startsWith('/')||!permitted.has(name)) return send(404,'No such page');
      const bytes=await readFile(join(publicRoot,name));
      if (name.startsWith('art/')||name.startsWith('vendor/')) res.setHeader('Cache-Control','public, max-age=86400');
      else res.setHeader('Cache-Control','no-cache');
      return send(200,bytes,types[name.split('.').pop()]);
    } catch {
      return send(503,'The example is unavailable. Use the device planner.');
    }
  });
  server.keepAliveTimeout=4500;
  return server;
}

export function settings(env) {
  const origins=(env.ALLOW_ORIGINS||'').split(',').filter(Boolean).map(s=>new URL(s).origin);
  let propose=null;
  if (env.BOX_CIRCLE_FILE || env.CIRCLE_PROVIDER==='custom') {
    const read=env.BOX_CIRCLE_FILE?connect({file:env.BOX_CIRCLE_FILE}):connect({provider:'Shared calendar'});
    const weather=forecastClient({agent:env.MET_USER_AGENT||''});
    propose=createAgent({read,weather});
  }
  return {propose,origins,apiOnly:env.API_ONLY==='1'};
}
