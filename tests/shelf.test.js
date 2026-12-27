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
