const npm = 'https://cdn.jsdelivr.net/npm/';
const three = npm + 'three@0.180.0/examples/jsm/loaders/';

async function read(file, ext) {
  const buffer = await file.arrayBuffer();
  if (ext === 'glb') return readGlb(buffer);
  const geometries = [];
  function mesh(g) {
    geometries.push({ positions: g.getAttribute('position').array, indices: g.getIndex()?.array });
  }
  if (ext === 'obj') {
    const { OBJLoader } = await import(three + 'OBJLoader.js/+esm');
    const group = new OBJLoader().parse(new TextDecoder().decode(buffer));
    group.traverse((o) => {
      if (o.isMesh) mesh(o.geometry);
    });
  } else if (ext === 'stl' || ext === 'ply') {
    const type = ext.toUpperCase() + 'Loader';
    const mod = await import(three + type + '.js/+esm');
    mesh(new mod[type]().parse(buffer));
  } else {
    const base = npm + 'occt-import-js@0.0.23/dist/';
    importScripts(base + 'occt-import-js.js');
    const api = await self.occtimportjs({ locateFile: (name) => base + name });
    const method = { stp: 'Step', step: 'Step', iges: 'Iges', igs: 'Iges', brep: 'Brep' }[ext];
    const result = api['Read' + method + 'File'](new Uint8Array(buffer), null);
    if (!result.success) throw Error();
    for (const m of result.meshes)
      geometries.push({ positions: m.attributes.position.array, indices: m.index.array });
  }
  return geometries;
}

// Index by the exact coordinates. A shared edge must refer to the same vertices
// even when the source (especially binary STL) repeats them for each facet.
function surface(meshes) {
  const points = [],
    faces = [],
    seen = new Map();
  for (const { positions, indices } of meshes) {
    const length = indices?.length ?? positions.length / 3;
    if (length % 3 || length > 3000000) throw Error();
    for (let j = 0; j < length; j += 3) {
      const face = [];
      for (let k = j; k < j + 3; k++) {
        const i = (indices ? indices[k] : k) * 3;
        const point = [positions[i], positions[i + 1], positions[i + 2]];
        if (!point.every((x) => Number.isFinite(x) && Math.abs(x) < 1e30)) throw Error();
        const key = point.join(' ');
        if (!seen.has(key)) {
          seen.set(key, points.length);
          points.push(point);
        }
        face.push(seen.get(key));
      }
      if (new Set(face).size === 3) faces.push(face);
      if (faces.length > 1000000) throw Error();
    }
  }
  if (!faces.length) throw Error();
  return { points, faces };
}

function stl(points, faces) {
  const view = new DataView(new ArrayBuffer(84 + 50 * faces.length));
  view.setUint32(80, faces.length, true);
  let offset = 84;
  for (const face of faces) {
    const [a, b, c] = face.map((i) => points[i]);
    const [x, y, z] = b.map((v, i) => v - a[i]);
    const [u, v, w] = c.map((n, i) => n - a[i]);
    const cross = [y * w - z * v, z * u - x * w, x * v - y * u];
    const scale = Math.hypot(...cross) || 1;
    for (const n of [...cross.map((t) => t / scale), ...a, ...b, ...c]) {
      view.setFloat32(offset, n, true);
      offset += 4;
    }
    offset += 2;
  }
  return new Blob([view], { type: 'model/stl' });
}

