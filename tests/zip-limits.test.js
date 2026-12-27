import test from 'node:test';
import assert from 'node:assert/strict';
import {splitArchives} from '../js/core/zip-controls.js';
import {fitOutput} from '../js/tools/_batch-limit.js';
const item=(name,size)=>({name,blob:{size}});
test('measure ZIP headers, preserve order, and identify single entries that cannot fit',async()=>{
  const pack=async items=>({size:20+items.reduce((sum,f)=>sum+f.blob.size,0)});
  const parts=await splitArchives([item('a.pdf',45),item('a.pdf',40),item('z.jpg',90),item('b.png',80)],100,pack);
  assert.deepEqual(parts.flatMap(p=>p.names||[p.oversize]),['a.pdf','a (2).pdf','z.jpg','b.png']);
  assert.ok(parts.filter(p=>p.blob).every(p=>p.blob.size<=100));
  assert.equal(parts[2].size,110);
  assert.equal(parts[3].blob.size,100);
  assert.deepEqual(await splitArchives([item('a',10)],100,pack,()=>false),[]);
});
test('non-photo outputs stay intact, even one byte over',async()=>{
  const file=item('note.txt',500001);
  const result=await fitOutput(file,0.5);
  assert.equal(result.blob,file.blob);
  assert.equal(result.overLimit,true);
  assert.equal((await fitOutput(item('a.pdf',500000),0.5)).overLimit,false);
});
