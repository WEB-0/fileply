import test from 'node:test';
import assert from 'node:assert/strict';
import { readDotBim } from '../js/studio/dotbim.js';
import { inspect } from '../js/studio/scene.js';

const panel = {
  mesh_id:17, coordinates:[0,0,0, 2,0,0, 2,0,1, 0,0,1], indices:[0,1,2, 0,2,3],
};
const wall = { mesh_id:17, type:'Wall', color:{ r:22, g:110, b:245, a:255 } };
const file = (...elements) => ({ schema_version:'1.1.0', meshes:[panel], elements });

test('dotbim places shared geometry in meters with independent transforms and colors', () => {
  const model = readDotBim(file(wall, {
    ...wall, vector:{ x:4, y:1, z:3 }, rotation:{ qx:0, qy:0, qz:1, qw:1 },
    color:{ r:255, g:0, b:0, a:128 }, info:{ Name:'East wing' },
  }));
  const [first, second] = model.children;
  assert.equal(first.geometry, second.geometry);
  assert.equal(first.material.color.getHex(), 0x166ef5);
  assert.equal(second.material.color.getHex(), 0xff0000);
  assert.equal(second.material.opacity, 128 / 255);
  assert.ok(second.material.transparent);
  assert.equal(second.name, 'East wing');
  const result = inspect(model);
  assert.equal(result.triangles, 4);
  assert.deepEqual(result.size.toArray().map(n => +n.toFixed(6)), [4,3,4]);
});

test('face colors override element color without leaking into other placements', () => {
  const [painted, plain] = readDotBim(file({
    ...wall, face_colors:[255,0,0,255, 0,255,0,64],
  }, wall)).children;
  assert.equal(painted.geometry.index, null);
  assert.ok(painted.material.vertexColors && painted.material.transparent);
  const colors = painted.geometry.attributes.color;
  assert.equal(colors.itemSize, 4);
  assert.equal(colors.count, 6);
  for (let i = 0; i < colors.count; i++) {
    assert.equal(colors.getX(i), i < 3 ? 1 : 0);
    assert.equal(colors.getY(i), i < 3 ? 0 : 1);
    assert.equal(colors.getW(i), i < 3 ? 1 : Math.fround(64 / 255));
  }
  assert.equal(plain.geometry.attributes.color, undefined);
  assert.equal(plain.geometry.attributes.position.count, 4);
});

test('dotbim rejects invalid references, geometry, transforms and colors', () => {
  for (const json of [
    null, file(), file({ mesh_id:42 }), { ...file(wall), meshes:[panel, panel] },
    { ...file(wall), meshes:[{ ...panel, indices:[0,1,4] }] },
    file({ ...wall, vector:{ x:0, y:0, z:Infinity } }),
    file({ ...wall, rotation:{ qx:0, qy:0, qz:0, qw:0 } }),
    file({ ...wall, face_colors:[0,1,2,255] }), file({ ...wall, color:{ r:256, g:1, b:1 } }),
  ]) assert.throws(() => readDotBim(json), { message:'invalid' });
});

test('dotbim counts each placement against the triangle budget', () => {
  const mesh = { ...panel, indices:Array(501).fill(panel.indices).flat() };
  const json = { meshes:[mesh], elements:Array(1000).fill(wall) };
  assert.throws(() => readDotBim(json), { message:'limit' });
  assert.throws(() => readDotBim({ meshes:[panel], elements:Array(10001).fill(wall) }), { message:'limit' });
});
