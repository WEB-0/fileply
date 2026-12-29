import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readModel } from '../js/studio/read-model.js';
import { AnimationMixer } from '../js/studio/three.js';

const sample = await readFile(new URL('./animated.gltf', import.meta.url), 'utf8');
async function load(t, json) {
  if (!globalThis.ProgressEvent) {
    globalThis.ProgressEvent = class extends Event {};
    t.after(() => { delete globalThis.ProgressEvent; });
  }
  return readModel(new File([JSON.stringify(json)], 'piece.gltf'));
}

test('embedded animation playback restores a rest pose different from the first frame', async t => {
  const data = JSON.parse(sample);
  data.nodes[0].translation = [1,2,3];
  const root = await load(t, data);
  const part = root.getObjectByName('Piece');
  assert.deepEqual(root.animations.map(c => c.name), ['Lift', 'Pivot']);
  assert.deepEqual(part.position.toArray(), [1,2,3]);
  const mixer = new AnimationMixer(root);
  mixer.clipAction(root.animations[0]).play();
  mixer.update(1);
  assert.ok(Math.abs(part.position.y - .26) < .00001);
  mixer.stopAllAction();
  assert.deepEqual(part.position.toArray(), [1,2,3]);
  mixer.clipAction(root.animations[1]).play();
  mixer.update(1);
  assert.ok(Math.abs(part.quaternion.y - Math.SQRT1_2) < .00001);
  mixer.stopAllAction();
  assert.deepEqual(part.quaternion.toArray(), [0,0,0,1]);
});

test('unused and invalid animation channels leave the default scene intact', async t => {
  const data = JSON.parse(sample);
  data.nodes.push({mesh:0});
  data.animations[0].channels[0].target.node = 1;
  data.animations[1].samplers[0].output = 2; // VEC3 data cannot describe a rotation.
  const root = await load(t, data);
  assert.equal(root.children.length, 1);
  assert.equal(root.animations.length, 0);
});

test('animation channels cannot inflate a shared sampler beyond the scene budget', async t => {
  const data = JSON.parse(sample);
  data.accessors[1].count = data.accessors[2].count = 1000000;
  const clip = data.animations[0];
  clip.channels = Array(3).fill(clip.channels[0]);
  await assert.rejects(load(t, data), {message:'limit'});
});
