import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nameSignals, imageType } from '../js/core/share-review.js';

test('reports categories only and tolerates separators and full-width digits', () => {
  assert.deepEqual(nameSignals('０１０-１２３４-５６７８_abc@example.org.jpg'), ['phone','email']);
  assert.deepEqual(nameSignals('id-010101-3000000.pdf'), ['id']);
  assert.deepEqual(nameSignals('photo-20260823_083212.png'), []);
  assert.deepEqual(nameSignals('notes_2026.jpg'), []);
});

test('recognizes supported image headers independently of file names', () => {
  assert.equal(imageType(Uint8Array.of(255,216,255)), 'jpg');
  assert.equal(imageType(Buffer.from('RIFFabcdWEBP')), 'webp');
  assert.equal(imageType(Buffer.from('RIFFabcdWAVE')), '');
  assert.equal(imageType(Buffer.from('89504e470d0a1a0a', 'hex')), 'png');
});
