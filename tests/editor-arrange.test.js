import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bounds, intersects, translate, arrange, reorder, snapMove } from '../js/tools/_ed-arrange.js';

const page = { W: 300, H: 400 };
const rect = (x, y, w = 20, h = 10) => ({ x, y, w, h });

test('drag selection includes zero-width lines and allows reverse drags', () => {
  const line = rect(8, 12, 0, 30);
  assert.deepEqual(bounds([line, rect(-3, 5)]), rect(-3, 5, 20, 37));
  assert.equal(intersects(line, rect(10, 15, -8, -10)), true);
  assert.equal(intersects(line, rect(9, 15)), false);
  assert.equal(intersects(line, rect(8, 43)), false);
});

test('a drag uses its original geometry, including pen points and reversed arrows', () => {
  const pen = { ...rect(0, 1), pts: [1, 2, 19, 10] };
  const original = structuredClone(pen);
  translate(pen, original, -4, 5);
  translate(pen, original, 2.25, -3);
  assert.deepEqual(pen, { ...rect(2.25, -2), pts: [3.25, -1, 21.25, 7] });
  assert.deepEqual(original.pts, [1, 2, 19, 10]);
  const line = { ...rect(10, 15), x1: 30, y1: 15, x2: 10, y2: 25 };
  translate(line, line, -2, 4);
  assert.deepEqual(line, { ...rect(8, 19), x1: 28, y1: 19, x2: 8, y2: 29 });
});

test('align one object to the page and multiple objects to their bounds', () => {
  const image = { ...rect(20, 90), img: 'i4' };
  for (const [action, x, y] of [
    ['left', 0, 90], ['center', 140, 90], ['right', 280, 90],
    ['top', 280, 0], ['middle', 280, 195], ['bottom', 280, 390],
  ]) {
    assert.equal(arrange([image], action, page), true);
    assert.deepEqual(image, { ...rect(x, y), img: 'i4' });
    assert.equal(arrange([image], action, page), false);
  }
  const group = [rect(2, 8), rect(16, 60, 10, 30)];
  assert.equal(arrange(group, 'center', page), true);
  assert.equal(arrange(group, 'bottom', page), true);
  assert.deepEqual(group, [rect(4, 80), rect(9, 60, 10, 30)]);
});

test('spacing leaves endpoints and stacking order fixed and accounts for varying sizes', () => {
  const items = [rect(77, 21, 30, 15), rect(10, 5, 10, 5), rect(100, 75)];
  assert.equal(arrange(items, 'spaceX', page), true);
  assert.equal(arrange(items, 'spaceY', page), true);
  assert.deepEqual(items, [rect(45, 35, 30, 15), rect(10, 5, 10, 5), rect(100, 75)]);
  assert.equal(arrange(items, 'spaceY', page), false);
  assert.equal(arrange(items.slice(1), 'spaceX', page), false);
});

test('layer order is stable across contiguous and separate selections', () => {
  const selected = new Set(['b', 'c', 'e']);
  for (const [action, expected] of [
    ['front', 'adfbce'], ['back', 'bceadf'], ['forward', 'adbcfe'], ['backward', 'bcaedf'],
  ]) {
    const items = [...'abcdef'].map(id => ({ id }));
    assert.equal(reorder(items, selected, action), true);
    assert.equal(items.map(o => o.id).join(''), expected);
    assert.equal(reorder(items, new Set('abcdef'), action), false);
  }
  assert.equal(reorder([], selected, 'backward'), false);
});

test('snap both axes as a group, including the page edge at zero', () => {
  const items = [rect(10, 40), rect(50, 60)];
  assert.deepEqual(snapMove(items, [], page, 111, -41, 3), { dx: 110, dy: -40, x: 150, y: 0 });
  assert.deepEqual(snapMove(items, [], page, 116, -46, 3), { dx: 116, dy: -46, x: null, y: null });
  assert.deepEqual(items, [rect(10, 40), rect(50, 60)]);
});

test('choose nearest neighbour per axis, without snapping to hidden objects', () => {
  const item = rect(50, 50);
  const others = [rect(78, 100), { ...rect(75, 58), hidden: true }, rect(76, 60)];
  assert.deepEqual(snapMove([item], others, page, 5, 8, 3), { dx: 6, dy: 10, x: 76, y: 65 });
  assert.deepEqual(snapMove([item], others, page, 5, 8, 0.5), { dx: 5, dy: 8, x: null, y: null });
});