const gltf = npm + '@gltf-transform/core@4.2.1/+esm';
async function readGlb(buffer) {
  const { WebIO } = await import(gltf);
  const io = new WebIO();
  const binary = await io.binaryToJSON(new Uint8Array(buffer));
  const { json } = binary;
  for (const part of [...(json.buffers || []), ...(json.images || [])]) {
    if (part.uri && !part.uri.startsWith('data:') && !part.uri.startsWith('@glb.bin')) throw Error();
  }
  if (json.extensionsRequired?.length || json.skins?.length) throw Error();
  const doc = await io.readJSON(binary);
  const root = doc.getRoot(),
    scene = root.getDefaultScene() || root.listScenes()[0];
  const result = [];
  scene.traverse((node) => {
    const matrix = node.getWorldMatrix();
    for (const primitive of node.getMesh()?.listPrimitives() || []) {
      if (primitive.getMode() !== 4) throw Error();
      const attr = primitive.getAttribute('POSITION');
      const positions = new Float32Array(attr.getCount() * 3);
      for (let i = 0; i < attr.getCount(); i++) {
        const [x, y, z] = attr.getElement(i, []);
        for (let j = 0; j < 3; j++) {
          positions[i * 3 + j] = 1000 * (x * matrix[j] + y * matrix[j + 4] + z * matrix[j + 8] + matrix[j + 12]);
        }
      }
      // Reflecting a node changes winding. Keep outward normals outward.
      const det = matrix[0] * (matrix[5]*matrix[10]-matrix[6]*matrix[9])
        - matrix[4] * (matrix[1]*matrix[10]-matrix[2]*matrix[9])
        + matrix[8] * (matrix[1]*matrix[6]-matrix[2]*matrix[5]);
      let indices = primitive.getIndices()?.getArray();
      if (det < 0) {
        indices = indices?.slice() || Uint32Array.from({length:attr.getCount()}, (_,i)=>i);
        for (let i=0; i<indices.length; i+=3) [indices[i+1],indices[i+2]]=[indices[i+2],indices[i+1]];
      }
      result.push({ positions, indices });
    }
  });
  return result;
}

async function glb(points, faces) {
  const { Document, WebIO } = await import(gltf);
  const doc = new Document(),
    buffer = doc.createBuffer();
  const coords = Float32Array.from(points.flat(), (n) => n / 1000);
  const positions = doc.createAccessor().setBuffer(buffer).setType('VEC3').setArray(coords);
  const indices = doc
    .createAccessor()
    .setBuffer(buffer)
    .setType('SCALAR')
    .setArray(Uint32Array.from(faces.flat()));
  const part = doc.createPrimitive().setAttribute('POSITION', positions).setIndices(indices);
  doc.createScene().addChild(doc.createNode().setMesh(doc.createMesh().addPrimitive(part)));
  return new Blob([await new WebIO().writeBinary(doc)], { type: 'model/gltf-binary' });
}

async function threeMF(points, faces) {
  const { zipSync, strToU8 } = await import(npm + 'fflate@0.8.2/+esm');
  const model =
    '<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">' +
    '<resources><object id="1" type="model"><mesh><vertices>' +
    points.map(([x, y, z]) => '<vertex x="' + x + '" y="' + y + '" z="' + z + '"/>').join('') +
    '</vertices><triangles>' +
    faces.map(([a, b, c]) => '<triangle v1="' + a + '" v2="' + b + '" v3="' + c + '"/>').join('') +
    '</triangles></mesh></object></resources><build><item objectid="1"/></build></model>';
  const data = zipSync({
    '[Content_Types].xml': strToU8(
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>',
    ),
    '_rels/.rels': strToU8(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Target="/3D/3dmodel.model" Id="rel1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
    ),
    '3D/3dmodel.model': strToU8(model),
  });
  return new Blob([data], { type: 'model/3mf' });
}

async function write({ points, faces }, format) {
  if (format === 'glb') return glb(points, faces);
  if (format === '3mf') return threeMF(points, faces);
  if (format === 'stl') return stl(points, faces);
  const obj = format === 'obj';
  const lines = obj
    ? []
    : [
        'ply',
        'format ascii 1.0',
        'element vertex ' + points.length,
        'property float x',
        'property float y',
        'property float z',
        'element face ' + faces.length,
        'property list uchar int vertex_indices',
        'end_header',
      ];
  for (const point of points) lines.push((obj ? 'v ' : '') + point.join(' '));
  for (const face of faces) lines.push(obj ? 'f ' + face.map((i) => i + 1).join(' ') : '3 ' + face.join(' '));
  return new Blob([lines.join('\n'), '\n']);
}

self.onmessage = async ({ data }) => {
  try {
    const result = surface(data.meshes || (await read(data.file, data.ext)));
    self.postMessage({ blob: await write(result, data.format), count: result.faces.length });
  } catch {
    self.postMessage({
      error: [
        '모델의 면을 읽지 못했습니다. 파일과 인터넷 연결을 확인하세요.',
        'Could not read the model surface. Check the file and your connection.',
      ],
    });
  }
};
