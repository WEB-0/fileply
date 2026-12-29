import { lib } from '../js/core/libs.js';
import { decodeInWorker } from './decode-worker.js';
import { Group } from './three.js';

const MiB = 1024 ** 2;

// Check both the ZIP directory and the actual bytes emitted by the inflater.
function extract(entry, budget, signal) {
  signal?.throwIfAborted();
  if (!entry || entry.dir) throw Error('invalid');
  const size = entry._data.uncompressedSize;
  if (!Number.isSafeInteger(size) || size < 0 || size > budget) throw Error('limit');
  return new Promise((resolve, reject) => {
    const stream = entry.internalStream('uint8array');
    const chunks = [];
    let total = 0;
    stream.on('data', chunk => {
      total += chunk.length;
      if (total > size || signal?.aborted) {
        stream.pause();
        reject(signal?.reason || Error('limit'));
      } else chunks.push(chunk);
    });
    stream.on('error', reject).on('end', () => resolve(new Blob(chunks))).resume();
  });
}

async function documentXML(entry, signal) {
  const text = await (await extract(entry, 8 * MiB, signal)).text();
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error('invalid');
  const xml = new DOMParser().parseFromString(text, 'application/xml');
  if (xml.documentElement.localName !== 'Document' || xml.querySelector('parsererror')) throw Error('invalid');
  return xml;
}

const property = (node, name) => node?.querySelector(`Properties > Property[name="${name}"]`)?.firstElementChild;
const hidden = node => /^(false|0)$/i.test(property(node, 'Visibility')?.getAttribute('value'));

function placement(node) {
  const transform = new Group();
  const p = property(node, 'Placement');
  if (p) {
    const number = key => Number(p.getAttribute(key) ?? (key === 'Q3' ? 1 : 0));
    transform.position.fromArray(['Px', 'Py', 'Pz'].map(number));
    transform.quaternion.fromArray(['Q0', 'Q1', 'Q2', 'Q3'].map(number)).normalize();
    transform.updateMatrix();
    if (!transform.matrix.elements.every(Number.isFinite)) throw Error('invalid');
  }
  return transform.matrix;
}

// FreeCAD also writes the feature's Placement as the BREP root location.
// When applying the XML placement, leave all internal locations intact and
// reset just the final root reference so OCCT doesn't apply it a second time.
async function localShape(blob, matrix) {
  if (matrix.equals(new Group().matrix)) return blob;
  const tail = await blob.slice(-80).text();
  const match = /[\r\n][+-]\d+\s+([1-9]\d*\s*)$/.exec(tail);
  return match ? new Blob([blob.slice(0, -match[1].length), '0\n']) : blob;
}

function visibleParts(doc, gui) {
  const views = new Map();
  for (const view of gui?.querySelectorAll('ViewProvider') || []) views.set(view.getAttribute('name'), view);
  const objects = new Map(), parents = new Map();
  for (const object of doc.querySelectorAll('ObjectData > Object')) {
    const name = object.getAttribute('name');
    const view = views.get(name);
    const shape = property(object, 'Shape')?.getAttribute('file');
    const packed = property(view, 'ShapeColor')?.getAttribute('value');
    const color = packed && [24, 16, 8].map(shift => ((packed >>> shift & 255) / 255) ** 2.2);
    objects.set(name, { object, shape, color, hidden: hidden(object) || hidden(view) });
    for (const child of property(object, 'Group')?.querySelectorAll('Link') || [])
      parents.set(child.getAttribute('value'), name);
  }
  const parts = [];
  for (const [name, part] of objects) {
    if (part.hidden || !part.shape || !/\.(brp|brep)$/i.test(part.shape)) continue;
    const local = placement(part.object), matrix = local.clone();
    let parent = objects.get(parents.get(name)), depth = 0;
    // A body's cached final shape supersedes its intermediate features.
    while (parent && !parent.hidden && !parent.shape) {
      if (++depth > 64) throw Error('invalid');
      matrix.premultiply(placement(parent.object));
      parent = objects.get(parents.get(parent.object.getAttribute('name')));
    }
    if (!parent) parts.push({ ...part, local, matrix: matrix.elements });
  }
  return parts;
}

// Read only the saved, visible solids. Never evaluate macros, recompute the
// feature history or resolve external dependencies from document properties.
export async function readFreeCAD(file, signal) {
  signal?.throwIfAborted();
  const zip = await (await lib.jszip()).loadAsync(file);
  if (Object.keys(zip.files).length > 10000) throw Error('limit');
  const doc = await documentXML(zip.file('Document.xml'), signal);
  const gui = zip.file('GuiDocument.xml');
  const parts = visibleParts(doc, gui && await documentXML(gui, signal));
  if (!parts.length) throw Error('invalid');
  if (parts.length > 512) throw Error('limit');
  const shapes = [];
  let budget = 64 * MiB;
  for (const { shape, color, local, matrix } of parts) {
    const data = await extract(zip.file(shape), budget, signal);
    budget -= data.size;
    shapes.push({ file: await localShape(data, local), matrix, color });
  }
  const { meshes } = await decodeInWorker(new URL('./cad-worker.js', import.meta.url), {ext:'brep', shapes}, signal);
  return meshes;
}
