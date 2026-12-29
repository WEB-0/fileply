import { Group, SphereGeometry, Vector3 } from './three.js';
import { BoxGeometry, CapsuleGeometry, ConvexGeometry, cloneModel } from './gltf-exporter.js';
import { eachTriangle } from './geometry.js';

// Always sample the original geometry. A skinned mesh's vertex positions
// depend on the bones' world matrices, so evaluate it outside the viewport's
// rotation and scale without reparenting or updating the live skeleton.
function sourcePoints(info, meters, visit) {
  let skinned = false, other = false;
  info.model.traverseVisible(node => {
    if (node.isSkinnedMesh) skinned = true;
    if (node.geometry && !node.isMesh) other = true;
  });
  const { center, size, zUp } = info;
  function point(p) {
    const x = (p.x - center.x) * meters;
    const y = (p.y - center.y) * meters;
    const z = (p.z - center.z) * meters;
    if (zUp) visit(x,z,-y);
    else visit(x,y,z);
  }
  // Lines and point clouds have no triangle stream. Their bounding box
  // still encloses them, including in mixed scenes.
  if (other || !info.triangles) {
    for (let i = 0; i < 8; i++) {
      const p = new Vector3(i&1 ? .5 : -.5, i&2 ? .5 : -.5, i&4 ? .5 : -.5);
      point(p.multiply(size).add(center));
    }
    return;
  }
  if (skinned) {
    const model = cloneModel(info.model);
    const group = new Group().add(model);
    group.updateMatrixWorld(true);
    info = { ...info, group, model };
  }
  eachTriangle(info, (a,b,c) => { point(a); point(b); point(c); });
}

// Intersect the supporting half-spaces instead of taking a hull of sampled
// vertices. Sampling alone can leave portions of the original mesh exposed.
function outerHull(info, meters, step) {
  const axes = [];
  for (let x = 0; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
    if (x || y > 0 || (y === 0 && z > 0)) axes.push(new Vector3(x,y,z));
  }
  const min = new Float64Array(axes.length).fill(Infinity);
  const max = new Float64Array(axes.length).fill(-Infinity);
  sourcePoints(info, meters, (x,y,z) => {
    x = Math.round(x / step);
    y = Math.round(y / step);
    z = Math.round(z / step);
    for (let i = 0; i < axes.length; i++) {
      const n = axes[i], d = n.x*x + n.y*y + n.z*z;
      if (d < min[i]) min[i] = d;
      if (d > max[i]) max[i] = d;
    }
  });
  // Pad by one grid cell per axis. This covers rounding error and gives
  // planar meshes a small, nonzero thickness for the convex hull.
  const planes = axes.flatMap((n,i) => {
    const pad = n.manhattanLength();
    return [{ n, d:max[i] + pad }, { n:n.clone().negate(), d:-min[i] + pad }];
  });
  const points = new Map();
  const cross = new Vector3();
  // Only 2,600 plane triples, irrespective of source triangle count.
  for (let i = 0; i < planes.length; i++) {
    for (let j = i + 1; j < planes.length; j++) {
      for (let k = j + 1; k < planes.length; k++) {
        const a = planes[i], b = planes[j], c = planes[k];
        const det = a.n.dot(cross.crossVectors(b.n,c.n));
        if (!det) continue;
        // Determinants of these {-1,0,1} normals divide 12. Use twelfths of
        // a cell to test and de-duplicate the intersections exactly.
        const p = cross.clone().multiplyScalar(a.d)
          .addScaledVector(cross.crossVectors(c.n,a.n),b.d)
          .addScaledVector(cross.crossVectors(a.n,b.n),c.d)
          .multiplyScalar(12 / det);
        if (planes.every(({ n,d }) => n.dot(p) <= 12*d)) points.set(p.toArray().join(','), p);
      }
    }
  }
  if (points.size < 4 || points.size > 48) throw Error('invalid');
  return new ConvexGeometry([...points.values()]).scale(step/12,step/12,step/12);
}

function rounded(info, meters, half, margin, capsule) {
  const length = capsule ? Math.max(.25 * half.y, half.y - Math.max(half.x, half.z)) : 0;
  let radius2 = 0;
  sourcePoints(info, meters, (x,y,z) => {
    const dy = Math.max(0, Math.abs(y) - length);
    radius2 = Math.max(radius2, x*x + z*z + dy*dy);
  });
  // The inscribed facets of a low-poly sphere would otherwise cut into
  // the mesh between vertices. Account for both angular step sizes.
  const sides = 12, cap = 4;
  const radius = (Math.sqrt(radius2) + margin) / (Math.cos(Math.PI/sides) * Math.cos(Math.PI/(4*cap)));
  if (length < margin) return new SphereGeometry(radius, sides, 2*cap);
  const geometry = new CapsuleGeometry(radius, length*2, cap, sides);
  // CapsuleGeometry emits a quad per longitude even at the poles. Keep
  // only the triangle with two distinct vertices on the adjacent ring.
  const indices = geometry.index.array;
  geometry.setIndex(Array.from(indices).filter((_,i) =>
    !(i < sides*6 && i%6 < 3) && !(i >= indices.length - sides*6 && i%6 >= 3)));
  return geometry;
}

export function colliderGeometry(info, { pivot, meters }, kind) {
  const center = info.center.clone().sub(pivot).multiplyScalar(meters);
  const half = info.size.clone().multiplyScalar(meters / 2);
  if (info.zUp) {
    center.set(center.x,center.z,-center.y);
    half.set(half.x,half.z,half.y);
  }
  const margin = Math.max(half.length(), center.length(), 1e-6) * 1e-6;
  let geometry;
  if (kind === 'box') {
    geometry = new BoxGeometry(...half.toArray().map(n => 2 * Math.max(n + margin/4,margin)));
  } else if (kind === 'sphere' || kind === 'capsule') {
    geometry = rounded(info, meters, half, margin, kind === 'capsule');
  } else if (kind === 'hull') {
    // Keep the twelfths on a shared power-of-two grid through the Float32
    // conversion. Independent rounding can tilt a narrow triangle inwards
    // even when every unrounded corner lies on the correct support plane.
    const quantum = 2 ** (Math.ceil(Math.log2(Math.max(half.length(), center.length(), 1e-6))) - 22);
    center.divideScalar(quantum).round().multiplyScalar(quantum);
    geometry = outerHull(info, meters, 12 * quantum);
  } else throw Error('invalid');
  geometry.clearGroups();
  geometry.deleteAttribute('uv');
  geometry.translate(center.x,center.y,center.z);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  if (!Number.isFinite(geometry.boundingSphere.radius)) throw Error('invalid');
  return geometry;
}
