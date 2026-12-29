import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planCleanup, cleanerReport } from '../js/core/cleaner-plan.js';
import { selectionActions } from '../js/core/file-actions.js';
import { zipFolderEntries } from '../js/core/disk-zip.js';

const now = 1780000000000;
const entry = (path,contents=path,days=31)=>({
  path, file:new File([contents],path.split('/').at(-1),{lastModified:now-days*86400000}),
});
test('search in Work files can pass a complete mixed selection for read-only review',()=>{
  const files=[entry('a.tmp').file,entry('b.pdf').file];
  assert.ok(selectionActions(files).has('cleaner'));
  assert.ok(!selectionActions([]).has('cleaner'));
  assert.ok(!selectionActions(Array(20001).fill(files[1]),[]).has('cleaner'));
});

test('folder rules require age and a precise match, never treat documents in Cache as cache data',async()=>{
  const files = ['cache/photo.jpg','Cache_Data/data_0','작업.TMP','log.1.log.gz','setup-2.5.exe',
    'my-tool.exe','voice.part','Thumbs.db','trace.mdmp','.DS_Store','GPUCache/f_135','archive.bak','notes.lock'].map(p=>entry(p));
  files.push(entry('new.temp','new',6),entry('boundary.tmp','boundary',7),entry('huge.pdf',new Uint8Array(1e6)));
  const {rows,recent,protectedCount,excluded}=await planCleanup(files,{now,days:0,largeMB:1});
  assert.equal(recent,1);
  assert.equal(protectedCount,2);
  assert.ok(excluded.has(files[11]));
  assert.deepEqual(Object.fromEntries(rows.map(r=>[r.path,r.kind])),{
    'Cache_Data/data_0':'cache','작업.TMP':'temp','log.1.log.gz':'log','setup-2.5.exe':'installer',
    'voice.part':'partial','Thumbs.db':'cache','trace.mdmp':'log','.DS_Store':'cache','GPUCache/f_135':'cache',
    'boundary.tmp':'temp','huge.pdf':'large',
  });
});

test('compare all bytes, preserve one keeper even above the large threshold',async()=>{
  const large=new Uint8Array(1048577);
  const files=[entry('자료 (1).pdf',large,95),entry('자료.pdf',large),entry('other/자료.pdf',large,30)];
  large[large.length-1]=1;
  files.push(entry('different.pdf',large));
  const {rows}=await planCleanup(files,{now,largeMB:1});
  assert.deepEqual(rows.filter(r=>r.kind==='large').map(r=>r.path),['different.pdf']);
  assert.deepEqual(rows.filter(r=>r.kind==='duplicate').map(r=>r.keep),['자료.pdf','자료.pdf']);
  const off=await planCleanup(files,{now,enabled:['temp','large']});
  assert.equal(off.rows.length,0);
  const recent=await planCleanup([entry('work.txt','hi'),entry('work (2).txt','hi',2)],{now});
  assert.equal(recent.rows[0].keep,'work (2).txt');
});

test('only selected categories appear and disabling duplicate detection prevents content reads',async()=>{
  const noRead=name=>({path:name,file:{name,size:32,lastModified:1,slice:()=>assert.fail('should not read')}});
  const files=[noRead('a'),noRead('b'),entry('stuff.tmp'),entry('a.cache'),entry('partial.download')];
  const result=await planCleanup(files,{now,enabled:['temp']});
  assert.equal(result.unchecked,0);
  assert.deepEqual(result.rows.map(r=>r.path),['stuff.tmp']);
});

test('unreadable and oversized duplicates are not marked, and cancellation propagates',async()=>{
  const mock=(name,size)=>({path:name,file:{name,size,lastModified:1,slice:()=>new Blob([])}});
  const files=[mock('big-a',134217729),mock('big-b',134217729),mock('a',3),mock('b',3)];
  const {rows,unchecked}=await planCleanup(files,{now,largeMB:500});
  assert.equal(unchecked,3);
  assert.equal(rows.length,0);
  const cancel=new AbortController();
  await assert.rejects(planCleanup(files,{now,signal:cancel.signal,onProgress:()=>cancel.abort()}),{name:'AbortError'});
});

test('report quotes names, contains one record per line and escapes formulas',()=>{
  const csv=cleanerReport(['Path'],[['=1+1'],['  -1'],['@name'],['x"y\nz']]);
  assert.equal(csv,'\ufeff"Path"\r\n"\'=1+1"\r\n"\'  -1"\r\n"\'@name"\r\n"x""y z"\r\n');
});

test('ZIP preserves paths without collisions, traversal, name changes or short reads',async()=>{
  const zip=await zipFolderEntries([entry('한글/photo.jpg','left'),entry('other/photo.jpg','right')]);
  const bytes=Buffer.from(await zip.arrayBuffer());
  assert.ok(bytes.includes(Buffer.from('한글/photo.jpgleft')));
  assert.ok(bytes.includes(Buffer.from('other/photo.jpgright')));
  for (const paths of [['../a'],['./a'],['/a'],['c:/file'],['foo//a'],['a\\b/c'],['nul/tmp'],['a','A/b'],
    ['a/b','A/b'],['Å/x','A\u030a/x']]) {
    assert.throws(()=>zipFolderEntries(paths.map(p=>entry(p))));
  }
  assert.throws(()=>zipFolderEntries([{...entry('different'),path:'file'}]));
  await assert.rejects(zipFolderEntries([{path:'file',file:{name:'file',size:10,slice:()=>new Blob([])}}]));
});
