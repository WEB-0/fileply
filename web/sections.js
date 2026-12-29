import { eachTriangle } from './geometry.js';

// Match endpoints even for non-indexed meshes. A cell can contain at most
// one vertex, so looking for a match in neighbouring cells is constant time.
const maxNodes = 131072;
const maxEdges = 180000;

function trace(nodes) {
  const paths = [];
  let closed = 0;
  function walk(start, edge) {
    const path = [start.xy];
    let node = start;
    while (!edge.used) {
      edge.used = true;
      node = edge.a === node ? edge.b : edge.a;
      path.push(node.xy);
      if (node === start || node.links.length !== 2) break;
      edge = node.links[0] === edge ? node.links[1] : node.links[0];
    }
    // Drop redundant vertices where the cut crossed flat-face diagonals.
    const loop = node === start;
    if (loop) path.pop();
    const corners = path.filter(([x,y], i) => {
      if (!loop && (i === 0 || i === path.length - 1)) return true;
      const [u,v] = path[i - 1] ?? path.at(-1);
      const [s,t] = path[i + 1] ?? path[0];
      const dot = (x-u)*(s-x) + (y-v)*(t-y);
      return dot <= 0 || Math.abs((x-u)*(t-y) - (y-v)*(s-x)) > 1e-9 * dot;
    });
    if (loop) {
      corners.push(corners[0]);
      closed++;
    }
    paths.push(corners);
  }
  // Stop at branches instead of connecting unrelated cuts. All edges left
  // after the first pass belong to rings, including interior holes.
  for (const node of nodes) {
    if (node.links.length !== 2) for (const edge of node.links) if (!edge.used) walk(node, edge);
  }
  for (const node of nodes) {
    if (node.links.length === 2 && !node.links[0].used) walk(node, node.links[0]);
  }
  return { paths, closed };
}

// Cuts use source axes, independent of the viewer's orbit and Y/Z-up rotation.
// Paths retain the original projected origin in mm. Only the 3D overlay uses
// the same centring and normalisation as the display geometry.
export function sectionAt(info, axis, fraction) {
  const { center, size, scale, mm } = info;
  if (!['x','y','z'].includes(axis) || !Number.isFinite(fraction) || fraction < 0 || fraction > 1 ||
      !(mm > 0 && Number.isFinite(mm))) throw Error('invalid');
  const [u,v] = ['x','y','z'].filter(key => key !== axis);
  const offset = size[axis] * (fraction - .5);
  const plane = center[axis] + offset;
  const tolerance = k => Math.max(size[k] * 1e-8, Math.abs(center[k]) * Number.EPSILON * 8, Number.EPSILON);
  const du = tolerance(u), dv = tolerance(v), eps = tolerance(axis);
  const cells = new Map(), nodes = [], edges = new Map(), faces = new Set();
  function vertex(x, y) {
    const ix = Math.floor((x - center[u]) / du), iy = Math.floor((y - center[v]) / dv);
    for (let i = ix - 1; i <= ix + 1; i++) {
      for (let j = iy - 1; j <= iy + 1; j++) {
        const near = cells.get(i + ',' + j);
        if (near && Math.abs(x - near.x) <= du && Math.abs(y - near.y) <= dv) return near;
      }
    }
    if (nodes.length >= maxNodes) throw Error('limit');
    const node = { id:nodes.length, x, y, xy:[x * mm, y * mm], links:[] };
    nodes.push(node);
    cells.set(ix + ',' + iy, node);
    return node;
  }
  function connect(a, b, flat = false) {
    if (a === b) return;
    const key = Math.min(a.id, b.id) * maxNodes + Math.max(a.id, b.id);
    let edge = edges.get(key);
    if (!edge) {
      if (edges.size >= maxEdges) throw Error('limit');
      edge = { a, b, flats:0, cut:false, used:false };
      edges.set(key, edge);
    }
    if (flat) edge.flats++;
    else edge.cut = true;
  }
  const hits = [];
  function intersect(a, b, da, db) {
    if (da === 0) hits.push(vertex(a[u], a[v]));
    else if (da * db < 0) {
      const t = da / (da - db);
      hits.push(vertex(a[u] + (b[u] - a[u]) * t, a[v] + (b[v] - a[v]) * t));
    }
  }
  const distance = n => Math.abs(n - plane) <= eps ? 0 : n - plane;
  eachTriangle(info, (a, b, c) => {
    const da = distance(a[axis]), db = distance(b[axis]), dc = distance(c[axis]);
    if (Math.min(da,db,dc) > 0 || Math.max(da,db,dc) < 0) return;
    hits.length = 0;
    intersect(a, b, da, db);
    intersect(b, c, db, dc);
    intersect(c, a, dc, da);
    if (hits.length === 2) connect(hits[0], hits[1]);
    if (hits.length === 3) {
      // Coplanar triangles contribute only their outer boundary. Ignore
      // duplicated faces before counting incidences on their shared edges.
      const [p,q,r] = hits.sort((a,b) => a.id - b.id);
      if (p === q || q === r) return;
      const id = (p.id * maxNodes + q.id) * maxNodes + r.id;
      if (faces.has(id)) return;
      faces.add(id);
      connect(p, q, true);
      connect(q, r, true);
      connect(r, p, true);
    }
  });
  for (const edge of edges.values()) {
    if (!edge.cut && edge.flats !== 1) continue;
    edge.a.links.push(edge);
    edge.b.links.push(edge);
  }
  const { paths, closed } = trace(nodes);
  const count = paths.reduce((n, path) => n + path.length - 1, 0);
  const positions = new Float32Array(count * 6);
  const xyz = { [axis]:offset * scale };
  let cursor = 0;
  function append([x,y]) {
    xyz[u] = (x / mm - center[u]) * scale;
    xyz[v] = (y / mm - center[v]) * scale;
    positions[cursor++] = xyz.x;
    positions[cursor++] = xyz.y;
    positions[cursor++] = xyz.z;
  }
  for (const path of paths) {
    for (let i = 1; i < path.length; i++) {
      append(path[i-1]);
      append(path[i]);
    }
  }
  return { positions, paths, closed };
}

