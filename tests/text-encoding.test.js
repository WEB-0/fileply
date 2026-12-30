import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeText } from '../js/core/files.js';

test('text saved by Windows apps decodes as UTF-8, UTF-16 or CP949', () => {
  const utf16 = Buffer.from('\ufeff견적서', 'utf16le');
  for (const bytes of [
    Buffer.from('견적서'),
    Buffer.from('\ufeff견적서'),
    utf16,
    Buffer.from(utf16).swap16(),
    Buffer.from([0xb0, 0xdf, 0xc0, 0xfb, 0xbc, 0xad]),
  ]) assert.equal(decodeText(new Uint8Array(bytes)), '견적서');
  // Binary data must be reported instead of being compared as broken characters.
  assert.throws(() => decodeText(Uint8Array.of(0xff, 0x00, 0x80, 0xff), { fatal: true }), TypeError);
});
