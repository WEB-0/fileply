import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AnimationClip, AnimationMixer, Box3, DirectionalLight, Group, Mesh, MeshStandardMaterial,
  Line, LineBasicMaterial, PerspectiveCamera, Vector3, VectorKeyframeTrack,
} from '../js/studio/three.js';
import { BoxGeometry } from '../js/studio/gltf-exporter.js';
import { inspect } from '../js/studio/scene.js';
import { readModel } from '../js/studio/read-model.js';
import { prepareAI } from '../js/studio/ai-model.js';

function reader(t) {
  if (globalThis.FileReader) return;
  globalThis.FileReader = class {
    async readAsArrayBuffer(blob) {
      this.result = await blob.arrayBuffer();
      this.onloadend();
    }
  };
  t.after(() => { delete globalThis.FileReader; });
}
function source() {
  const model = new Group();
  const mesh = new Mesh(new BoxGeometry(20,40,60), new MeshStandardMaterial());
  mesh.position.set(10,50,-25);
  model.add(mesh);
  return {...inspect(model),zUp:true,mm:1};
}
const bounds = model => new Box3().setFromObject(model,true);
const xyz = vec => vec.toArray().map(n => +n.toFixed(6) || 0);
const reopen = blob => readModel(new File([blob],'prepared.glb'));

test('AI upload is one centered mesh in Y-up meters with baked morphs and no scene extras', async t => {
  reader(t);
  const model = new Group();
  const mesh = source().model.children[0];
  mesh.geometry.morphTargetsRelative = true;
  mesh.geometry.morphAttributes.position = [mesh.geometry.attributes.position.clone()];
  mesh.updateMorphTargets();
  mesh.morphTargetInfluences[0] = .5;
  mesh.name = 'Source';
  const line = new Line(new BoxGeometry(500,500,500),new LineBasicMaterial());
  model.add(mesh,line,new DirectionalLight(),new PerspectiveCamera());
  model.animations = [new AnimationClip('Original',1,[
    new VectorKeyframeTrack('Source.scale',[0,1],[1,1,1,2,2,2]),
  ])];
  for (const resource of [mesh.geometry,mesh.material]) resource.addEventListener('dispose',() => assert.fail());
  const prepared = await prepareAI({...inspect(model),zUp:true,mm:1});
  assert.equal(prepared.triangles,12);
  assert.equal(prepared.meters,.001);
  assert.deepEqual(prepared.clips,[]);
  const bytes = Buffer.from(await (await prepared.encode()).arrayBuffer());
  const gltf = JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString());
  assert.equal(gltf.meshes.length,1);
  assert.equal(gltf.meshes[0].primitives[0].targets,undefined);
  for (const key of ['animations','cameras','skins']) assert.equal(gltf[key],undefined);
  assert.equal(gltf.nodes.length,2);
  const imported = await reopen(bytes);
  assert.deepEqual(xyz(bounds(imported).getSize(new Vector3())),[.03,.09,.06]);
  assert.deepEqual(xyz(bounds(imported).getCenter(new Vector3())),[0,0,0]);
  prepared.dispose();
  assert.equal(mesh.morphTargetInfluences[0],.5);
  assert.equal(mesh.parent,model);
  assert.equal(model.animations.length,1);
});

for (const motion of ['spin','float','rock']) {
  test('AI motion '+motion+' exports a single looping clip independently of live playback', async t => {
    reader(t);
    const prepared = await prepareAI(source(),{motion,seconds:6});
    function sample(root,clip) {
      assert.equal(clip.duration,6);
      const mixer = new AnimationMixer(root);
      mixer.clipAction(clip).play();
      mixer.update(1.5);
      const mesh = root.getObjectByName('FileplyModel');
      if (motion === 'float') assert.ok(mesh.position.y>0);
      else {
        const axis = new Vector3(1,0,0).applyQuaternion(mesh.quaternion);
        if (motion === 'spin') assert.deepEqual(xyz(axis),[0,0,-1]);
        else assert.ok(axis.y>.1 && axis.x>.9);
      }
      return {mesh,mixer};
    }
    const live = sample(prepared.root,prepared.clips[0]);
    const before = live.mesh.matrix.clone();
    const model = await reopen(await prepared.encode());
    assert.ok(before.equals(live.mesh.matrix));
    assert.equal(model.animations.length,1);
    assert.deepEqual(xyz(bounds(model).getCenter(new Vector3())),[0,0,0]);
    assert.deepEqual(xyz(bounds(model).getSize(new Vector3())),[.02,.06,.04]);
    const {mesh,mixer} = sample(model,model.animations[0]);
    mixer.update(4.5);
    assert.deepEqual(xyz(mesh.position),[0,0,0]);
    assert.deepEqual(xyz(new Vector3(1,0,0).applyQuaternion(mesh.quaternion)),[1,0,0]);
    prepared.dispose();
    await assert.rejects(prepared.encode(),/invalid/);
  });
}

test('motion switches reuse geometry and preserve the clip of a pending save',async t => {
  reader(t);
  const prepared = await prepareAI(source());
  const root = prepared.root, mesh = root.children[0];
  prepared.setMotion('float',7);
  assert.equal(prepared.clips,root.animations);
  mesh.position.y = 5;
  const first = prepared.encode();
  prepared.setMotion('spin',3);
  assert.equal(prepared.root,root);
  assert.equal(root.children[0],mesh);
  assert.equal(mesh.position.y,0);
  assert.throws(()=>prepared.setMotion('other'), /invalid/);
  const second = prepared.encode();
  prepared.setMotion('none');
  const [a,b,c] = await Promise.all([first,second,prepared.encode()].map(async save => reopen(await save)));
  assert.deepEqual(a.animations.map(clip=>[clip.name,clip.duration]),[['Float',7]]);
  assert.deepEqual(b.animations.map(clip=>[clip.name,clip.duration]),[['Spin',3]]);
  assert.equal(c.animations.length,0);
  prepared.dispose();
});

test('AI rejects invalid motions, empty models and cancelled work',async () => {
  const info = source();
  for (const options of [{motion:'other'}, {seconds:NaN}, {seconds:0}])
    await assert.rejects(prepareAI(info,options),/invalid/);
  await assert.rejects(prepareAI({...info,triangles:0}),/invalid/);
  const controller = new AbortController();
  const model = await prepareAI(info,{signal:controller.signal});
  controller.abort();
  await assert.rejects(model.encode(),{name:'AbortError'});
  await assert.rejects(prepareAI(info,{signal:controller.signal}),{name:'AbortError'});
  model.dispose();
});
