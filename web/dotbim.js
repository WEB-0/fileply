import { BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, MeshStandardMaterial } from './three.js';

const valid = condition => { if (!condition) throw Error('invalid'); };
const coordinate = n => Number.isFinite(n) && Math.abs(n) < 1e30;
const byte = n => Number.isInteger(n) && n >= 0 && n <= 255;
const rgb = (r, g, b) => (r << 16) | (g << 8) | b;

// An indexed vertex can belong to differently colored triangles. Expand only
// the placements with face colors, keeping the reusable source mesh intact.
function paintFaces(geometry, material, colors) {
  valid(colors.length === geometry.index.count / 3 * 4 && colors.every(byte));
  const expanded = geometry.toNonIndexed();
  const rgba = new Float32Array(colors.length * 3);
  const linear = material.color.clone();
  for (let i = 0; i < colors.length; i += 4) {
    linear.setHex(rgb(colors[i], colors[i + 1], colors[i + 2]));
    const alpha = colors[i + 3] / 255;
    if (alpha < 1) material.transparent = true;
    for (let j = i * 3; j < i * 3 + 12; j += 4) {
      linear.toArray(rgba, j);
      rgba[j + 3] = alpha;
    }
  }
  expanded.setAttribute('color', new BufferAttribute(rgba, 4));
  material.vertexColors = true;
  return expanded;
}

// dotbim keeps triangles in local meters. Apply each element's quaternion
// before its translation, leaving source axes intact for the dimension readout.
export function readDotBim(json) {
  const { meshes, elements } = json ?? {};
  valid(Array.isArray(meshes) && meshes.length && Array.isArray(elements) && elements.length);
  if (meshes.length > 10000 || elements.length > 10000) throw Error('limit');
  const sources = new Map();
  let vertices = 0, triangles = 0;
  for (const source of meshes) {
    const { mesh_id, coordinates, indices } = source ?? {};
    valid(Number.isSafeInteger(mesh_id) && mesh_id >= 0 && !sources.has(mesh_id));
    valid(Array.isArray(coordinates) && coordinates.length >= 9 && coordinates.length % 3 === 0);
    valid(Array.isArray(indices) && indices.length && indices.length % 3 === 0);
    vertices += coordinates.length / 3;
    triangles += indices.length / 3;
    if (vertices > 3000000 || triangles > 1000000) throw Error('limit');
    valid(coordinates.every(coordinate));
    valid(indices.every(i => Number.isInteger(i) && i >= 0 && i < coordinates.length / 3));
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(Float32Array.from(coordinates), 3));
    geometry.setIndex(indices);
    sources.set(mesh_id, geometry);
  }

  // A small file can place the same mesh many times. Count rendered geometry
  // before allocating any per-face attributes for each placement.
  vertices = triangles = 0;
  const group = new Group();
  for (const element of elements) {
    const { mesh_id, face_colors, color, vector, rotation, type, info } = element ?? {};
    let geometry = sources.get(mesh_id);
    valid(geometry && (face_colors == null || Array.isArray(face_colors)));
    vertices += face_colors?.length ? geometry.index.count : geometry.attributes.position.count;
    triangles += geometry.index.count / 3;
    if (vertices > 3000000 || triangles > 1000000) throw Error('limit');
    const material = new MeshStandardMaterial({ side:DoubleSide, flatShading:true });
    if (face_colors?.length) {
      geometry = paintFaces(geometry, material, face_colors);
    } else if (color != null) {
      const { r, g, b, a = 255 } = color;
      valid([r, g, b, a].every(byte));
      material.color.setHex(rgb(r, g, b));
      material.opacity = a / 255;
      material.transparent = a < 255;
    } else material.color.setHex(0x8ba9c8);
    const part = new Mesh(geometry, material);
    const name = info?.Name || type;
    if (typeof name === 'string') part.name = name;
    if (vector != null) {
      const { x, y, z } = vector;
      valid([x, y, z].every(coordinate));
      part.position.set(x, y, z);
    }
    if (rotation != null) {
      const { qx, qy, qz, qw } = rotation;
      valid([qx, qy, qz, qw].every(coordinate));
      part.quaternion.set(qx, qy, qz, qw);
      valid(part.quaternion.lengthSq() > 0);
      part.quaternion.normalize();
    }
    group.add(part);
  }
  return group;
}
