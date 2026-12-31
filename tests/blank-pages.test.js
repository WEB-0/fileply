import test from 'node:test';
import assert from 'node:assert/strict';

// The language is read once, when the page loads.
globalThis.location = { search: '?lang=ja' };
const { exportPages } = await import('../js/core/pdf.js');

test('a blank page field means every page in translated screens too', () => {
  for (const blank of ['', '  ', null, undefined]) assert.deepEqual(exportPages(blank, 3), [0, 1, 2]);
});
