import { test } from 'node:test';
import assert from 'node:assert/strict';
import { imageSequence } from '../js/studio/image-frames.js';
import { checkGifSize } from '../js/studio/gif-encoder.js';

const portrait = {width:480, height:960};
const landscape = {width:960, height:640};

test('single-image motion preserves the aspect ratio, has a seamless loop and integer GIF delays', () => {
  for (const effect of ['zoom','pan']) {
    const {width,height,total,frames} = imageSequence([portrait],{ratio:'original',size:'640',effect,duration:'3'});
    assert.deepEqual([width,height,total,frames.length],[320,640,300,36]);
    assert.ok(frames.every(f=>f.index===0 && [8,9].includes(f.delay)));
    const key = effect==='zoom' ? 'zoom' : 'pan';
    assert.ok(frames[18][key] > frames[0][key]);
    assert.ok(Math.abs(frames[1][key]-frames.at(-1)[key])<1e-6);
  }
});

test('cuts hold for the entire slide and large fades stay in budget at the requested size', () => {
  const pair = [landscape,portrait];
  const cut = imageSequence(pair,{ratio:'original',size:960,effect:'cut',duration:.5});
  assert.deepEqual([cut.width,cut.height,cut.total],[960,640,100]);
  assert.deepEqual(cut.frames.map(f=>f.delay),[50,50]);
  const images = Array(40).fill(landscape);
  for (const ratio of ['original','square','tall','wide']) {
    for (const duration of [.1,.5,1,3]) {
      const {width,height,frames,total} = imageSequence(images,{ratio,size:960,effect:'fade',duration});
      checkGifSize(width,height,frames.length);
      assert.equal(Math.max(width,height),960);
      assert.equal(total,4000*duration);
      assert.ok(frames.every(f=>Number.isInteger(f.delay) && f.delay>=2));
      assert.equal(frames.filter(f=>!f.mix).length,40);
      assert.ok(frames.at(-1).mix>0 && frames.at(-1).mix<1);
    }
  }
});
