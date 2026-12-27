import test from 'node:test';
import assert from 'node:assert/strict';
import { kbBytes, fmtBytes } from '../js/core/files.js';
import { largeVideo, transferLimit, canTransfer } from '../js/tools/_video-size.js';

test('limits use decimal bytes, independent of rounded labels', () => {
  assert.equal(kbBytes(500), 500000);
  assert.deepEqual([499999,500000,500001].map(n=>n<=kbBytes(500)), [true,true,false]);
  assert.equal(fmtBytes(509545), '510 KB');
  assert.equal(fmtBytes(5000000), '5.00 MB');
});
test('video streaming threshold and peer transfer limits are independent', () => {
  assert.equal(largeVideo({size:64*1024**2}),false);
  assert.equal(largeVideo({size:64*1024**2+1}),true);
  assert.ok(canTransfer('a.zip',transferLimit));
  assert.ok(!canTransfer('a.zip',transferLimit+1));
  assert.ok(canTransfer('A.MOV',512000000));
  for (const n of [512000001,-1,0.5,NaN]) assert.ok(!canTransfer('a.mp4',n));
});
