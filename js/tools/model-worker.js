const npm = 'https://cdn.jsdelivr.net/npm/';
const three = npm + 'three@0.180.0/examples/jsm/loaders/';

async function read(file, ext) {
  const buffer = await file.arrayBuffer();
  const geometries = [];
  function mesh(g) {
    geometries.push({ positions: g.getAttribute('position').array, indices: g.getIndex()?.array });
  }
  if (ext === 'obj') {
    const { OBJLoader } = await import(three + 'OBJLoader.js/+esm');
    const group = new OBJLoader().parse(new TextDecoder().decode(buffer));
    group.traverse(o => { if (o.isMesh) mesh(o.geometry); });
  } else if (ext === 'stl' || ext === 'ply') {
    const type = ext.toUpperCase() + 'Loader';
    const mod = await import(three + type + '.js/+esm');
    mesh(new mod[type]().parse(buffer));
  } else {
    const base = npm + 'occt-import-js@0.0.23/dist/';
    importScripts(base + 'occt-import-js.js');
    const api = await self.occtimportjs({ locateFile: name => base + name });
    const method = { stp: 'Step', step: 'Step', iges: 'Iges', igs: 'Iges', brep: 'Brep' }[ext];
    const result = api['Read' + method + 'File'](new Uint8Array(buffer), null);
    if (!result.success) throw Error();
    for (const m of result.meshes) geometries.push({ positions: m.attributes.position.array, indices: m.index.array });
  }
  return geometries;
}

// Index by the exact coordinates. A shared edge must refer to the same vertices
// even when the source (especially binary STL) repeats them for each facet.
function surface(meshes) {
  const points = [], faces = [], seen = new Map();
  for (const { positions, indices } of meshes) {
    const length = indices?.length ?? positions.length / 3;
    if (length % 3 || length > 3000000) throw Error();
    for (let j = 0; j < length; j += 3) {
      const face = [];
      for (let k = j; k < j + 3; k++) {
        const i = (indices ? indices[k] : k) * 3;
        const point = [positions[i], positions[i + 1], positions[i + 2]];
        if (!point.every(x => Number.isFinite(x) && Math.abs(x) < 1e30)) throw Error();
        const key = point.join(' ');
        if (!seen.has(key)) { seen.set(key, points.length); points.push(point); }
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
    const [a, b, c] = face.map(i => points[i]);
    const [x, y, z] = b.map((v, i) => v - a[i]);
    const [u, v, w] = c.map((n, i) => n - a[i]);
    const cross = [y*w-z*v, z*u-x*w, x*v-y*u];
    const scale = Math.hypot(...cross) || 1;
    for (const n of [...cross.map(t => t / scale), ...a, ...b, ...c]) {
      view.setFloat32(offset, n, true);
      offset += 4;
    }
    offset += 2;
  }
  return new Blob([view], { type: 'model/stl' });
}

function write({ points, faces }, format) {
  if (format === 'stl') return stl(points, faces);
  const obj = format === 'obj';
  const lines = obj ? [] : ['ply', 'format ascii 1.0', 'element vertex ' + points.length,
    'property float x', 'property float y', 'property float z', 'element face ' + faces.length,
    'property list uchar int vertex_indices', 'end_header'];
  for (const point of points) lines.push((obj ? 'v ' : '') + point.join(' '));
  for (const face of faces) lines.push(obj ? 'f ' + face.map(i => i + 1).join(' ') : '3 ' + face.join(' '));
  return new Blob([lines.join('\n'), '\n']);
}

self.onmessage = async ({ data }) => {
  try {
    const result = surface(await read(data.file, data.ext));
    self.postMessage({ blob: write(result, data.format), count: result.faces.length });
  } catch {
    self.postMessage({ error: ['모델의 면을 읽지 못했습니다. 파일과 인터넷 연결을 확인하세요.',
      'Could not read the model surface. Check the file and your connection.'] });
  }
};
