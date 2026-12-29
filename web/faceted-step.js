import { Vector3 } from './three.js';
import { indexedFaces } from './exports.js';

const requireFit = ok => { if (!ok) throw Error('invalid'); };

// At each vertex, the incident triangles must form a single directed cycle
// around it. This rejects open edges, duplicate directions, non-manifold
// edges and two otherwise closed shells joined at a single vertex.
function shell(info) {
  requireFit(info.triangles > 0 && info.triangles <= 10000 && info.mm > 0);
  const points = [], faces = [], fans = [];
  function link(i, from, to) {
    const fan = fans[i] ??= new Map();
    requireFit(!fan.has(from));
    fan.set(from, to);
  }
  const skipped = indexedFaces(info, p => points.push(p.clone()), (a, b, c) => {
    link(a, b, c);
    link(b, c, a);
    link(c, a, b);
    faces.push([a, b, c]);
  });
  requireFit(!skipped && faces.length === info.triangles);
  const connected = new Set([0]);
  for (const i of connected) {
    const fan = fans[i], first = fan.keys().next().value;
    let current = first;
    do {
      const next = fan.get(current);
      requireFit(next !== undefined);
      fan.delete(current);
      connected.add(current);
      current = next;
    } while (current !== first);
    requireFit(fan.size === 0);
  }
  requireFit(connected.size === points.length);

  // Signed volume relative to a nearby point avoids cancellation for
  // translated models. Reverse a consistently inward-facing shell as a unit.
  let volume6 = 0, area2 = 0;
  const u = new Vector3(), v = new Vector3(), n = new Vector3();
  for (const [i,j,k] of faces) {
    const a = points[i], b = points[j], c = points[k];
    n.crossVectors(u.subVectors(b, a), v.subVectors(c, a));
    const area = n.length();
    requireFit(area > 1e-6 * Math.max(u.length(), v.length(), b.distanceTo(c)));
    volume6 += n.dot(u.subVectors(a, points[0]));
    area2 += area;
  }
  requireFit(Math.abs(volume6) > 1e-6 * area2);
  if (volume6 < 0) for (const face of faces) face.reverse();
  return { points, faces };
}

export function canFacet(info) {
  try { shell(info); return true; } catch { return false; }
}

// STEP Part 21 REAL values must contain a decimal point, even for integers.
const xyz = point => point.toArray().map(v => v.toExponential(16).replace('e', 'E')).join(',');

// AP214 faceted solid with explicit supporting planes and shared points.
// No feature reconstruction, smoothing or assembly inference.
export function facetedStep(info) {
  const { points, faces } = shell(info);
  const data = [];
  const add = entity => '#' + data.push(entity);
  const context = add("APPLICATION_CONTEXT('core data for automotive mechanical design processes')");
  add(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,${context})`);
  const mechanical = add(`PRODUCT_CONTEXT('',${context},'mechanical')`);
  const product = add(`PRODUCT('Fileply','Fileply','',(${mechanical}))`);
  add(`PRODUCT_RELATED_PRODUCT_CATEGORY('part',$,(${product}))`);
  const definition = add(`PRODUCT_DEFINITION_CONTEXT('part definition',${context},'design')`);
  const formation = add(`PRODUCT_DEFINITION_FORMATION('','',${product})`);
  const part = add(`PRODUCT_DEFINITION('design','',${formation},${definition})`);
  const shape = add(`PRODUCT_DEFINITION_SHAPE('','',${part})`);
  const mm = add('(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MILLI.,.METRE.))');
  const rad = add('(NAMED_UNIT(*) PLANE_ANGLE_UNIT() SI_UNIT($,.RADIAN.))');
  const sr = add('(NAMED_UNIT(*) SI_UNIT($,.STERADIAN.) SOLID_ANGLE_UNIT())');
  const tolerance = add(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-07),${mm},'distance_accuracy_value','')`);
  const space = add(`(GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${tolerance})) ` +
    `GLOBAL_UNIT_ASSIGNED_CONTEXT((${mm},${rad},${sr})) REPRESENTATION_CONTEXT('','3D'))`);
  function placement(point, normal, x) {
    const axis = add(`DIRECTION('',(${xyz(normal)}))`), ref = add(`DIRECTION('',(${xyz(x)}))`);
    return add(`AXIS2_PLACEMENT_3D('',${point},${axis},${ref})`);
  }
  const origin = placement(add("CARTESIAN_POINT('',(0.,0.,0.))"), new Vector3(0,0,1), new Vector3(1,0,0));
  const ids = points.map(p => add(`CARTESIAN_POINT('',(${xyz(p)}))`));
  const surfaces = faces.map(([i,j,k]) => {
    const x = new Vector3().subVectors(points[j], points[i]).normalize();
    const n = new Vector3().subVectors(points[k], points[i]).cross(x).negate().normalize();
    const plane = add(`PLANE('',${placement(ids[i], n, x)})`);
    const loop = add(`POLY_LOOP('',(${ids[i]},${ids[j]},${ids[k]}))`);
    const bound = add(`FACE_OUTER_BOUND('',${loop},.T.)`);
    return add(`FACE_SURFACE('',(${bound}),${plane},.T.)`);
  });
  const closed = add(`CLOSED_SHELL('',(${surfaces.join(',\n')}))`);
  const solid = add(`FACETED_BREP('Fileply',${closed})`);
  const rep = add(`FACETED_BREP_SHAPE_REPRESENTATION('',(${origin},${solid}),${space})`);
  add(`SHAPE_DEFINITION_REPRESENTATION(${shape},${rep})`);
  const stamp = new Date().toISOString().slice(0, 19);
  return new Blob([
    "ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('Fileply faceted model'),'2;1');\n",
    `FILE_NAME('Fileply.step','${stamp}',(''),(''),'Fileply','Fileply','');\n`,
    "FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));\nENDSEC;\nDATA;\n",
    data.map((entity, i) => '#' + (i + 1) + '=' + entity + ';\n').join(''),
    'ENDSEC;\nEND-ISO-10303-21;\n',
  ], { type:'model/step' });
}
