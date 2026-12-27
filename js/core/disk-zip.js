import { outputNames, UserError } from './files.js';
import { english } from '../lang.js';

const t = (ko, en) => (english ? en : ko);
const max32 = 0xffffffff;
const utf8 = new TextEncoder();
const table = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});

// Little-endian STORE records. Data goes straight to a seekable file, so
// the CRC can be patched without buffering more than one chunk per entry.
function record(length) {
  const bytes = new Uint8Array(length);
  const v = new DataView(bytes.buffer);
  return {
    bytes,
    u16: (i, n) => v.setUint16(i, n, true),
    u32: (i, n) => v.setUint32(i, n, true),
    u64: (i, n) => v.setBigUint64(i, BigInt(n), true),
  };
}
export function entryHeader({ name, size, offset, crc }, central) {
  const big = size >= max32,
    far = central && offset >= max32;
  const extra = (big ? 16 : 0) + (far ? 8 : 0);
  const start = central ? 46 : 30;
  const r = record(start + name.length + (extra ? 4 + extra : 0));
  const d = central ? 2 : 0,
    version = extra ? 45 : 20;
  r.u32(0, central ? 0x02014b50 : 0x04034b50);
  if (central) r.u16(4, version);
  r.u16(4 + d, version);
  r.u16(6 + d, 0x800);
  r.u16(12 + d, 0x21);
  r.u32(14 + d, crc);
  r.u32(18 + d, Math.min(size, max32));
  r.u32(22 + d, Math.min(size, max32));
  r.u16(26 + d, name.length);
  r.u16(28 + d, extra ? extra + 4 : 0);
  if (central) r.u32(42, Math.min(offset, max32));
  r.bytes.set(name, start);
  if (extra) {
    const i = start + name.length;
    r.u16(i, 1);
    r.u16(i + 2, extra);
    if (big) {
      r.u64(i + 4, size);
      r.u64(i + 12, size);
    }
    if (far) r.u64(i + 4 + (big ? 16 : 0), offset);
  }
  return r.bytes;
}
export function directoryEnd(count, start, size) {
  const big = start >= max32 || size >= max32 || count >= 65535;
  const d = big ? 76 : 0,
    r = record(d + 22);
  if (big) {
    r.u32(0, 0x06064b50);
    r.u64(4, 44);
    r.u16(12, 45);
    r.u16(14, 45);
    r.u64(24, count);
    r.u64(32, count);
    r.u64(40, size);
    r.u64(48, start);
    r.u32(56, 0x07064b50);
    r.u64(64, start + size);
    r.u32(72, 1);
  }
  r.u32(d, 0x06054b50);
  r.u16(d + 8, Math.min(count, 65535));
  r.u16(d + 10, Math.min(count, 65535));
  r.u32(d + 12, Math.min(size, max32));
  r.u32(d + 16, Math.min(start, max32));
  return r.bytes;
}

export async function streamZip(outputs, handle, { signal, progress = () => {}, active = () => true } = {}) {
  const names = outputNames(outputs);
  const entries = outputs.map(({ blob }, i) => ({
    name: utf8.encode(names[i]),
    size: blob.size,
    offset: 0,
    crc: 0,
  }));
  const total = entries.reduce((n, e) => n + e.size, 0);
  if (
    !Number.isSafeInteger(total) ||
    !entries.length ||
    entries.length > 10000 ||
    entries.some((e) => e.name.length > 4096)
  )
    throw new UserError(
      t('파일 10,000개와 파일명 4KB 이내로 선택하세요.', 'Select up to 10,000 files with names up to 4 KB.'),
    );
  function check() {
    if (signal?.aborted || !active()) throw new DOMException('Stopped', 'AbortError');
  }
  check();
  if ((await handle.getFile()).size)
    throw new UserError(
      t('기존 파일을 유지했어요. 새 이름을 선택하세요.', 'Choose a new name to keep the existing file.'),
    );
  const writer = await handle.createWritable();
  let pos = 0,
    done = 0;
  async function append(bytes) {
    check();
    await writer.write(bytes);
    pos += bytes.length;
  }
  try {
    for (const [i, e] of entries.entries()) {
      e.offset = pos;
      await append(entryHeader(e, false));
      let crc = max32;
      for (let at = 0; at < e.size; ) {
        check();
        const bytes = new Uint8Array(await outputs[i].blob.slice(at, at + 1024 * 1024).arrayBuffer());
        if (!bytes.length)
          throw new UserError(t('파일 내용을 읽지 못했어요.', 'The file could not be read.'));
        for (let j = 0; j < bytes.length; j++) crc = (crc >>> 8) ^ table[(crc ^ bytes[j]) & 255];
        await append(bytes);
        at += bytes.length;
        done += bytes.length;
        progress(done / total, names[i] + ' · ' + (i + 1) + ' / ' + entries.length);
      }
      e.crc = (crc ^ max32) >>> 0;
      const patch = record(4);
      patch.u32(0, e.crc);
      await writer.seek(e.offset + 14);
      await writer.write(patch.bytes);
      await writer.seek(pos);
    }
    const start = pos;
    for (const e of entries) await append(entryHeader(e, true));
    await append(directoryEnd(entries.length, start, pos - start));
    check();
    await writer.close();
    return pos;
  } catch (error) {
    await writer.abort().catch(() => {});
    throw error;
  }
}
export function chooseZip(suggestedName) {
  return window.showSaveFilePicker({
    suggestedName,
    types: [{ description: 'ZIP', accept: { 'application/zip': ['.zip'] } }],
  });
}
