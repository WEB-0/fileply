import test from 'node:test';
import assert from 'node:assert/strict';
import { BufferGeometry, BufferAttribute, Group, Mesh } from '../js/studio/three.js';
import { inspect } from '../js/studio/scene.js';
import { sectionAt, sectionDXF, sectionSVG } from '../js/studio/sections.js';

function mesh(vertices, indices) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(Float32Array.from(vertices), 3));
  geometry.setIndex(indices);
  return new Mesh(geometry);
}

function cube() {
  return mesh([
    0,0,0, 1,0,0, 1,1,0, 0,1,0,
    0,0,1, 1,0,1, 1,1,1, 0,1,1,
  ], [
    0,1,2, 2,3,0, 4,5,6, 6,7,4, 0,1,5, 5,4,0,
    1,2,6, 6,5,1, 2,3,7, 7,6,2, 3,0,4, 4,7,3,
  ]);
}

function geometry(model, mm = 1) {
  const info = { ...inspect(model), mm, zUp:true };
  const display = new Group();
  display.rotation.x = -Math.PI / 2;
  display.add(info.group);
  return info;
}

const round = n => Number(n.toFixed(6));
const corners = path => path.slice(0,-1).map(point => point.map(round)).sort();

test('cube cuts use source axes, display scale for overlays and millimetres for export', () => {
  const model = cube();
  model.position.set(-1,2,3);
  model.scale.set(2,3,4);
  const info = geometry(model, 1000);
  const expected = {
    x:[[2000,3000], [2000,7000], [5000,3000], [5000,7000]],
    y:[[-1000,3000], [-1000,7000], [1000,3000], [1000,7000]],
    z:[[-1000,2000], [-1000,5000], [1000,2000], [1000,5000]],
  };
  for (const [axis, target] of Object.entries(expected)) {
    const { positions, paths, closed } = sectionAt(info, axis, .25);
    assert.equal(closed, 1);
    assert.equal(paths.length, 1);
    assert.deepEqual(paths[0][0], paths[0].at(-1));
    assert.deepEqual(corners(paths[0]), target.sort());
    assert.equal(positions.length, 4 * 6);
    for (let i = 'xyz'.indexOf(axis); i < positions.length; i += 3) {
      assert.ok(Math.abs(positions[i] + info.size[axis] * .25 * info.scale) < 1e-6);
    }
  }
});

test('flat cuts retain face boundaries without duplicated edges or triangulation diagonals', () => {
  for (const fraction of [0,1]) {
    const { paths, closed } = sectionAt(geometry(cube()), 'z', fraction);
    assert.equal(paths.length, 1);
    assert.equal(closed, 1);
    assert.equal(paths[0].length, 5);
  }
  const flat = mesh([0,0,0, 1,0,0, 1,1,0, 0,1,0], [0,1,2, 0,2,3, 2,1,0]);
  const section = sectionAt(geometry(flat), 'z', .5);
  assert.equal(section.closed, 1);
  assert.equal(section.paths[0].length, 5);
});

test('multiple nested contours are kept separate, and an empty cut does not export', () => {
  const outer = cube(), inner = cube();
  inner.geometry = inner.geometry.toNonIndexed();
  inner.position.set(.25,.25,0);
  inner.scale.set(.5,.5,1);
  const model = new Group().add(outer, inner);
  const section = sectionAt(geometry(model), 'z', .5);
  assert.equal(section.closed, 2);
  assert.equal(section.paths.length, 2);
  model.removeFromParent();
  inner.position.z = 3;
  const empty = sectionAt(geometry(model), 'z', .5);
  assert.equal(empty.positions.length, 0);
  assert.equal(empty.closed, 0);
  assert.deepEqual(empty.paths, []);
  assert.throws(() => sectionDXF(empty), { message:'invalid' });
  assert.throws(() => sectionSVG(empty), { message:'invalid' });
});

test('DXF and SVG preserve physical sizes, path closure and axis orientation', async () => {
  const body = cube();
  body.position.set(-5,-2,1);
  body.scale.set(8,3,1);
  const section = sectionAt(geometry(body), 'z', .5);
  const dxf = await sectionDXF(section).text();
  assert.match(dxf, /\$INSUNITS\r\n70\r\n4\r\n/);
  assert.match(dxf, /AcDbPolyline\r\n90\r\n4\r\n70\r\n1\r\n/);
  assert.match(dxf, /10\r\n-5\r\n20\r\n-2\r\n/);
  assert.ok(dxf.endsWith('0\r\nEOF\r\n'));
  const svg = await sectionSVG(section).text();
  assert.ok(svg.includes('width="8mm" height="3mm" viewBox="0 0 8 3"'));
  assert.match(svg, /<path d="M[^"]+Z"/);
  const open = sectionAt(geometry(mesh([0,0,-1, 0,0,1, 4,6,1], [0,1,2])), 'z', .5);
  assert.equal(open.closed, 0);
  assert.match(await sectionDXF(open).text(), /AcDbPolyline\r\n90\r\n2\r\n70\r\n0\r\n/);
  assert.match(await sectionSVG(open).text(), /<path d="M(0 3L2 0|2 0L0 3)"/);
});
