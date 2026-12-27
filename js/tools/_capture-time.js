import { english } from '../lang.js';
import { baseName, UserError } from '../core/files.js';

const t = (ko, en) => (english ? en : ko);
const fail = () =>
  new UserError(
    t(
      'JPEG의 EXIF 촬영 시각을 읽을 수 없어요. 원본을 확인해 주세요.',
      'Cannot read the JPEG capture time. Check the original file.',
    ),
  );
const invalid = () =>
  new UserError(
    t(
      '연월일과 시각을 확인해 주세요. 예) 2026-03-01 09:30:00',
      'Check the date and time, e.g. 2026-03-01 09:30:00.',
    ),
  );
function time(value) {
  const m = /^(\d{4})[-:](\d\d)[-:](\d\d)[ T](\d\d):(\d\d)(?::(\d\d))?$/.exec(value?.trim() || '');
  if (!m) throw invalid();
  const iso = m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + ':' + (m[6] || '00');
  const date = new Date(iso + 'Z');
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 19) !== iso) throw invalid();
  return +date;
}
function stamp(ms) {
  const s = new Date(ms).toISOString();
  if (s.length !== 24) throw invalid();
  return s.slice(0, 19).replaceAll('-', ':').replace('T', ' ');
}

// Locate only the TIFF stream in the JPEG APP1 header. Keep the compressed
// scan, orientation, GPS and unrelated APP segments byte-for-byte.
function findExif(v) {
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) throw fail();
  let start = 2,
    insert = 2,
    found;
  while (start + 4 <= v.byteLength && v.getUint8(start) === 255) {
    const marker = v.getUint8(start + 1);
    if (marker === 0xda) return { found, insert };
    if (marker === 0xff) {
      start++;
      continue;
    }
    if (marker === 0xd9) break;
    const length = v.getUint16(start + 2),
      end = start + length + 2;
    if (length < 2 || end > v.byteLength) throw fail();
    if (marker === 0xe0 && insert === start) insert = end;
    if (
      marker === 0xe1 &&
      length >= 8 &&
      v.getUint32(start + 4) === 0x45786966 &&
      v.getUint16(start + 8) === 0
    ) {
      if (found) throw fail();
      found = { start, end };
    }
    start = end;
  }
  throw fail();
}

// Only rewrite a well-formed 20-byte ASCII timestamp. Never infer an
// offset from GPS or the computer's timezone.
function dateEntries(view) {
  const le = view.getUint16(0) === 0x4949;
  if (!le && view.getUint16(0) !== 0x4d4d) throw fail();
  const u16 = (i) => view.getUint16(i, le),
    u32 = (i) => view.getUint32(i, le);
  if (u16(2) !== 42) throw fail();
  const entries = [];
  let exif = 0;
  function directory(pos, main) {
    if (pos < 8 || pos + 2 > view.byteLength) throw fail();
    const end = pos + 2 + 12 * u16(pos);
    if (end + 4 > view.byteLength) throw fail();
    for (let i = pos + 2; i < end; i += 12) {
      const tag = u16(i);
      if (main && tag === 0x8769 && u16(i + 2) === 4 && u32(i + 4) === 1) exif = u32(i + 8);
      if (main ? tag !== 0x132 : ![0x9003, 0x9004].includes(tag)) continue;
      const at = u32(i + 8);
      if (
        u16(i + 2) !== 2 ||
        u32(i + 4) !== 20 ||
        at < 8 ||
        at + 20 > view.byteLength ||
        view.getUint8(at + 19) !== 0
      )
        throw fail();
      const old = String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + at, 19));
      entries.push({ at, old, tag });
    }
  }
  directory(u32(4), true);
  if (exif) directory(exif, false);
  return entries;
}

function freshExif(date) {
  // Big-endian TIFF: IFD0 at 8, Exif IFD at 38, values at 68, 88 and 108.
  const segment = new Uint8Array(138);
  segment.set([255, 225, 0, 136, 69, 120, 105, 102, 0, 0, 77, 77, 0, 42, 0, 0, 0, 8]);
  const v = new DataView(segment.buffer, 10);
  v.setUint16(8, 2);
  v.setUint16(38, 2);
  function entry(i, tag, at) {
    const pointer = tag === 0x8769;
    v.setUint16(i, tag);
    v.setUint16(i + 2, pointer ? 4 : 2);
    v.setUint32(i + 4, pointer ? 1 : 20);
    v.setUint32(i + 8, at);
    if (!pointer) segment.set(new TextEncoder().encode(date), 10 + at);
  }
  entry(10, 0x132, 68);
  entry(22, 0x8769, 38);
  entry(40, 0x9003, 88);
  entry(52, 0x9004, 108);
  return segment;
}

