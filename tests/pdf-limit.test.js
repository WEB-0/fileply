import test from 'node:test';
import assert from 'node:assert/strict';
import { byteLimit, fitPdf, sizeReport } from '../js/core/pdf-limit.js';

test('validate MB down to one decimal KB, including floating-point edges', () => {
  assert.equal(byteLimit(1.001),1001000);
  assert.equal(byteLimit(0.001),1000);
  for (const invalid of [0,-1,0.0009,1.0001,NaN,Infinity,10001,'5']) assert.throws(()=>byteLimit(invalid));
});
test('keep in-budget files, stop at the first fit and return smallest on a miss', async () => {
  const file = {name:'a.pdf',size:500000};
  const kept = await fitPdf(file,0.5,()=>assert.fail('unexpected compression'));
  assert.equal(kept.blob,file);
  assert.equal(kept.overLimit,false);
  const levels = [];
  const attempt = (level,i) => {
    levels.push(level);
    return {bytes:new Uint8Array([420000,390000,410000][i])};
  };
  const fit = await fitPdf(file,0.4,attempt);
  assert.equal(fit.overLimit,false);
  assert.deepEqual(levels,['low','mid']);
  const miss = await fitPdf(file,0.3,attempt);
  assert.equal(miss.overLimit,true);
  assert.equal(miss.bytes.length,390000);
  assert.match(miss.note,/90,000 B/);
});
test('report exact post-OCR byte counts on both sides of a target', () => {
  for (const size of [499999,500000,500001]) {
    const report = sizeReport(size,0.5);
    assert.equal(report.overLimit,size>500000);
    assert.ok(report.note.startsWith(size.toLocaleString()+' B / 0.5 MB'));
  }
});

test('do not repeat lossless work when no photos exist',async()=>{
  let attempts = 0;
  const result = await fitPdf({size:3000},0.001,()=>{attempts++;return {bytes:new Uint8Array(1800),noPhotos:true};});
  assert.equal(attempts,1);
  assert.ok(result.overLimit);
});
