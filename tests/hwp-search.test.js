import test from 'node:test';
import assert from 'node:assert/strict';
import { pageRuns } from '../js/tools/_hwp-search.js';

const box = { x:10, y:20, w:20, h:10 };
const run = { ...box, text:'원문', textColor:'#000000', fontSize:10, charX:[0,10,20] };
const tree = { type:'TextRun', text:run.text, bbox:box };
function check(runs, children=[tree], ink=0) {
  const canvas = { width:100, height:100, getContext() {
    return { canvas, getImageData(x,y,width,height) {
      return { width, height, data:new Uint8Array(width*height*4).fill(ink) };
    } };
  } };
  const doc = {
    getPageTextLayout:()=>JSON.stringify({runs}),
    getPageRenderTree:()=>JSON.stringify({type:'Page', children}),
  };
  return pageRuns({doc,sizes:[{w:100,h:100}]},0,canvas);
}

test('search layer requires visible text and matching glyph positions', () => {
  assert.equal(check([run])[0].text, run.text);
  assert.deepEqual(check([run],[tree],255),[]);
  assert.deepEqual(check([run],[{...tree,bbox:{...box,y:25}}]),[]);
  assert.deepEqual(check([run],[{...tree,text:'다름'}]),[]);
  assert.deepEqual(check([run],[tree,tree]),[]);
  assert.deepEqual(check([run],[tree,{type:'Image'}]),[]);
});

test('substituted text excludes the entire page even when the source matches', () => {
  assert.deepEqual(check([run,{...run,displayText:'**'}],[tree,tree]),[]);
  assert.deepEqual(check([{...run,displayCharX:[0,11,20]}]),[]);
  assert.deepEqual(check([{...run,displayText:''}]),[]);
});
