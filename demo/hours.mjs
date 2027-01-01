// A group's read-only calendar service, kept separate from the agent.
// It can serve only the supplied fictional circle. Deploy with HTTPS at the edge.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createHash, timingSafeEqual} from 'node:crypto';
import {pathToFileURL} from 'node:url';

function fingerprint(s) {
  return createHash('sha256').update(s,'utf8').digest();
}

export function calendarServer({expected,load}) {
  if (!/^[a-f0-9]{64}$/.test(expected) || typeof load!=='function') throw Error('Missing calendar configuration');
  const check=Buffer.from(expected,'hex');
  const service=createServer({requestTimeout:8000,headersTimeout:6000,maxHeaderSize:4096},async(req,res)=>{
    function reply(status,body='') {
      res.writeHead(status,{
        'Content-Type':status===200?'application/json; charset=utf-8':'text/plain; charset=utf-8',
        'Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff',
        'Referrer-Policy':'no-referrer'
      });
      res.end(body);
    }
    if (req.url!=='/circle') return reply(404);
    if (req.method!=='GET') return reply(405);
    const auth=req.headers.authorization||'';
    if (!/^Bearer [a-zA-Z0-9_-]{43}$/.test(auth) ||
        !timingSafeEqual(fingerprint(auth.slice(7)),check)) return reply(401);
    try {
      const body=await load();
      if (!Buffer.isBuffer(body) || body.length>16384) return reply(503);
      const data=JSON.parse(body.toString('utf8'));
      if (data.version!==1 || !data.story || !data.clouds) return reply(503);
      return reply(200,body);
    } catch { return reply(503); }
  });
  service.keepAliveTimeout=2000;
  return service;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const file=new URL('./circle.json',import.meta.url);
  const server=calendarServer({expected:process.env.HOURS_SHA256,load:()=>readFile(file)});
  server.listen(Number(process.env.PORT||8080),process.env.HOST||'127.0.0.1');
}