function bounds(paths) {
  if (!paths.length) throw Error('invalid');
  let left = Infinity, right = -Infinity, top = -Infinity, bottom = Infinity;
  for (const path of paths) for (const [x,y] of path) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.max(top, y);
    bottom = Math.min(bottom, y);
  }
  if (![left,right,top,bottom].every(Number.isFinite)) throw Error('invalid');
  return { left, right, top, bottom };
}

const isLoop = path => path[0][0] === path.at(-1)[0] && path[0][1] === path.at(-1)[1];
const number = n => Number(n.toPrecision(15));

export function sectionDXF({ paths }) {
  const { left, bottom, right, top } = bounds(paths);
  const chunks = [];
  const write = (...pairs) => chunks.push(pairs.join('\r\n') + '\r\n');
  const handle = i => (256 + i).toString(16).toUpperCase();
  write(0,'SECTION', 2,'HEADER', 9,'$ACADVER', 1,'AC1015', 9,'$INSUNITS', 70,4,
    9,'$MEASUREMENT', 70,1, 9,'$HANDSEED', 5,handle(paths.length),
    9,'$EXTMIN', 10,left, 20,bottom, 30,0, 9,'$EXTMAX', 10,right, 20,top, 30,0, 0,'ENDSEC');
  // Supply the layer and model-space owner explicitly. Readers that convert
  // DXF to DWG need these records even when the drawing has only one layer.
  write(0,'SECTION', 2,'TABLES');
  function table(name, id, n) {
    write(0,'TABLE', 2,name, 5,id, 330,0, 100,'AcDbSymbolTable', 70,n);
  }
  table('LTYPE', '1', 1);
  write(0,'LTYPE', 5,'2', 330,'1', 100,'AcDbSymbolTableRecord', 100,'AcDbLinetypeTableRecord',
    2,'CONTINUOUS', 70,0, 3,'Solid line', 72,65, 73,0, 40,0, 0,'ENDTAB');
  table('LAYER', '3', 1);
  write(0,'LAYER', 5,'4', 330,'3', 100,'AcDbSymbolTableRecord', 100,'AcDbLayerTableRecord',
    2,'0', 70,0, 62,7, 6,'CONTINUOUS', 0,'ENDTAB');
  table('BLOCK_RECORD', '5', 2);
  const spaces = [['*Model_Space','1F','20','21'], ['*Paper_Space','1B','1C','1D']];
  for (const [name, id] of spaces) {
    write(0,'BLOCK_RECORD', 5,id, 330,'5', 100,'AcDbSymbolTableRecord', 100,'AcDbBlockTableRecord', 2,name);
  }
  write(0,'ENDTAB', 0,'ENDSEC', 0,'SECTION', 2,'BLOCKS');
  for (const [name, id, begin, end] of spaces) {
    write(0,'BLOCK', 5,begin, 330,id, 100,'AcDbEntity', 8,'0', 100,'AcDbBlockBegin',
      2,name, 70,0, 10,0, 20,0, 30,0, 3,name, 1,'',
      0,'ENDBLK', 5,end, 330,id, 100,'AcDbEntity', 8,'0', 100,'AcDbBlockEnd');
  }
  write(0,'ENDSEC');
  write(0,'SECTION', 2,'ENTITIES');
  paths.forEach((path, i) => {
    const closed = isLoop(path);
    const n = path.length - Number(closed);
    write(0,'LWPOLYLINE', 5,handle(i), 330,spaces[0][1], 100,'AcDbEntity', 8,'0', 100,'AcDbPolyline', 90,n, 70,Number(closed));
    for (let j = 0; j < n; j++) write(10,number(path[j][0]), 20,number(path[j][1]));
  });
  write(0,'ENDSEC', 0,'EOF');
  return new Blob([chunks.join('')], { type:'application/dxf' });
}

export function sectionSVG({ paths }) {
  const { left, bottom, right, top } = bounds(paths);
  // SVG is Y-down. Move the origin to the top left without mirroring the
  // section. A purely horizontal/vertical cut still needs a valid viewport.
  const w = number(right - left) || .1, h = number(top - bottom) || .1;
  const dx = right === left ? w / 2 : 0, dy = top === bottom ? h / 2 : 0;
  const chunks = [`<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}" fill="none" stroke="#ff0000" stroke-width="0.1">\n`];
  for (const path of paths) {
    const closed = isLoop(path);
    const coords = [];
    for (let i = 0; i < path.length - Number(closed); i++) {
      const [x,y] = path[i];
      coords.push(number(x - left + dx) + ' ' + number(top - y + dy));
    }
    chunks.push('<path d="M' + coords.join('L') + (closed ? 'Z' : '') + '"/>\n');
  }
  chunks.push('</svg>');
  return new Blob([chunks.join('')], { type:'image/svg+xml' });
}
