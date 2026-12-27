import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeShelf } from '../js/core/shelf.js';

test('work files preserve selection order when a result is renamed or passed along', () => {
  const s = makeShelf();
  const file = name => new File(['sample'], name);
  const a = file('a.jpg'), b = file('a.jpg'), c = file('output.jpg'), d = file('another.jpg');
  s.remember([a,b,a]);
  assert.equal(s.size, 2);
  s.remember([c,d],true);
  const changed = file('changed.jpg');
  s.rename(c,changed);
  s.remember([changed,d]);
  assert.deepEqual(s.rows.map(r => r.file.name), ['a.jpg','a.jpg','changed.jpg','another.jpg']);
  assert.deepEqual(s.rows.map(r => r.selected), [false,false,true,true]);
  s.remove(changed);
  assert.equal(s.size,3);
  s.clear();
  assert.deepEqual(s.rows,[]);
});

test('linked comparisons follow file identity across edits and never retain removed sources', () => {
  const s = makeShelf();
  const a = new File(['a'], 'same.jpg'), b = new File(['b'], 'same.jpg');
  const c = new File(['c'], 'out.jpg'), renamed = new File([c], 'later.jpg');
  s.remember([a, b]);
  s.remember([c], true, [b]);
  s.rename(c, renamed);
  s.select([a, renamed]);
  assert.deepEqual(s.selection, [a, renamed]);
  assert.equal(s.sourceOf(renamed), b);
  s.remove(a);
  assert.equal(s.sourceOf(renamed), b);
  s.remove(b);
  assert.equal(s.sourceOf(renamed), undefined);
});
