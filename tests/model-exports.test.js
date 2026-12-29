import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import { BufferGeometry, BufferAttribute, Group, Mesh, MeshStandardMaterial } from '../js/studio/three.js';
import { inspect } from '../js/studio/scene.js';
import { checkPrint, exportModel } from '../js/studio/exports.js';
import { readModel } from '../js/studio/read-model.js';

const shell = [0,2,1, 0,1,3, 1,2,3, 2,0,3];
function example(faces = shell, zUp = true, mm = 1) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([0,0,0, 2,0,0, 0,3,0, 0,0,4]), 3));
  geometry.setIndex(faces);
  const model = new Mesh(geometry, new MeshStandardMaterial({ color:0x1e5789, wireframe:true }));
  model.position.set(10, 20, 30);
  const info = { ...inspect(model), mm, zUp };
  const display = new Group();
  display.add(info.group);
  if (zUp) display.rotation.x = -Math.PI / 2;
  return info;
}

test('printer checks distinguish open, flipped, multiply shared and collapsed faces', () => {
  assert.deepEqual(checkPrint(example()), { open:0, nonManifold:0, flipped:0, degenerate:0 });
  assert.equal(checkPrint(example(shell.slice(3))).open, 3);
  assert.equal(checkPrint(example([0,1,2, ...shell.slice(3)])).flipped, 3);
  assert.equal(checkPrint(example([...shell, 0,2,1])).nonManifold, 3);
  assert.equal(checkPrint(example([...shell, 1,1,2])).degenerate, 1);
  assert.equal(checkPrint({ triangles:150001 }), null);
});

test('STL rotates Y up to Z up, keeps part translation in mm and omits zero-area triangles', async () => {
  const out = await exportModel(example([0,1,2, 0,0,1], false, 1000), 'stl');
  const data = Buffer.from(await out.arrayBuffer());
  assert.equal(data.readUInt32LE(80), 1);
  assert.equal(data.length, 134);
  assert.deepEqual(Array.from({length:12}, (_, i) => data.readFloatLE(84 + i*4) || 0),
    [0,-1,0, 10000,-30000,20000, 12000,-30000,20000, 10000,-30000,23000]);
  await assert.rejects(exportModel(example([0,0,1]), 'stl'), { message:'invalid' });
});

test('3MF stores an indexed millimeter model and the required package relationships', async () => {
  const data = Buffer.from(await (await exportModel(example(), '3mf')).arrayBuffer());
  const parts = {};
  for (let i = 0; data.readUInt32LE(i) === 0x04034b50;) {
    const end = i + 30 + data.readUInt16LE(i + 26), start = end + data.readUInt16LE(i + 28);
    const bytes = data.subarray(start, start + data.readUInt32LE(i + 18));
    parts[data.toString('utf8', i + 30, end)] = inflateRawSync(bytes).toString();
    i = start + bytes.length;
  }
  assert.match(parts['[Content_Types].xml'], /3dmanufacturing-3dmodel/);
  assert.match(parts['_rels/.rels'], /Target="\/3D\/3dmodel.model"/);
  const xml = parts['3D/3dmodel.model'];
  assert.match(xml, /unit="millimeter"/);
  assert.match(xml, /<vertex x="10" y="20" z="34"\/>/);
  assert.equal(xml.match(/<vertex /g).length, 4);
  assert.equal(xml.match(/<triangle /g).length, 4);
});

test('GLB round trip keeps colors and placement in meters while leaving the wireframe viewer untouched', async t => {
  if (!globalThis.FileReader) {
    globalThis.FileReader = class {
      async readAsArrayBuffer(blob) {
        this.result = await blob.arrayBuffer();
        this.onloadend();
      }
    };
    t.after(() => { delete globalThis.FileReader; });
  }
  const info = example();
  const file = new File([await exportModel(info, 'glb')], 'part.glb');
  const model = await readModel(file);
  const result = inspect(model);
  assert.equal(result.triangles, 4);
  assert.deepEqual(result.size.toArray().map(n => +n.toFixed(6)), [0.002, 0.004, 0.003]);
  assert.deepEqual(result.center.toArray().map(n => +n.toFixed(6)), [0.011, 0.032, -0.0215]);
  assert.equal(model.getObjectByProperty('isMesh', true).material.color.getHex(), 0x1e5789);
  assert.equal(info.model.parent, info.group);
  assert.equal(info.model.material.wireframe, true);
});
