import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { setImmediate as tick } from 'node:timers/promises';
import { encodeFrames } from '../js/studio/gif-export.js';
import { createGif } from '../js/studio/gif-encoder.js';

function mockCanvas(t) {
  globalThis.document = {createElement:() => ({getContext:() => ({
    getImageData() { return {data:Uint8ClampedArray.of(this.value,0,0,255)}; },
  })})};
  t.after(() => {
    delete globalThis.document;
    delete globalThis.Worker;
    delete globalThis.location;
  });
}

function fixture(t) {
  mockCanvas(t);
  const controller = new AbortController();
  const {signal} = controller;
  let worker;
  globalThis.Worker = class {
    constructor() { worker = this; }
    frames = [];
    postMessage({pixels,delay,last}) { this.frames.push([pixels[0],delay,last]); }
    terminate() { this.terminated = true; }
  };
  t.after(() => {
    assert.ok(worker.terminated);
    assert.equal(worker.onmessage,null);
    assert.equal(worker.onerror,null);
    assert.equal(worker.onmessageerror,null);
    assert.equal(getEventListeners(signal,'abort').length,0);
  });
  return draw => {
    const result = encodeFrames({width:1,height:1,delays:[5,9],draw,signal});
    return {result,worker,controller};
  };
}

test('GIF video frames await both the seek and the preceding worker acknowledgement', async t => {
  const visits = [];
  const {result,worker} = fixture(t)(async (ctx,index) => {
    visits.push(index);
    await Promise.resolve();
    ctx.value = 20 + index;
  });
  await tick();
  assert.deepEqual(visits,[0]);
  assert.deepEqual(worker.frames,[[20,5,false]]);
  worker.onmessage({data:null});
  await tick();
  assert.deepEqual(worker.frames,[[20,5,false],[21,9,true]]);
  const output = new Blob();
  worker.onmessage({data:output});
  assert.equal(await result,output);
});

test('GIF cancellation immediately releases the worker during a pending seek', async t => {
  let finishSeek;
  const {result,worker,controller} = fixture(t)(() => new Promise(r => {finishSeek = r;}));
  controller.abort();
  await assert.rejects(result,{name:'AbortError'});
  assert.ok(worker.terminated);
  finishSeek();
  await tick();
  assert.deepEqual(worker.frames,[]);
});

test('GIF export propagates a rejected seek on a later frame', async t => {
  const {result,worker} = fixture(t)((ctx,index) => {
    if (index) return Promise.reject(Error('seek failed'));
    ctx.value = 42;
  });
  await tick();
  worker.onmessage({data:null});
  await assert.rejects(result,/seek failed/);
  assert.deepEqual(worker.frames,[[42,5,false]]);
});

test('GIF worker failure handles a late video seek rejection', async t => {
  let failSeek;
  const {result,worker} = fixture(t)(() => new Promise((_,reject) => {failSeek = reject;}));
  worker.onerror(Error('worker failed'));
  await assert.rejects(result,/worker failed/);
  failSeek(Error('late seek failure'));
  await tick();
  assert.deepEqual(worker.frames,[]);
});

for (const mode of ['fileply:','missing Worker','blocked Worker']) {
  test('GIF encodes in the page with identical pixels and delays for '+mode, async t => {
    mockCanvas(t);
    let attempts = 0;
    globalThis.location = {protocol:mode === 'fileply:' ? mode : 'https:'};
    if (mode !== 'missing Worker') globalThis.Worker = class {
      constructor() { attempts++; throw new DOMException('Unavailable','SecurityError'); }
    };
    const {signal} = new AbortController();
    const progress = [];
    const gif = await encodeFrames({width:1,height:1,delays:[5,9],signal,
      async draw(ctx,i) { await tick(); ctx.value = i ? 255 : 42; },
      progress:(done,count) => progress.push([done,count]),
    });
    const expected = createGif(1);
    expected.addFrame(Uint8Array.of(42,0,0,255),5);
    expected.addFrame(Uint8Array.of(255,0,0,255),9);
    assert.deepEqual(await gif.arrayBuffer(),await expected.finish().arrayBuffer());
    assert.equal(attempts,mode === 'blocked Worker' ? 1 : 0);
    assert.deepEqual(progress,[[1,2],[2,2]]);
    assert.equal(getEventListeners(signal,'abort').length,0);
  });
}

test('in-page encoding yields to a scheduled cancellation between frames', async t => {
  mockCanvas(t);
  const controller = new AbortController();
  let draws = 0;
  const result = encodeFrames({width:1,height:1,delays:[5,9],signal:controller.signal,
    draw(ctx) { ctx.value = ++draws; },
    progress(done) { if (done === 1) setTimeout(() => controller.abort(),0); },
  });
  await assert.rejects(result,{name:'AbortError'});
  assert.equal(draws,1);
  assert.equal(getEventListeners(controller.signal,'abort').length,0);
});
