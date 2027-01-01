// Publish a GitHub Pages entry point which refers to the real modules.
// Run from the repository root with node tools/pages.mjs.
import {readFile,writeFile} from 'node:fs/promises';
import {agentOrigin} from '../public/runtime.mjs';

if (agentOrigin && !/^https:\/\/[a-z0-9-]+\.sprites\.app$/.test(agentOrigin)) {
  throw new Error('Expected the public origin of the demo service.');
}
const template=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
const target=agentOrigin || "'self'";
const policy="default-src 'self'; base-uri 'none'; object-src 'none'; form-action 'none'; connect-src "+target;
const result=template
  .replaceAll('href="./','href="./public/')
  .replaceAll('src="./','src="./public/')
  .replace('<meta charset="utf-8">','<meta charset="utf-8">\n  <meta http-equiv="Content-Security-Policy" content="'+policy+'">');
await writeFile(new URL('../index.html',import.meta.url),result);
await writeFile(new URL('../.nojekyll',import.meta.url),'');
