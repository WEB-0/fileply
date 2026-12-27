import { test } from 'node:test';
import assert from 'node:assert/strict';
import { directoryEnd, entryHeader, streamZip } from '../js/core/disk-zip.js';
test('ZIP64 writes 64-bit sizes and offsets separately at 4 GiB', () => {
  const size = 2 ** 32 + 13,
    offset = 2 ** 32 + 101;
  const v = new DataView(entryHeader({ size, offset, crc: 0, name: new Uint8Array([65]) }, true).buffer);
  assert.equal(v.getUint32(20, true), 0xffffffff);
  assert.equal(v.getUint32(42, true), 0xffffffff);
  assert.equal(v.getBigUint64(51, true), BigInt(size));
  assert.equal(v.getBigUint64(59, true), BigInt(size));
  assert.equal(v.getBigUint64(67, true), BigInt(offset));
  const end = new DataView(directoryEnd(3, offset, 150).buffer);
  assert.equal(end.getBigUint64(48, true), BigInt(offset));
  assert.equal(end.getBigUint64(64, true), BigInt(offset + 150));
  assert.equal(end.getUint32(92, true), 0xffffffff);
});

test('Disk full rolls back the writer and suggests a smaller selection', async () => {
  let aborted = false;
  const handle = {
    getFile: async () => ({ size: 0 }),
    createWritable: async () => ({
      write() {
        throw new DOMException('Disk full', 'QuotaExceededError');
      },
      async abort() {
        aborted = true;
      },
    }),
  };
  await assert.rejects(streamZip([{ name: 'test', blob: new Blob(['data']) }], handle), /저장 공간|storage/);
  assert.equal(aborted, true);
});
