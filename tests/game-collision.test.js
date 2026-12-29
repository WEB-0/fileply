import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Mesh, PlaneGeometry, SphereGeometry, Vector3 } from '../js/studio/three.js';
import { BoxGeometry } from '../js/studio/gltf-exporter.js';
import { colliderGeometry } from '../js/studio/game-collision.js';
import { inspect } from '../js/studio/scene.js';
import { readModel } from '../js/studio/read-model.js';
import { prepareGame, disposeGame } from '../js/studio/game-model.js';

const kinds = ['box','sphere','capsule','hull'];

// Test every supporting face, not just the min/max dimensions. A low-poly
// sphere can have a large enough radius but still cut through a model.
function encloses(geometry, points, tolerance = 1e-6) {
  const position = geometry.attributes.position;
  const count = geometry.index?.count ?? position.count;
  assert.ok(count >= 12 && count < 255*3);
  const vertex = i => new Vector3().fromBufferAttribute(position, geometry.index?.getX(i) ?? i);
  for (let i = 0; i < count; i += 3) {
    const a = vertex(i), b = vertex(i+1), c = vertex(i+2);
    const normal = b.sub(a).cross(c.sub(a)).normalize();
    assert.ok(normal.lengthSq() > .99, 'degenerate collider triangle');
    const d = normal.dot(a);
    assert.ok(points.every(p => normal.dot(p) <= d + tolerance), 'a collider face cuts the source');
  }
}

test('colliders enclose all original vertices after Y-up orientation, scale, pivot changes and LOD', async () => {
  const mesh = new Mesh(new SphereGeometry(9, 36, 24));
  mesh.position.set(14,23,48);
  mesh.scale.set(1,.8,3);
  const info = { ...inspect(mesh), zUp:true, mm:1 };
  const prepared = await prepareGame(info, { scale:2, pivot:'bottom', ratio:.25 });
  assert.ok(prepared.triangles < info.triangles);
  const points = Array.from({length:mesh.geometry.attributes.position.count}, (_,i) => {
    const p = mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrix).sub(prepared.pivot);
    return new Vector3(p.x,p.z,-p.y).multiplyScalar(.002);
  });
  prepared.root.position.set(42,-10,8);
  prepared.root.rotation.y = 1;
  for (const kind of kinds) {
    const g = colliderGeometry(info,prepared,kind);
    encloses(g,points,1e-8);
    if (kind === 'capsule') assert.equal(g.type,'CapsuleGeometry');
    if (kind === 'hull') assert.ok(g.attributes.position.count / 3 <= 92);
  }
  disposeGame(prepared);
});

test('collision pivots use source coordinates for a translated, planar model', () => {
  const mesh = new Mesh(new PlaneGeometry(4,6));
  mesh.position.set(12,16,55);
  const info = { ...inspect(mesh), zUp:false };
  const prepared = { meters:.25, pivot:new Vector3(10,13,55) };
  const points = [[0,0,0],[1,0,0],[1,1.5,0],[0,1.5,0]].map(p => new Vector3(...p));
  for (const kind of kinds) {
    const g = colliderGeometry(info,prepared,kind);
    encloses(g,points);
    assert.ok(g.boundingBox.max.z > 0 && g.boundingBox.min.z < 0);
  }
  assert.throws(() => colliderGeometry(info,prepared,'unknown'), /invalid/);
});

test('a thin rotated box has a tighter enclosing hull than its local axis-aligned box', () => {
  const mesh = new Mesh(new BoxGeometry(8,1,1));
  mesh.rotation.z = Math.PI / 4;
  const info = inspect(mesh);
  const prepared = { meters:1, pivot:new Vector3() };
  const hull = colliderGeometry(info,prepared,'hull');
  const points = Array.from({length:24}, (_,i) => mesh.getVertexPosition(i,new Vector3()).applyMatrix4(mesh.matrix));
  encloses(hull,points);
  const pos = hull.attributes.position;
  for (let i = 0; i < pos.count; i++) assert.ok(Math.abs(pos.getX(i) - pos.getY(i)) < .71);
});

test('narrow hull facets still enclose an oblique plane after Float32 rounding', () => {
  const mesh = new Mesh(new PlaneGeometry(11.27,.217));
  mesh.rotation.set(1.615,1.326,1.255);
  mesh.position.set(6,-3.21,.71);
  const info = inspect(mesh);
  const points = Array.from({length:4}, (_,i) => mesh.getVertexPosition(i,new Vector3()).applyMatrix4(mesh.matrix));
  const hull = colliderGeometry(info,{ meters:1, pivot:new Vector3() },'hull');
  encloses(hull,points,1e-9);
});

test('skinned collision uses the source rest pose independently of live viewer transforms', async t => {
  if (!globalThis.ProgressEvent) {
    globalThis.ProgressEvent = class extends Event {};
    t.after(() => { delete globalThis.ProgressEvent; });
  }
  const bytes = Buffer.concat([
    Buffer.from(new Float32Array([0,0,0, 2,0,0, 0,1,0]).buffer),
    Buffer.alloc(12),
    Buffer.from(new Float32Array([1,0,0,0, 1,0,0,0, 1,0,0,0]).buffer),
  ]);
  const json = {
    asset:{version:'2.0'}, scene:0, scenes:[{nodes:[0,1]}],
    nodes:[{mesh:0,skin:0},{translation:[5,3,1]}], skins:[{joints:[1]}],
    meshes:[{primitives:[{attributes:{POSITION:0, JOINTS_0:1, WEIGHTS_0:2}}]}],
    accessors:[
      {bufferView:0,componentType:5126,count:3,type:'VEC3',min:[0,0,0],max:[2,1,0]},
      {bufferView:1,componentType:5121,count:3,type:'VEC4'},
      {bufferView:2,componentType:5126,count:3,type:'VEC4'},
    ],
    bufferViews:[[0,36],[36,12],[48,48]].map(([byteOffset,byteLength]) => ({buffer:0,byteOffset,byteLength})),
    buffers:[{byteLength:bytes.length,uri:'data:application/octet-stream;base64,' + bytes.toString('base64')}],
  };
  const model = await readModel(new File([JSON.stringify(json)],'rig.gltf'));
  const info = inspect(model);
  const display = new Group().add(info.group);
  display.position.set(13,21,7);
  display.rotation.x = -Math.PI / 2;
  display.updateMatrixWorld(true);
  const prepared = { meters:1, pivot:new Vector3(5,3,1) };
  const points = [new Vector3(),new Vector3(2,0,0),new Vector3(0,1,0)];
  for (const kind of kinds) encloses(colliderGeometry(info,prepared,kind),points);
  assert.equal(model.parent,info.group);
});
