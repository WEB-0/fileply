import test from 'node:test';
import assert from 'node:assert/strict';
import { readModel } from '../js/studio/read-model.js';

const read = (name, data) => readModel(new File([data], name), new AbortController().signal);
const triangle = [0, 0, 0, 2, 0, 0, 0, 1, 0];
const bytes = Buffer.from(new Float32Array(triangle).buffer);
const embedded = 'data:application/octet-stream;base64,' + bytes.toString('base64');

function gltf(uri) {
  return {
    asset: { version:'2.0' }, scene:0, scenes:[{ nodes:[0] }], nodes:[{ mesh:0 }],
    meshes:[{ primitives:[{ attributes:{ POSITION:0 } }] }],
    accessors:[{ bufferView:0, componentType:5126, count:3, type:'VEC3', min:[0,0,0], max:[2,1,0] }],
    bufferViews:[{ buffer:0, byteLength:bytes.length }], buffers:[{ byteLength:bytes.length, uri }],
  };
}

function glb() {
  const json = JSON.stringify(gltf());
  const length = Math.ceil(json.length / 4) * 4;
  const header = Buffer.alloc(20);
  header.write('glTF');
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + length + bytes.length, 8);
  header.writeUInt32LE(length, 12);
  header.write('JSON', 16);
  const bin = Buffer.alloc(8);
  bin.writeUInt32LE(bytes.length);
  bin.write('BIN', 4);
  return Buffer.concat([header, Buffer.from(json.padEnd(length)), bin, bytes]);
}

function checkTriangle(root) {
  const mesh = root.getObjectByProperty('isMesh', true);
  assert.ok(mesh);
  assert.deepEqual([...mesh.geometry.attributes.position.array], triangle);
}

test('GLB and embedded glTF decode the same triangle', async t => {
  // Three.js emits browser progress events when reading a data URL.
  if (!globalThis.ProgressEvent) {
    globalThis.ProgressEvent = class extends Event {};
    t.after(() => { delete globalThis.ProgressEvent; });
  }
  checkTriangle(await read('triangle.glb', glb()));
  checkTriangle(await read('triangle.gltf', JSON.stringify(gltf(embedded))));
});

test('glTF refuses external buffers and images, including optional ones', async () => {
  const texture = { ...gltf(embedded), images:[{ uri:'https://example.invalid/texture.png' }] };
  for (const json of [gltf('triangle.bin'), texture]) {
    await assert.rejects(read('triangle.gltf', JSON.stringify(json)), { message:'external' });
  }
});

test('a truncated GLB and oversized glTF accessor are rejected', async () => {
  await assert.rejects(read('broken.glb', glb().subarray(0, 18)));
  const json = gltf(embedded);
  json.accessors[0].count = 3000001;
  await assert.rejects(read('oversize.gltf', JSON.stringify(json)), { message:'limit' });
});

test('binary STL and OBJ load geometry even with missing normals or materials', async () => {
  const stl = Buffer.alloc(84 + 50);
  stl.writeUInt32LE(1, 80);
  bytes.copy(stl, 84 + 12);
  checkTriangle(await read('triangle.STL', stl));
  checkTriangle(await read('triangle.obj', 'mtllib missing.mtl\nv 0 0 0\nv 2 0 0\nv 0 1 0\nf 1 2 3\n'));
  await assert.rejects(read('truncated.stl', stl.subarray(0, 100)), { message:'invalid' });
});

test('PLY without faces stays a point cloud', async () => {
  const ply = ['ply', 'format ascii 1.0', 'element vertex 2', 'property float x', 'property float y',
    'property float z', 'end_header', '0 0 0', '2 1 3', ''].join('\n');
  const points = await read('cloud.ply', ply);
  assert.ok(points.isPoints);
  assert.deepEqual([...points.geometry.attributes.position.array], [0, 0, 0, 2, 1, 3]);
});
