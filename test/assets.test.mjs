import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const root=new URL('../',import.meta.url);
const data=f=>readFileSync(new URL(f,root));
const read=f=>data(f).toString();
const idsIn=text=>Array.from(text.matchAll(/\bid="([^"]+)"/g),m=>m[1]);
const page=read('public/index.html');

test('local and hosted pages use one set of files',()=>{
  const index=read('index.html');
  const restored=index.replaceAll('="./public/','="./').replace(/^  <meta http-equiv="Content-Security-Policy"[^\n]*>\n/m,'');
  assert.equal(restored===page,true,'Run node tools/pages.mjs to update the entry point.');
  for(const [folder,doc] of [['public/',page],['',index]]) {
    for (const [,file] of doc.matchAll(/(?:href|src)="\.\/([^"]+)"/g)) assert.ok(data(folder+file).length>0);
  }
  for (const [,file] of read('public/style.css').matchAll(/url\(\.\/([^)]+)\)/g)) {
    assert.equal(data('public/'+file).toString('ascii',0,4),'wOF2');
  }
  for(const name of ['rooftops','lunation']) {
    const bytes=data('public/art/'+name+'.webp');
    assert.equal(bytes.toString('ascii',8,12),'WEBP');
  }
  assert.ok(read('public/vendor/astronomy.mjs').includes('MIT License'));
  assert.ok(['fraunces','figtree'].every(f=>read('public/vendor/'+f+'-license.txt').includes('OPEN FONT LICENSE')));
});
test('page references and control IDs resolve uniquely',()=>{
  const ids=idsIn(page);
  const points=new Set(ids);
  assert.equal(points.size,ids.length);
  for(const [,key] of page.matchAll(/(?:href="#|aria-labelledby="|aria-controls="|for=")([^"]+)"/g)) {
    assert.ok(points.has(key),key);
  }
  for(const file of ['stage','app','editor']) {
    for(const [,id] of read('public/'+file+'.mjs').matchAll(/(?:\$|say|focus)\('(\w+)'/g)) {
      assert.ok(points.has(id),file+' needs '+id);
    }
  }
});

test('the social card and the worked example share one full-size screenshot',()=>{
  const meta=key=>page.match(new RegExp('<meta property="og:'+key+'" content="([^"]+)"'))?.[1];
  const rootURL=new URL(meta('url'));
  const preview=new URL(meta('image'));
  assert.equal(preview.origin,rootURL.origin);
  assert.equal(preview.pathname,rootURL.pathname+'demo/relay.png');
  const frame=data('demo/relay.png');
  assert.equal(frame.toString('hex',0,8),'89504e470d0a1a0a');
  assert.equal(meta('image:type'),'image/png');
  assert.equal(Number(meta('image:width')),frame.readUInt32BE(16));
  assert.equal(Number(meta('image:height')),frame.readUInt32BE(20));
  assert.ok(['Seoul','London','New York'].every(city=>meta('image:alt').includes(city)));
  assert.ok(read('README.md').includes('](demo/relay.png)'));
});
