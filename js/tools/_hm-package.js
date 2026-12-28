import { english, localize } from '../lang.js';
import { lib } from '../core/libs.js';
import { readBytes, UserError } from '../core/files.js';
import { clearPreview } from './_hm-text.js';

export const t = (ko, en) => english ? localize(en) : ko;
export const all = (el, name) => Array.from(el.getElementsByTagNameNS('*', name));
export const direct = (el, name) => Array.from(el.children).filter(child => child.localName === name);
export const invalid = () => new UserError(t('이 문서 구조는 안전하게 처리할 수 없습니다. 한글에서 새 HWPX로 저장한 뒤 다시 시도하세요.',
  'Cannot safely process this document. Save a new HWPX copy in Hangul and try again.'));
export const tooLarge = () => new UserError(t('문서가 너무 큽니다. 파일을 나누어 처리하세요.', 'Document too large. Process smaller files.'));
export const itemPath = item => (item.getAttribute('href') || '').replace(/^\.\//,'');
export const sectionPath = /^Contents\/section\d+\.xml$/i;
const MB = 1024 * 1024;
export const packageLimit = 256 * MB;
const entryLimit = 96 * MB;

function inspect(zip) {
  const entries = Object.values(zip.files);
  if (entries.length > 5000) throw tooLarge();
  let size = 0;
  const seen = new Set();
  for (const entry of entries) {
    const name = entry.name;
    if (/^[a-z]:|[\\\u0000-\u001f]|^\/|(?:^|\/)\.{1,2}(?:\/|$)/i.test(name) ||
        (entry.unsafeOriginalName && entry.unsafeOriginalName !== name) || seen.has(name.toLowerCase())) throw invalid();
    seen.add(name.toLowerCase());
    if (entry.dir) continue;
    if (/^META-INF\/.*(?:signature|encryption)/i.test(name)) {
      throw new UserError(t('전자서명 또는 암호가 있는 한글 문서는 지원하지 않습니다.', 'Signed or encrypted Hangul documents are not supported.'));
    }
    const n = entry._data.uncompressedSize ?? 0;
    if (!Number.isSafeInteger(n) || n < 0 || n > entryLimit || (size += n) > packageLimit ||
        (/\.(xml|hpf|rdf)$/i.test(name) && n > 20 * MB)) throw tooLarge();
  }
  return size;
}

// Do not accumulate inflated chunks beyond the size accepted by inspect().
// The directory of an untrusted ZIP may understate a member's output size.
export function readEntry(entry) {
  if (!entry) throw invalid();
  const expected = entry._data.uncompressedSize ?? 0;
  if (!Number.isSafeInteger(expected) || expected < 0 || expected > entryLimit) throw tooLarge();
  const bytes = new Uint8Array(expected);
  return new Promise((resolve,reject) => {
    const stream = entry.internalStream('uint8array');
    let used = 0;
    stream.on('data', chunk => {
      if (used + chunk.length > expected) {
        stream.pause();
        reject(invalid());
        return;
      }
      bytes.set(chunk,used);
      used += chunk.length;
    });
    stream.on('error', () => reject(invalid()));
    stream.on('end', () => used === expected ? resolve(bytes) : reject(invalid()));
    stream.resume();
  });
}

export function parseXml(text) {
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(text)) throw invalid();
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.doctype || doc.getElementsByTagNameNS('*', 'parsererror').length || !doc.documentElement) throw invalid();
  return doc;
}

export async function readXml(zip, path) {
  const bytes = await readEntry(zip.file(path));
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le'
    : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  return parseXml(new TextDecoder(encoding, { fatal:true }).decode(bytes));
}

export function serialize(doc) {
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    new XMLSerializer().serializeToString(doc.documentElement);
}

// Never fetch hrefs. The manifest only indexes files inside this ZIP. Use the
// existing local WASM engine solely to normalize binary HWP before XML editing.
export async function readPackage(file) {
  if (file.size > 128 * MB) throw tooLarge();
  let bytes = await readBytes(file);
  const legacy = [208,207,17,224,161,177,26,225].every((v,i) => bytes[i] === v);
  if (legacy) {
    const { HwpDocument } = await lib.rhwp();
    let doc;
    try {
      doc = new HwpDocument(bytes);
      bytes = doc.exportHwpx();
    } catch {
      throw new UserError(t('HWP를 열 수 없습니다. 암호와 파일 상태를 확인하세요.', 'Could not open the HWP. Check the password and file.'));
    } finally { doc?.free(); }
  }
  if (bytes[0] !== 80 || bytes[1] !== 75) throw invalid();
  const JSZip = await lib.jszip();
  let zip;
  try { zip = await JSZip.loadAsync(bytes); } catch { throw invalid(); }
  const size = inspect(zip);
  const manifest = await readXml(zip, 'Contents/content.hpf');
  const header = await readXml(zip, 'Contents/header.xml');
  if (manifest.documentElement.localName !== 'package' || header.documentElement.localName !== 'head') throw invalid();
  const items = new Map(), bins = new Map();
  for (const item of all(manifest, 'item')) {
    const id = item.getAttribute('id'), path = itemPath(item);
    if (!id || items.has(id)) throw invalid();
    items.set(id,item);
    if (/^BinData\/[^/]+$/i.test(path) && zip.file(path)) bins.set(id, path);
  }
  const paths = all(manifest, 'itemref').map(ref => items.get(ref.getAttribute('idref')))
    .filter(Boolean).map(itemPath).filter(path => sectionPath.test(path));
  const actual = Object.keys(zip.files).filter(path => sectionPath.test(path));
  if (!paths.length || new Set(paths).size !== paths.length || actual.length !== paths.length) throw invalid();
  const sections = [];
  for (const path of paths) {
    const section = await readXml(zip, path);
    if (section.documentElement.localName !== 'sec') throw invalid();
    sections.push(section);
  }
  return { JSZip, zip, manifest, header, paths, sections, bins, items, size, legacy, file };
}

// Each output has an independent entry map. A mail-merge row or split must
// not inherit another output's body, images or preview.
export async function savePackage(pkg, { omit = new Set(), add = new Map(), keepPreview = false } = {}) {
  const { JSZip, zip, manifest, header, paths, sections } = pkg;
  if (!sections.length || paths.length !== sections.length) throw invalid();
  const out = new JSZip();
  out.file('mimetype', 'application/hwp+zip', { compression:'STORE' });
  for (const [path, entry] of Object.entries(zip.files)) {
    if (entry.dir || path === 'mimetype' || sectionPath.test(path) || omit.has(path)) continue;
    out.files[path] = entry;
  }
  const put = (path, value) => out.file(path, value, { createFolders:false });
  put('Contents/content.hpf', serialize(manifest));
  put('Contents/header.xml', serialize(header));
  sections.forEach((section, i) => put(paths[i], serialize(section)));
  for (const [path, bytes] of add) put(path, bytes);
  if (!keepPreview) clearPreview(out);
  return out.generateAsync({ type:'uint8array', compression:'DEFLATE', compressionOptions:{ level:6 } });
}
