import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AnimationClip, AnimationMixer, Box3, CanvasTexture, Group, Mesh, MeshStandardMaterial,
  SphereGeometry, Vector3, VectorKeyframeTrack,
} from '../js/studio/three.js';
import { BoxGeometry } from '../js/studio/gltf-exporter.js';
import { inspect } from '../js/studio/scene.js';
import { readModel } from '../js/studio/read-model.js';
import { prepareGame, encodeGame, disposeGame } from '../js/studio/game-model.js';
import { unrealStatic } from '../js/studio/unreal.js';

function source(geometry = new BoxGeometry(10,20,30)) {
  const model = new Mesh(geometry, new MeshStandardMaterial({color:0x248b86, wireframe:true}));
  model.position.set(50, 100, 150);
  model.name = 'FileplyAsset';
  return { ...inspect(model), zUp:true, mm:1 };
}

const bounds = root => new Box3().setFromObject(root,true);
const xyz = v => v.toArray().map(n => +n.toFixed(6) || 0);

test('game root stays at the pivot and orients Z-up source geometry in Y-up meters', async () => {
  const info = source();
  for (const [pivot, point, center] of [
    ['origin', undefined, [.1,.3,-.2]], ['bottom', undefined, [0,.03,0]],
    ['center', undefined, [0,0,0]], ['custom',[50,100,160],[0,-.02,0]],
  ]) {
    const p = await prepareGame(info, {pivot, point, scale:2});
    assert.notEqual(p.root.name, info.model.name);
    assert.deepEqual(xyz(p.root.position), [0,0,0]);
    assert.deepEqual(xyz(bounds(p.root).getCenter(new Vector3())),center);
    assert.deepEqual(xyz(bounds(p.root).getSize(new Vector3())),[.02,.06,.04]);
    disposeGame(p);
  }
  assert.equal(info.model.parent,info.group);
  await assert.rejects(prepareGame(info,{pivot:'custom', point:[0,NaN,0]}), /invalid/);
  await assert.rejects(prepareGame(info,{scale:0}), /invalid/);
  await assert.rejects(prepareGame(info,{signal:AbortSignal.abort()}), {name:'AbortError'});
});

test('LOD reduces both indexed surfaces and STL-style triangle soup without changing source data', async () => {
  for (const flat of [true,false]) {
    let g = new SphereGeometry(10, 48, 32);
    if (flat) {
      g = g.toNonIndexed();
      g.deleteAttribute('uv');
      g.computeVertexNormals();
    }
    const info = source(g);
    const p = await prepareGame(info,{ratio:.25});
    assert.ok(p.triangles > 0 && p.triangles < info.triangles * .4);
    const mesh = p.root.getObjectByProperty('isMesh',true);
    const {attributes, index} = mesh.geometry;
    assert.ok(attributes.position.count < g.attributes.position.count);
    assert.equal(attributes.normal.count,attributes.position.count);
    if (!flat) {
      assert.equal(attributes.uv.count,attributes.position.count);
      assert.ok(index.array.every(i => i < attributes.position.count));
    }
    assert.equal(mesh.material.wireframe,false);
    disposeGame(p);
    assert.equal(info.model.material.wireframe,true);
    assert.equal((g.index?.count ?? g.attributes.position.count) / 3, info.triangles);
  }
});

test('LOD retains material boundaries and skips morph targets', async () => {
  const g = new BoxGeometry(10,20,30,12,12,12);
  const info = source(g);
  info.model.material = g.groups.map(() => new MeshStandardMaterial());
  const p = await prepareGame(info,{ratio:.5});
  const mesh = p.root.getObjectByProperty('isMesh',true);
  assert.ok(p.triangles < info.triangles);
  assert.deepEqual(mesh.geometry.groups.map(g => g.materialIndex),[0,1,2,3,4,5]);
  assert.equal(mesh.geometry.groups.reduce((n, group) => n + group.count, 0),p.triangles*3);
  disposeGame(p);
  g.morphAttributes.position = [g.attributes.position.clone()];
  info.model.updateMorphTargets();
  const morph = await prepareGame(info,{ratio:.1});
  assert.equal(morph.triangles,info.triangles);
  disposeGame(morph);
});

test('texture resizing preserves aspect ratio and disposal leaves the live model intact', async t => {
  globalThis.document = { createElement:() => ({ getContext:() => ({ drawImage() {} }) }) };
  t.after(() => { delete globalThis.document; });
  const info = source();
  const map = info.model.material.map = new CanvasTexture({width:2400,height:1200,close:() => assert.fail()});
  const version = map.source.version;
  for (const resource of [info.model.geometry,info.model.material,map]) resource.addEventListener('dispose',() => assert.fail());
  const p = await prepareGame(info,{texture:512});
  const copy = p.root.getObjectByProperty('isMesh',true).material.map;
  assert.notEqual(copy.source,map.source);
  assert.deepEqual([copy.image.width,copy.image.height],[512,256]);
  disposeGame(p);
  assert.deepEqual([map.image.width,map.image.height],[2400,1200]);
  assert.equal(map.source.version,version);
});

