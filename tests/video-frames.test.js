import { test } from 'node:test';
import assert from 'node:assert/strict';
import { videoPlan } from '../js/studio/video-frames.js';

function plan(options) {
  return videoPlan({
    start:0,end:1,duration:30,sourceWidth:1920,sourceHeight:1080,size:480,fps:12,
    ...options,
  });
}

test('video samples start at the trim point and exclude the end of the loop', () => {
  const {time,delays,seconds} = plan({start:2.5,end:3.5,duration:3.5});
  assert.deepEqual(delays,[8,9,8,8,9,8,8,9,8,8,9,8]);
  assert.equal(seconds,1);
  assert.equal(time(0),2.5);
  assert.equal(time(6),3);
  assert.equal(time(11),3.5-1/12);
});

test('fractional clips round to centiseconds without accumulating frame timing error', () => {
  const {time,delays,seconds} = plan({start:4.1,end:5.333,fps:24});
  assert.equal(seconds,1.23);
  assert.equal(delays.length,30);
  let ticks = 0;
  for (const [i,delay] of delays.entries()) {
    assert.ok(delay === 4 || delay === 5);
    assert.ok(Math.abs(time(i)-4.1-ticks/100) < .01);
    ticks += delay;
  }
  assert.equal(ticks,123);
});

test('video range rejects invalid timestamps and keeps two frames for a minimal clip', () => {
  for (const options of [
    {start:-1},{start:NaN},{end:Infinity},{duration:NaN},{duration:Infinity},
    {start:2,end:1},{start:1,end:1},{end:30.01},{end:.03},
  ]) assert.equal(plan(options).error,'range');
  const short = plan({end:.04,fps:1});
  assert.deepEqual(short.delays,[2,2]);
  assert.equal(short.time(1),.02);
});

test('video size fixes the longer edge and rounds the shorter edge to at least one pixel', () => {
  for (const [sourceWidth,sourceHeight,width,height] of [
    [1920,1080,480,270], [1080,1920,270,480], [720,720,480,480],
    [1000,333,480,160], [1,4096,1,480],
  ]) {
    const clip = plan({sourceWidth,sourceHeight});
    assert.deepEqual([clip.width,clip.height],[width,height]);
  }
});

test('frame and pixel limits return a usable maximum duration at the selected fps', () => {
  for (const [options,end,maxSeconds,count] of [
    [{fps:20,size:320},20.05,20,400],
    [{fps:20,size:800,sourceWidth:1600,sourceHeight:1200},10.05,10,200], // 96 million pixels
    [{fps:24,size:960,sourceWidth:960,sourceHeight:960},4.38,4.33,104],
  ]) {
    assert.deepEqual(plan({...options,end}),{error:'limit',maxSeconds});
    assert.equal(plan({...options,end:maxSeconds}).delays.length,count);
  }
});