// An existing EXIF block may only have an orientation tag. Append new
// directories so the offsets of existing GPS, thumbnail and vendor data stay valid.
function addCapture(data, found, base, date) {
  const original = data.subarray(base, found.end);
  const src = new DataView(original.buffer, original.byteOffset, original.length);
  const le = src.getUint16(0) === 0x4949;
  const root = src.getUint32(4, le);
  function read(at) {
    const rows = [];
    if (!at) return { rows, next: 0 };
    const n = src.getUint16(at, le);
    for (let i = at + 2; i < at + 2 + n * 12; i += 12)
      rows.push({
        tag: src.getUint16(i, le),
        bytes: original.subarray(i, i + 12),
        offset: src.getUint32(i + 8, le),
      });
    return { rows, next: src.getUint32(at + 2 + n * 12, le) };
  }
  const main = read(root);
  const sub = read(main.rows.find((r) => r.tag === 0x8769)?.offset);
  main.rows = main.rows.filter((r) => r.tag !== 0x8769);
  const a = original.length + (original.length % 2),
    b = a + 6 + 12 * (main.rows.length + 1);
  const value = b + 6 + 12 * (sub.rows.length + 1);
  if (value + 20 + 8 > 65535) throw fail();
  const bytes = new Uint8Array(value + 20),
    v = new DataView(bytes.buffer);
  bytes.set(original);
  v.setUint32(4, a, le);
  function write(at, dir, tag, offset) {
    const rows = [...dir.rows, { tag }].sort((x, y) => x.tag - y.tag);
    v.setUint16(at, rows.length, le);
    let p = at + 2;
    for (const row of rows) {
      if (row.bytes) bytes.set(row.bytes, p);
      else {
        v.setUint16(p, tag, le);
        v.setUint16(p + 2, tag === 0x8769 ? 4 : 2, le);
        v.setUint32(p + 4, tag === 0x8769 ? 1 : 20, le);
        v.setUint32(p + 8, offset, le);
      }
      p += 12;
    }
    v.setUint32(p, dir.next, le);
  }
  write(a, main, 0x8769, b);
  write(b, sub, 0x9003, value);
  bytes.set(new TextEncoder().encode(date), value);
  new DataView(data.buffer).setUint16(found.start + 2, bytes.length + 8);
  return new Blob([data.subarray(0, base), bytes, data.subarray(found.end)], { type: 'image/jpeg' });
}

export async function changeCapture(file, opts) {
  const set = opts.operation === 'set';
  const fixed = set ? stamp(time(opts.date)) : null;
  const minutes = opts.minutes;
  if (!set && (!Number.isInteger(minutes) || Math.abs(minutes) > 5256000 || !minutes))
    throw new UserError(
      t(
        '앞당길 때는 음수, 늦출 때는 양수로 분을 입력해 주세요.',
        'Enter a nonzero number of minutes. Negative moves earlier.',
      ),
    );
  const data = new Uint8Array(await file.arrayBuffer());
  const { found, insert } = findExif(new DataView(data.buffer));
  let blob, note;
  if (!found) {
    if (!set)
      throw new UserError(
        t('촬영 시각이 없어요. 시각 지정을 선택하세요.', 'No capture time. Use Set time first.'),
      );
    blob = new Blob([file.slice(0, insert), freshExif(fixed), file.slice(insert)], { type: 'image/jpeg' });
    note = fixed;
  } else {
    const base = found.start + 10;
    if (found.end - base < 8) throw fail();
    const entries = dateEntries(new DataView(data.buffer, base, found.end - base));
    const missing = !entries.some((e) => e.tag === 0x9003);
    if (missing && !set) throw fail();
    for (const { at, old, tag } of entries) {
      const next = fixed || stamp(time(old) + minutes * 60000);
      data.set(new TextEncoder().encode(next), base + at);
      if (tag === 0x9003) note = old + ' → ' + next;
    }
    blob = missing ? addCapture(data, found, base, fixed) : new Blob([data], { type: 'image/jpeg' });
    if (missing) note = fixed;
  }
  return { name: baseName(file.name) + '-date.jpg', blob, note, changedDate: true };
}