function browserReader(t) {
  if (!globalThis.FileReader) {
    globalThis.FileReader = class {
      async readAsArrayBuffer(blob) {
        this.result = await blob.arrayBuffer();
        this.onloadend();
      }
    };
    t.after(() => { delete globalThis.FileReader; });
  }
}

test('GLB animation retains node targets by name and UUID after cloning, scaling and pivot changes', async t => {
  browserReader(t);
  const sourceModel = new Group();
  const child = source().model;
  sourceModel.add(child);
  const track = (name, values) => new VectorKeyframeTrack(name, [0,1], values);
  sourceModel.animations = [new AnimationClip('Jump',1,[
    track(child.uuid+'.position',[50,100,150,50,100,170]),
    track(child.name+'.scale',[1,1,1,2,2,2]),
    track('Missing.position',[0,0,0,1,1,1]),
  ])];
  const info = {...inspect(sourceModel), zUp:true, mm:1};
  const prepared = await prepareGame(info,{animation:true,pivot:'center',scale:2});
  assert.equal(prepared.skippedTracks,1);
  assert.equal(unrealStatic(prepared),null);
  const open = async options => readModel(new File([await encodeGame(prepared,options)],'game.glb'));
  const model = await open();
  assert.equal(model.animations.length,1);
  assert.equal(model.animations[0].name,'Jump');
  const mixer = new AnimationMixer(model);
  mixer.clipAction(model.animations[0]).play();
  mixer.update(.5);
  assert.deepEqual(xyz(bounds(model).getCenter(new Vector3())),[0,.02,0]);
  assert.deepEqual(xyz(bounds(model).getSize(new Vector3())),[.03,.09,.06]);
  assert.equal((await open({animation:false})).animations.length,0);
  assert.equal(sourceModel.animations[0].tracks[0].name,child.uuid+'.position');
  disposeGame(prepared);
});

test('Unreal static GLB names the render mesh, merges materials and preserves mirrored winding', async t => {
  browserReader(t);
  const model = new Group(), a = source().model, b = a.clone(), c = a.clone();
  b.material = new MeshStandardMaterial({color:0xff8d56});
  b.position.set(300,20,50);
  b.scale.set(-2,.5,1.5);
  b.rotation.y = .45;
  c.position.x = -100;
  model.add(a,b,c);
  const info = {...inspect(model), zUp:true, mm:1};
  const prepared = await prepareGame(info,{pivot:'bottom',scale:2});
  const merged = unrealStatic(prepared);
  const mesh = merged.root.children[0];
  assert.equal(mesh.name,'SM_Fileply');
  assert.equal(mesh.material.length,2);
  assert.equal(mesh.geometry.groups.length,2);
  assert.deepEqual(xyz(bounds(prepared.root).min),xyz(bounds(merged.root).min));
  assert.deepEqual(xyz(bounds(prepared.root).max),xyz(bounds(merged.root).max));
  const {attributes, index} = mesh.geometry;
  assert.equal(index.count,info.triangles*3);
  assert.equal(attributes.uv.count,attributes.position.count);
  const vertex = i => new Vector3().fromBufferAttribute(attributes.position,index.getX(i));
  for (let i = 0; i < index.count; i += 3) {
    const start = vertex(i);
    const normal = vertex(i+1).sub(start).cross(vertex(i+2).sub(start)).normalize();
    assert.ok(normal.dot(new Vector3().fromBufferAttribute(attributes.normal,index.getX(i))) > .999);
  }
  // A visible wireframe preview should still serialize filled triangles.
  for (const mat of mesh.material) mat.wireframe = true;
  const blob = await encodeGame(merged);
  const data = Buffer.from(await blob.arrayBuffer());
  const json = JSON.parse(data.subarray(20,20 + data.readUInt32LE(12)).toString());
  assert.equal(json.meshes.length,1);
  assert.equal(json.meshes[0].name,'SM_Fileply');
  assert.ok(json.meshes[0].primitives.every(p => p.mode === 4));
  const reopened = inspect(await readModel(new File([blob],'SM_Fileply.glb')));
  assert.equal(reopened.triangles,info.triangles);
  let disposals = 0;
  mesh.material[0].addEventListener('dispose',() => disposals++);
  merged.dispose();
  assert.equal(disposals,0);
  disposeGame(prepared);
  assert.equal(disposals,1);
});
