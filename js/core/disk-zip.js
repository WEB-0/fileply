import { outputNames, safeName, UserError } from './files.js';
import { english, localize } from '../lang.js';

const t = (ko, en) => (english ? localize(en) : ko);
const max32 = 0xffffffff;
const utf8 = new TextEncoder();
const table = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});

// Little-endian STORE and raw DEFLATE records. Data goes straight to a seekable file, so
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
export function entryHeader({ name, size, packed = size, compress = false, offset, crc }, central) {
  // Reserve space before encoding in case a near-limit incompressible file grows.
  const big = size >= max32 || packed >= max32 || (compress && size >= max32 - 16 * 1024 ** 2),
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
  r.u16(8 + d, compress ? 8 : 0);
  r.u16(12 + d, 0x21);
  r.u32(14 + d, crc);
  r.u32(18 + d, big ? max32 : packed);
  r.u32(22 + d, big ? max32 : size);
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
      r.u64(i + 12, packed);
    }
    if (far) r.u64(i + 4 + (big ? 16 : 0), offset);
  }
  return r.bytes;
}
export function directoryEnd(count, start, size, force64 = false) {
  const big = force64 || start >= max32 || size >= max32 || count >= 65535;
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

function updateCRC(crc, bytes) {
  for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ table[(crc ^ bytes[i]) & 255];
  return crc;
}

// Renamed copies can reuse the original Blob slices. Read only one chunk
// at a time for the checksum, then let the browser assemble a STORE archive.
export function zipCopies(outputs, options) {
  return storeZip(outputs, options);
}

// Preserve relative folder names for a local export. Reject non-portable entries
// and collisions instead of silently overwriting, flattening or renaming paths.
export function zipFolderEntries(entries, options) {
  const seen = new Set(), files = new Set();
  const invalid = () => new UserError(t('ZIP에 넣을 수 없는 경로나 이름이 겹치는 파일이 있습니다.',
    'A folder path is unsafe or would conflict with another ZIP entry.'));
  const paths = entries.map(({path,file})=>{
    const parts=path.split('/');
    if (parts.at(-1)!==file.name || parts.some(p=>!p || safeName(p)!==p || /[\u007f\u202a-\u202e\u2066-\u2069]/u.test(p))) throw invalid();
    const key=path.normalize('NFC').toLowerCase();
    if (seen.has(key)) throw invalid();
    files.add(key); seen.add(key);
    return path;
  });
  for (const path of files) {
    const parts=path.split('/');
    while (parts.length>1) { parts.pop(); if (files.has(parts.join('/'))) throw invalid(); }
  }
  return storeZip(entries.map(e=>({blob:e.file})),options,paths);
}

// Package members have fixed internal paths. Keep user-supplied file names
// on the flat, sanitized zipCopies path above.
const officeParts = new Set([
  '[Content_Types].xml', '_rels/.rels', 'word/_rels/document.xml.rels',
  'xl/_rels/workbook.xml.rels', 'xl/worksheets/_rels/sheet1.xml.rels', 'xl/drawings/_rels/drawing1.xml.rels',
]);
export function zipPackage(members) {
  const names = Object.keys(members);
  if (names.some(name => !officeParts.has(name) && !/^[\w-]+(?:\/[\w-]+)*(?:\.[\w-]+)?$/.test(name)))
    throw new Error('Invalid package path');
  return storeZip(names.map(name => ({ blob: new Blob([members[name]]) })), {}, names);
}

async function storeZip(outputs, { signal, progress = () => {} } = {}, paths) {
  signal?.throwIfAborted();
  if (!outputs.length || outputs.length > 10000)
    throw new UserError(t('파일을 1개에서 10,000개까지 선택하세요.', 'Select up to 10,000 files.'));
  const parts = [], directory = [];
  const names = (paths || outputNames(outputs)).map(name => utf8.encode(name));
  if (names.some(name => name.length > 255))
    throw new UserError(t('파일 이름을 각각 255바이트 이하로 줄이세요.', 'Each file name must fit within 255 bytes.'));
  const total = outputs.reduce((n, item) => n + item.blob.size, 0);
  const readError = () => new UserError(t('파일 내용을 읽지 못했어요.', 'The file could not be read.'));
  if (!Number.isSafeInteger(total) || outputs.some(({ blob }) => !Number.isSafeInteger(blob.size) || blob.size < 0))
    throw readError();
  let offset = 0, done = 0, big = false;
  for (const [i, { blob }] of outputs.entries()) {
    signal?.throwIfAborted();
    let crc = max32;
    const block = 1024 ** 2;
    for (let at = 0; at < blob.size; at += block) {
      const end = Math.min(at + block, blob.size);
      const chunk = new Uint8Array(await blob.slice(at, end).arrayBuffer());
      signal?.throwIfAborted();
      if (chunk.length !== end - at) throw readError();
      crc = updateCRC(crc, chunk);
      done += chunk.length;
      progress(done / total);
      signal?.throwIfAborted();
    }
    const entry = { name: names[i], size: blob.size, offset, crc: (crc ^ max32) >>> 0 };
    const header = entryHeader(entry, false);
    parts.push(header, blob);
    directory.push(entryHeader(entry, true));
    offset += header.length + blob.size;
    big ||= blob.size >= max32;
  }
  const end = directoryEnd(outputs.length, offset, directory.reduce((n, h) => n + h.length, 0), big);
  return new Blob([...parts, ...directory, end], { type: 'application/zip' });
}

export function deflateAvailable() {
  try {
    new CompressionStream('deflate-raw');
    return true;
  } catch {
    return false;
  }
}

export async function streamZip(
  outputs,
  handle,
  { signal, compress = false, progress = () => {}, active = () => true } = {},
) {
  const names = outputNames(outputs);
  const entries = outputs.map(({ blob }, i) => ({
    name: utf8.encode(names[i]),
    size: blob.size,
    compress,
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
      const dataStart = pos;
      let at = 0;
      async function read() {
        check();
        const bytes = new Uint8Array(await outputs[i].blob.slice(at, at + 1024 * 1024).arrayBuffer());
        if (!bytes.length)
          throw new UserError(t('파일 내용을 읽지 못했어요.', 'The file could not be read.'));
        crc = updateCRC(crc, bytes);
        at += bytes.length;
        done += bytes.length;
        progress(done / total, names[i] + ' · ' + (i + 1) + ' / ' + entries.length);
        return bytes;
      }
      if (compress) {
        const source = new ReadableStream({
          async pull(controller) {
            if (at === e.size) controller.close();
            else controller.enqueue(await read());
          },
        });
        const reader = source.pipeThrough(new CompressionStream('deflate-raw')).getReader();
        try {
          while (true) {
            const { done: finished, value } = await reader.read();
            if (finished) break;
            await append(value);
          }
        } finally {
          await reader.cancel().catch(() => {});
        }
      } else {
        while (at < e.size) await append(await read());
      }
      e.packed = pos - dataStart;
      e.crc = (crc ^ max32) >>> 0;
      const patch = entryHeader(e, false);
      if (patch.length !== dataStart - e.offset) throw new Error('ZIP64 header changed size');
      await writer.seek(e.offset);
      await writer.write(patch);
      await writer.seek(pos);
    }
    const start = pos;
    for (const e of entries) await append(entryHeader(e, true));
    await append(
      directoryEnd(
        entries.length,
        start,
        pos - start,
        entries.some((e) => e.size >= max32),
      ),
    );
    check();
    await writer.close();
    return pos;
  } catch (error) {
    await writer.abort().catch(() => {});
    if (error.name === 'QuotaExceededError')
      throw new UserError(
        t(
          '저장 공간이 부족해요. 여유 공간이 충분한 위치를 선택하거나 파일을 나눠 저장하세요.',
          'Not enough storage. Pick a destination with more free space or save fewer files.',
        ),
      );
    throw error;
  }
}
export function chooseZip(suggestedName) {
  return window.showSaveFilePicker({
    suggestedName,
    types: [{ description: 'ZIP', accept: { 'application/zip': ['.zip'] } }],
  });
}
