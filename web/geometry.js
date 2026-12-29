import { Matrix4, Vector3 } from './three.js';

// Compose the source transforms up to the display group. Avoid undoing its
// normalization with an inverse, which can leave a small nonzero plate offset.
export function eachTriangle(info, visit) {
  const { group, model } = info;
  group.updateWorldMatrix(true, true);
  const toSource = new Matrix4();
  const local = new Matrix4(), transform = new Matrix4();
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  model.traverseVisible(mesh => {
    if (!mesh.isMesh) return;
    toSource.identity();
    for (let part = mesh; part && part !== group; part = part.parent) toSource.premultiply(part.matrix);
    const { index, attributes, drawRange } = mesh.geometry;
    const start = drawRange.start;
    const end = Math.min(index?.count ?? attributes.position.count, start + drawRange.count);
    const copies = mesh.isInstancedMesh ? mesh.count : 1;
    function vertex(i, point) {
      mesh.getVertexPosition(index ? index.getX(i) : i, point);
      point.applyMatrix4(transform);
    }
    for (let i = 0; i < copies; i++) {
      transform.copy(toSource);
      if (mesh.isInstancedMesh) {
        mesh.getMatrixAt(i, local);
        transform.multiply(local);
      }
      const reverse = transform.determinant() < 0;
      for (let j = start; j + 2 < end; j += 3) {
        vertex(j, a);
        vertex(j+1, b);
        vertex(j+2, c);
        if (reverse) visit(a,c,b);
        else visit(a,b,c);
      }
    }
  });
}

export function modelUnits(ext, model) {
  const assumed = ['stl','obj','ply','3ds'].includes(ext) || (ext === '3dm' && !!model.userData.assumed);
  const mm = ['gltf','glb','dae','bim'].includes(ext) ? 1000 : 1;
  const zUp = ['stl','3mf','step','stp','igs','iges','brep','3ds','3dm','bim','fcstd'].includes(ext)
    || (['fbx','dae'].includes(ext) && !!model.userData.zUp);
  return { assumed, mm, zUp };
}

export function sourceAxis(axis, zUp) {
  const dir = new Vector3();
  dir[axis] = 1;
  return zUp ? dir.set(dir.x, dir.z, -dir.y) : dir;
}

export function distanceMM(info, start, end) {
  return start.distanceTo(end) / info.scale * info.mm;
}
