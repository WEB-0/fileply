import test from 'node:test';
import assert from 'node:assert/strict';
import { hasUnsafeText } from '../js/tools/_ppt-edit.js';

const OPS = Object.fromEntries(['beginGroup', 'endGroup', 'save', 'restore', 'setGState', 'showText', 'setTextRenderingMode',
  'beginMarkedContentProps', 'fill'].map((name, i) => [name, i + 1]));
const unsafe = (...ops) => hasUnsafeText({ fnArray:ops.map(([name]) => OPS[name]), argsArray:ops.map(([, ...args]) => args) }, OPS);
const text = ['showText', []], mask = on => ['setGState', [['SMask', on && {}]]];

test('a see-through picture leaves the text of its page editable', () => {
  assert.equal(unsafe(['beginGroup'], ['fill'], ['endGroup'], text), false);
  assert.equal(unsafe(['save'], mask(true), ['fill'], ['restore'], text), false);
  assert.equal(unsafe(mask(true), ['fill'], mask(false), text), false);
  assert.equal(unsafe(['setTextRenderingMode', 0], text), false);
});

test('blended, hidden and optional text keeps the page as it looks', () => {
  assert.equal(unsafe(['beginGroup'], text, ['endGroup']), true);
  assert.equal(unsafe(['save'], mask(true), text, ['restore']), true);
  assert.equal(unsafe(['setTextRenderingMode', 3], text), true);
  assert.equal(unsafe(['beginMarkedContentProps', 'OC', {}], text), true);
});
