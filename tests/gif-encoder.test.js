import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGif } from '../js/studio/gif-encoder.js';
import { encodeFrames } from '../js/studio/gif-export.js';

test('GIF stream loops with independent palettes and exact centisecond delays', async () => {
  const gif = createGif(1);
  gif.addFrame(Uint8Array.of(4, 8, 16, 255), 8);
  gif.addFrame(Uint8Array.of(96, 64, 32, 255), 9);
  const file = gif.finish();
  assert.equal(file.type, 'image/gif');
  const bytes = Buffer.from(await file.arrayBuffer());
  assert.equal(bytes.toString('ascii',0,6), 'GIF89a');
  assert.equal(bytes.readUInt16LE(6), 1);
  assert.equal(bytes.readUInt16LE(8), 1);
  assert.equal(bytes.toString('ascii',16,27), 'NETSCAPE2.0');
  assert.deepEqual([...bytes.subarray(27,32)], [3,1,0,0,0]);
  let offset = 32;
  for (const [time, r,g,b] of [[8,4,8,16],[9,96,64,32]]) {
    const frame = [
      0x21,0xf9,4,4,time,0,0,0,
      0x2c,0,0,0,0,1,0,1,0,0x80,
      r,g,b,0,0,0,
      2,2,0x44,0x01,0, // LZW clear (4), palette index 0, end (5).
    ];
    assert.deepEqual([...bytes.subarray(offset,offset+frame.length)], frame);
    offset += frame.length;
  }
  assert.deepEqual([...bytes.subarray(offset)], [0x3b]);
});

test('GIF encoder rejects invalid input before writing a frame', () => {
  for (const size of [0, 2.5, 961, 65536]) {
    assert.throws(() => createGif(size), RangeError);
    assert.throws(() => createGif(10,size), RangeError);
  }
  const gif = createGif(4);
  assert.throws(() => gif.addFrame(new Uint8Array(16), 8), RangeError);
  for (const time of [0, 8.5, 65536]) assert.throws(() => gif.addFrame(new Uint8Array(64), time), RangeError);
  assert.throws(() => gif.finish(), /Empty/);
});

test('GIF logical screen and image descriptors keep rectangular frame sizes and delays', async () => {
  for (const [width,height] of [[960,270],[257,511]]) {
    const gif = createGif(width,height);
    const frame = new Uint8ClampedArray(width*height*4);
    const delays = [4,305,65535];
    for (const delay of delays) gif.addFrame(frame.fill(delay & 255),delay);
    const bytes = Buffer.from(await gif.finish().arrayBuffer());
    assert.equal(bytes.readUInt16LE(6),width);
    assert.equal(bytes.readUInt16LE(8),height);
    let offset = 32;
    for (const delay of delays) {
      assert.equal(bytes.readUInt16LE(offset+4),delay);
      assert.equal(bytes[offset+8],0x2c);
      assert.equal(bytes.readUInt16LE(offset+13),width);
      assert.equal(bytes.readUInt16LE(offset+15),height);
      const colors = 2 << (bytes[offset+17] & 7);
      offset += 18 + colors*3 + 1; // Descriptor, local palette and LZW minimum code size.
      while (bytes[offset]) offset += 1 + bytes[offset];
      offset++;
    }
    assert.deepEqual([...bytes.subarray(offset)],[0x3b]);
  }
});

test('GIF export validates the entire sequence before allocating a canvas or worker', async () => {
  const signal = new AbortController().signal;
  for (const delays of [[],[1,0],[2.5],[65536],Array(401).fill(1)])
    await assert.rejects(encodeFrames({width:1,height:2,delays,signal}),RangeError);
  await assert.rejects(encodeFrames({width:960,height:960,delays:Array(105).fill(1),signal}),RangeError);
  await assert.rejects(encodeFrames({width:1,height:2,delays:[5],signal:AbortSignal.abort()}),
    {name:'AbortError'});
});
