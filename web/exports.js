import { BufferGeometry, Group, Vector3 } from './three.js';
import { eachTriangle } from './geometry.js';

// Export from the original hierarchy. The viewer's centering, clipping, grid
// and measurement objects belong to the display, not the design.
async function blender({ model, mm, zUp }) {
  const { GLTFExporter, cloneModel } = await import('./gltf-exporter.js');
  const root = new Group(), materials = new Map(), geometries = new Map();
  root.scale.setScalar(mm / 1000);
  if (zUp) root.rotation.x = -Math.PI / 2;
  root.add(cloneModel(model));
  function material(source) {
    if (!materials.has(source)) {
      const copy = source.clone();
      copy.wireframe = false;
      copy.clippingPlanes = null;
      copy.userData = {};
      materials.set(source, copy);
    }
    return materials.get(source);
  }
  root.traverse(node => {
    node.userData = {};
    const g = node.geometry;
    if (!g) return;
    // GLTFExporter can temporarily replace indices and normals. Isolate the
    // attribute tables while sharing the underlying vertex buffers.
    if (!geometries.has(g)) {
      const copy = new BufferGeometry();
      copy.attributes = { ...g.attributes };
      copy.index = g.index;
      copy.groups = g.groups;
      copy.morphAttributes = g.morphAttributes;
      copy.morphTargetsRelative = g.morphTargetsRelative;
      geometries.set(g, copy);
    }
    node.geometry = geometries.get(g);
    node.material = Array.isArray(node.material) ? node.material.map(material) : material(node.material);
  });
  const data = await new GLTFExporter().parseAsync(root, { binary:true, maxTextureSize:4096 });
  return new Blob([data], { type:'model/gltf-binary' });
}

// Both printer formats use the same right-handed Z-up coordinates. Check
// degeneracy after conversion to binary STL precision so the report agrees
// with the actual file even at extreme scales.
function printFaces(info, visit) {
  const { mm, zUp, plate } = info;
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  const normal = new Vector3(), edge = new Vector3();
  function convert(out, p) {
    out.copy(p);
    if (plate) out.sub(plate.origin);
    out.set(Math.fround(out.x * mm + (plate?.x ?? 0)),
      Math.fround((zUp ? out.y : -out.z) * mm + (plate?.y ?? 0)),
      Math.fround((zUp ? out.z : out.y) * mm));
    if (!Number.isFinite(out.lengthSq())) throw Error('invalid');
  }
  let degenerate = 0;
  eachTriangle(info, (u, v, w) => {
    convert(a, u);
    convert(b, v);
    convert(c, w);
    normal.subVectors(b, a).cross(edge.subVectors(c, a));
    if (normal.lengthSq() === 0) degenerate++;
    else visit(a, b, c, normal);
  });
  return degenerate;
}

function stl(info) {
  const data = new DataView(new ArrayBuffer(84 + 50 * info.triangles));
  let offset = 84;
  function vector(p) {
    data.setFloat32(offset, p.x, true);
    data.setFloat32(offset + 4, p.y, true);
    data.setFloat32(offset + 8, p.z, true);
    offset += 12;
  }
  printFaces(info, (a, b, c, normal) => {
    vector(normal.normalize());
    vector(a);
    vector(b);
    vector(c);
    offset += 2;
  });
  if (offset === 84) throw Error('invalid');
  data.setUint32(80, (offset - 84) / 50, true);
  return new Blob([new Uint8Array(data.buffer, 0, offset)], { type:'model/stl' });
}

// STL and some CAD tessellators repeat vertices per face. Use identical
// coordinates across the entire model to recover shared edges.
export function indexedFaces(info, vertex, face) {
  const ids = new Map();
  function index(p) {
    const key = p.x + ' ' + p.y + ' ' + p.z;
    let id = ids.get(key);
    if (id === undefined) {
      id = ids.size;
      ids.set(key, id);
      vertex?.(p);
    }
    return id;
  }
  return printFaces(info, (a, b, c) => face(index(a), index(b), index(c)));
}

// A bounded edge check, not a solid validator. In particular, disconnected
// shells, overlaps and self-intersections require separate inspection.
export function checkPrint(info) {
  if (!info.triangles || info.triangles > 150000) return null;
  const edges = new Map(), stride = 3 * info.triangles;
  function edge(a, b) {
    const key = Math.min(a, b) * stride + Math.max(a, b);
    const orientation = a < b ? 1 : -1;
    const state = edges.get(key);
    // ±1 one face, 0 paired, 2 paired in the same direction, 3 more than two.
    if (state === undefined) edges.set(key, orientation);
    else if (Math.abs(state) === 1) edges.set(key, state === orientation ? 2 : 0);
    else edges.set(key, 3);
  }
  const degenerate = indexedFaces(info, null, (a, b, c) => {
    edge(a, b);
    edge(b, c);
    edge(c, a);
  });
  let open = 0, nonManifold = 0, flipped = 0;
  for (const state of edges.values()) {
    if (Math.abs(state) === 1) open++;
    if (state === 2) flipped++;
    if (state === 3) nonManifold++;
  }
  return { open, nonManifold, flipped, degenerate };
}

async function threeMF(info) {
  const { zipSync, strToU8 } = await import('./gltf-exporter.js');
  const vertices = [], triangles = [];
  // Match the uncompressed XML budget of the site's 3MF reader. Accumulate
  // in chunks to avoid keeping an object for each XML tag until compression.
  let length = 0;
  function append(list, text) {
    length += text.length;
    if (length > 48 * 1024 ** 2) throw Error('limit');
    if (!list.length || list.at(-1).length > 65536) list.push(text);
    else list[list.length - 1] += text;
  }
  append(vertices, '<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">' +
    '<resources><object id="1" type="model"><mesh><vertices>');
  indexedFaces(info,
    p => append(vertices, `<vertex x="${p.x}" y="${p.y}" z="${p.z}"/>`),
    (a, b, c) => append(triangles, `<triangle v1="${a}" v2="${b}" v3="${c}"/>`));
  if (!triangles.length) throw Error('invalid');
  append(vertices, '</vertices><triangles>');
  append(triangles, '</triangles></mesh></object></resources><build><item objectid="1"/></build></model>');
  const data = zipSync({
    '[Content_Types].xml': strToU8(
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'),
    '_rels/.rels': strToU8(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Target="/3D/3dmodel.model" Id="rel1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'),
    '3D/3dmodel.model': strToU8(vertices.concat(triangles).join('')),
  }, { level:4 });
  return new Blob([data], { type:'model/3mf' });
}

export async function exportModel(info, format) {
  if (!Number.isFinite(info.mm) || info.mm <= 0) throw Error('invalid');
  if (format === 'glb') return blender(info);
  if (!info.triangles) throw Error('invalid');
  if (format === 'stl') return stl(info);
  if (format === '3mf') return threeMF(info);
  throw Error('invalid');
}
