import test from 'node:test';
import assert from 'node:assert/strict';
import { profiles, selectedProfile, density } from '../js/core/photo-specs.js';

test('submission requirements are scoped to photos, never signatures', () => {
  assert.equal(new Set(profiles.map(p => p.id)).size, 6);
  for (const p of profiles) {
    assert.equal(selectedProfile({mode:'photo',destination:p.id}),p);
    assert.ok(!selectedProfile({mode:'sign',destination:p.id}));
    assert.match(p.url, /^https:\/\//);
  }
  assert.ok(!selectedProfile({mode:'photo',destination:'manual'}));
});

test('add or update JFIF density without changing compressed image bytes', async () => {
  const bare = new Blob([Uint8Array.of(255,216,255,219,0,3,5,255,217)], {type:'image/jpeg'});
  const tagged = await density(bare,300);
  const changed = await density(tagged,200);
  assert.equal(tagged.size,bare.size+18);
  assert.equal(changed.size,tagged.size);
  assert.deepEqual([...new Uint8Array(await tagged.slice(13,18).arrayBuffer())],[1,1,44,1,44]);
  assert.deepEqual([...new Uint8Array(await changed.slice(13,18).arrayBuffer())],[1,0,200,0,200]);
  assert.deepEqual(await changed.slice(20).arrayBuffer(),await bare.slice(2).arrayBuffer());
  assert.equal(await density(bare,null),bare);
  await assert.rejects(density(new Blob(['not JPEG']),300));
});
