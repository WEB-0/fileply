import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3, Mesh, BufferGeometry, BufferAttribute } from '../js/studio/three.js';
import { inspect } from '../js/studio/scene.js';
import { plateLayout } from '../js/studio/bambu.js';
import { exportModel } from '../js/studio/exports.js';
import { readModel } from '../js/studio/read-model.js';

test('Bambu P2S and P3C share XY limits but have different height limits', () => {
  const info = {size:new Vector3(.1,.258,.2), center:new Vector3(), zUp:false, mm:1000};
  const a = plateLayout(info,'P2S'), b = plateLayout(info,'P3C');
  assert.deepEqual(a.dimensions,[100,200,258]);
  assert.deepEqual(a.over,[false,false,true]);
  assert.deepEqual(b.over,[false,false,false]);
  assert.equal(a.factor,1);
  assert.equal(plateLayout(info,'P3C',true).factor,1);
  const reduced = plateLayout(info,'P2S',true);
  assert.equal(reduced.factor,255/258);
  assert.equal(reduced.dimensions[2],255);
  assert.equal(info.mm,1000);
});

test('Bambu plate positioning and optional uniform fit affect only the printer copy', async () => {
  const geo = new BufferGeometry();
  geo.setAttribute('position',new BufferAttribute(new Float32Array([10,10,15, 410,10,15, 410,110,215]),3));
  const info = {...inspect(new Mesh(geo)), mm:1, zUp:true};
  for (const profile of ['P2S','P3C']) {
    const placement = plateLayout(info,profile,true);
    assert.deepEqual(placement.over,[true,false,false]);
    assert.deepEqual(placement.dimensions,[254,63.5,127]);
    const stl = await exportModel(placement.output,'stl');
    const obj = await readModel(new File([stl],'part.stl'));
    const {center,size} = inspect(obj);
    assert.deepEqual(center.toArray(),[128,128,63.5]);
    assert.deepEqual(size.toArray(),placement.dimensions);
    assert.deepEqual(info.center.toArray(),[210,60,115]);
  }
});
