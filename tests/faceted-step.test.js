import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { BufferGeometry, BufferAttribute, Mesh, Vector3 } from '../js/studio/three.js';
import { inspect } from '../js/studio/scene.js';
import { facetedStep, canFacet } from '../js/studio/faceted-step.js';

const points = [0,0,0, 2,0,0, 0,3,0, 0,0,4];
const faces = [0,2,1, 0,1,3, 1,2,3, 2,0,3];
function model(indices = faces, vertices = points) {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(vertices), 3));
  g.setIndex(indices);
  return { ...inspect(new Mesh(g)), mm:1000, zUp:false };
}

test('STEP uses one shared point per vertex, explicit planes and millimeter Z-up coordinates', async () => {
  const info = model();
  assert.ok(canFacet(info));
  const text = await facetedStep(info).text();
  assert.match(text, /FACETED_BREP_SHAPE_REPRESENTATION/);
  assert.match(text, /SI_UNIT\(\.MILLI\.,\.METRE\.\)/);
  assert.equal(text.match(/=CARTESIAN_POINT/g).length, 5); // Four vertices plus the origin.
  for (const entity of ['FACE_SURFACE', 'PLANE', 'POLY_LOOP']) {
    assert.equal(text.split('=' + entity + '(').length, 5);
  }
  assert.match(text, /-4\.0000000000000000E\+3/);
  assert.match(text, /END-ISO-10303-21;\n$/);
});

test('STEP rejects open, degenerate, inconsistent, disconnected and oversized shells', () => {
  const two = [...faces, ...faces.map(i => i + 4)];
  for (const info of [
    model(faces.slice(3)), model([...faces, 0,0,1]), model([0,1,2, ...faces.slice(3)]),
    model(faces, points.map((n, i) => i === 11 ? 0 : n)),
    model(two, [...points, ...points.map(n => n + 5)]),
    model(two, [...points, ...points.map(n => -n)]),
    { triangles:10001, mm:1 },
  ]) {
    assert.equal(canFacet(info), false);
    assert.throws(() => facetedStep(info), { message:'invalid' });
  }
});

// FILEPLY_CAD=1 node --test tests/faceted-step.test.js with occt-import-js@0.0.23
if (process.env.FILEPLY_CAD === '1') test('OCCT reopens inward and outward input as outward STEP solids', async () => {
  const api = await createRequire(import.meta.url)('occt-import-js')();
  for (const indices of [faces, faces.slice().reverse()]) {
    const file = facetedStep(model(indices));
    const result = api.ReadStepFile(new Uint8Array(await file.arrayBuffer()), null);
    assert.ok(result.success);
    assert.equal(result.meshes.length, 1);
    const { index, attributes } = result.meshes[0];
    assert.equal(index.array.length, 12);
    const vertices = attributes.position.array;
    const bounds = [0,1,2].map(axis => {
      const values = vertices.filter((_, i) => i % 3 === axis);
      return [Math.round(Math.min(...values)) || 0, Math.round(Math.max(...values)) || 0];
    });
    assert.deepEqual(bounds, [[0,2000],[-4000,0],[0,3000]]);
    const point = i => new Vector3().fromArray(vertices, index.array[i] * 3);
    let volume = 0;
    for (let i = 0; i < index.array.length; i += 3) {
      volume += point(i).dot(point(i+1).cross(point(i+2))) / 6;
    }
    assert.equal(Math.round(volume), 4000000000);
  }
});
