import { lib } from '../js/core/libs.js';
import { Matrix4, Vector3 } from './three.js';

const MiB = 1024 ** 2;
const units = { micron:.001, millimeter:1, centimeter:10, meter:1000, inch:25.4, foot:304.8 };
const valid = value => { if (!value) throw Error('invalid'); };

// Bound both the declared and actual inflated size before parsing XML.
async function xml(entry, limit, signal) {
  signal?.throwIfAborted();
  const size = entry._data.uncompressedSize;
  if (!Number.isSafeInteger(size) || size < 0 || size > limit) throw Error('limit');
  const text = await new Promise((resolve, reject) => {
    const stream = entry.internalStream('uint8array');
    const decoder = new TextDecoder('utf-8', { fatal:true });
    const chunks = [];
    let total = 0;
    stream.on('data', bytes => {
      try {
        signal?.throwIfAborted();
        if ((total += bytes.length) > size) throw Error('limit');
        chunks.push(decoder.decode(bytes, { stream:true }));
      } catch (e) {
        stream.pause();
        reject(e);
      }
    }).on('error', reject).on('end', () => {
      try { resolve(chunks.join('') + decoder.decode()); } catch (e) { reject(e); }
    }).resume();
  });
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error('invalid');
  const document = new DOMParser().parseFromString(text, 'application/xml');
  valid(!document.querySelector('parsererror'));
  return document.documentElement;
}

// Resolve a production-extension path strictly inside this ZIP. No URLs,
// external relationships, printer settings or toolpaths are opened.
function resolvePart(files, base, path) {
  path = decodeURIComponent(path);
  valid(!/^[\/]{2}|[:\\?#\x00-\x1f]/.test(path) && /\.model$/i.test(path));
  const parts = path.startsWith('/') ? [] : base.split('/').slice(0,-1);
  for (const part of path.split('/')) {
    if (part === '..') valid(parts.pop());
    else if (part && part !== '.') parts.push(part);
  }
  const entry = files.get(parts.join('/').toLowerCase()) ?? files.get(path.toLowerCase());
  valid(entry);
  return entry;
}

function* children(el, name) {
  for (let node = el?.firstElementChild; node; node = node.nextElementSibling) {
    if (node.localName === name) yield node;
  }
}
const child = (el, tag) => children(el, tag).next().value;

function readMesh(mesh, transform, mm, budget) {
  const vertices = child(mesh, 'vertices'), triangles = child(mesh, 'triangles');
  valid(vertices && triangles);
  const count = vertices.childElementCount, faces = triangles.childElementCount;
  valid(count > 0 && faces > 0);
  if ((budget.vertices -= count) < 0 || (budget.faces -= faces) < 0) throw Error('limit');
  const positions = new Float32Array(count * 3), indices = new Uint32Array(faces * 3);
  const point = new Vector3();
  function number(node, key) {
    const raw = node.getAttribute(key);
    valid(raw?.trim() && Number.isFinite(Number(raw)));
    return Number(raw);
  }
  let i = 0;
  for (const v of children(vertices, 'vertex')) {
    point.set(number(v,'x'), number(v,'y'), number(v,'z')).multiplyScalar(mm).applyMatrix4(transform);
    point.toArray(positions, i);
    i += 3;
  }
  valid(i === positions.length && positions.every(Number.isFinite));
  i = 0;
  const order = transform.determinant() < 0 ? ['v1','v3','v2'] : ['v1','v2','v3'];
  for (const triangle of children(triangles, 'triangle')) {
    for (const key of order) {
      const index = number(triangle, key);
      valid(Number.isInteger(index) && index >= 0 && index < count);
      indices[i++] = index;
    }
  }
  valid(i === indices.length);
  return { positions, indices };
}

export async function read3MF(file, signal) {
  signal?.throwIfAborted();
  if (file.size > 64 * MiB) throw Error('limit');
  const zip = await (await lib.jszip()).loadAsync(file);
  if (Object.keys(zip.files).length > 10000) throw Error('limit');
  const files = new Map();
  for (const entry of zip.file(/\.model$/i)) {
    const key = entry.name.replace(/^\//, '').toLowerCase();
    valid(!files.has(key));
    files.set(key, entry);
  }
  const rels = zip.file('_rels/.rels');
  let root;
  if (rels) {
    for (const relation of children(await xml(rels, MiB, signal), 'Relationship')) {
      if (!/\/3dmodel$/i.test(relation.getAttribute('Type'))) continue;
      valid(relation.getAttribute('TargetMode') !== 'External');
      root = resolvePart(files, '', relation.getAttribute('Target'));
      break;
    }
  }
  root ??= files.get('3d/3dmodel.model') ?? (files.size === 1 && files.values().next().value);
  valid(root);
  let remaining = 64 * MiB, visits = 0;
  const cache = new Map(), active = new Set(), results = [];
  const budget = { vertices:3000000, faces:1000000 };
  if (files.size > 1) results.multi = true;
  async function load(entry) {
    if (cache.has(entry)) return cache.get(entry);
    if (cache.size >= 512) throw Error('limit');
    const doc = await xml(entry, remaining, signal);
    remaining -= entry._data.uncompressedSize;
    const mm = units[doc.getAttribute('unit') || 'millimeter'];
    valid(doc.localName === 'model' && Number.isFinite(mm));
    const objects = new Map();
    for (const object of children(child(doc, 'resources'), 'object')) {
      const id = object.getAttribute('id');
      valid(id && !objects.has(id));
      objects.set(id, object);
    }
    const part = { entry, mm, objects, build:child(doc, 'build') };
    cache.set(entry, part);
    return part;
  }
  async function visit(parent, item, matrix) {
    signal?.throwIfAborted();
    if (++visits > 20000 || active.size >= 32) throw Error('limit');
    const path = [...item.attributes].find(attr => attr.localName === 'path')?.value;
    const part = path ? await load(resolvePart(files, parent.entry.name, path)) : parent;
    const object = part.objects.get(item.getAttribute('objectid'));
    valid(object && !active.has(object));
    active.add(object);
    const raw = item.getAttribute('transform');
    if (raw != null) {
      const m = raw.trim().split(/\s+/).map(Number);
      valid(m.length === 12 && m.every(Number.isFinite));
      // 3MF stores a row-vector 4×3 transform. Convert only the translation
      // from the parent part's units, and apply child transforms first.
      const local = new Matrix4().set(
        m[0],m[3],m[6],m[9] * parent.mm,
        m[1],m[4],m[7],m[10] * parent.mm,
        m[2],m[5],m[8],m[11] * parent.mm,
        0,0,0,1);
      matrix = matrix.clone().multiply(local);
    }
    const mesh = child(object, 'mesh');
    if (mesh) results.push(readMesh(mesh, matrix, part.mm, budget));
    else {
      const components = child(object, 'components');
      valid(child(components, 'component'));
      for (const component of children(components, 'component')) await visit(part, component, matrix);
    }
    active.delete(object);
  }
  const part = await load(root);
  for (const item of children(part.build, 'item')) await visit(part, item, new Matrix4());
  valid(results.length);
  return results;
}
