import { decodeInWorker } from './decode-worker.js';
import {
  BufferAttribute, BufferGeometry, DoubleSide, Group, Line, LineBasicMaterial,
  Mesh, MeshStandardMaterial, Points, PointsMaterial,
} from './three.js';

function shape({ positions, indices, normals, colors, color, line }) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  if (colors) geometry.setAttribute('color', new BufferAttribute(colors, 3));
  const options = { vertexColors: !!colors, color: colors ? 0xffffff : color };
  if (line) return new Line(geometry, new LineBasicMaterial(options));
  if (!indices) return new Points(geometry, new PointsMaterial(options));
  geometry.setIndex(new BufferAttribute(indices, 1));
  if (normals) geometry.setAttribute('normal', new BufferAttribute(normals, 3));
  else geometry.computeVertexNormals();
  return new Mesh(geometry, new MeshStandardMaterial({ ...options, side: DoubleSide }));
}

export async function readRhino(file, signal) {
  signal?.throwIfAborted();
  if (file.size > 64 * 1024 ** 2) throw Error('limit');
  if (await file.slice(0, 23).text() !== '3D Geometry File Format') throw Error('invalid');
  const result = await decodeInWorker(new URL('./rhino-worker.js', import.meta.url), {file}, signal);
  const group = new Group();
  group.scale.setScalar(result.mm ?? 1);
  group.userData.assumed = result.mm == null;
  const objects = result.parts.map(shape);
  for (const { index, matrix } of result.placements) {
    const object = matrix ? objects[index].clone() : objects[index];
    if (matrix) {
      object.matrix.set(...matrix);
      object.matrixAutoUpdate = false;
    }
    group.add(object);
  }
  return group;
}
