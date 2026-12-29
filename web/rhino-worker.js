// Only the decoder comes from the network. Ignore URLs, texture references
// and linked files in the document. workerTask releases the entire WASM heap.
const base = 'https://cdn.jsdelivr.net/npm/rhino3dm@8.4.0/';
const millimeters = {
  Angstroms: 1e-7, Nanometers: 1e-6, Microns: .001, Millimeters: 1, Centimeters: 10, Decimeters: 100,
  Meters: 1000, Dekameters: 1e4, Hectometers: 1e5, Kilometers: 1e6, Megameters: 1e9, Gigameters: 1e12,
  Microinches: .0000254, Mils: .0254, Inches: 25.4, Feet: 304.8, Yards: 914.4, Miles: 1609344,
  PrinterPoints: 25.4 / 72, PrinterPicas: 25.4 / 6, NauticalMiles: 1852000,
  AstronomicalUnits: 1.495978707e14, LightYears: 9.4607304725808e18, Parsecs: 3.085677581491367e19,
};

function decode(rhino, doc) {
  const objects = doc.objects(), layers = doc.layers(), blocks = doc.instanceDefinitions();
  const types = rhino.ObjectType;
  const unit = doc.settings().modelUnitSystem;
  const mm = Object.entries(millimeters).find(([name]) => rhino.UnitSystem[name] === unit)?.[1];
  const parts = [], placements = [], buffers = [], known = new Map();
  let vertices = 0, triangles = 0, visits = 0;
  function count(v, t) {
    vertices += v;
    triangles += t;
    if (vertices > 3000000 || triangles > 1000000) throw Error('limit');
  }
  function countMesh(mesh) {
    const faces = mesh.faces();
    count(mesh.vertices().count, faces.count + faces.quadCount);
  }

  // Preserve line endpoints and polyline corners. Approximate smooth segments
  // independently so even short sections of a compound curve are represented.
  function curvePositions(curve, depth = 0) {
    if (depth > 32) throw Error('limit');
    if (curve instanceof rhino.PolyCurve) {
      if (curve.segmentCount > 100000) throw Error('limit');
      const chunks = [];
      let length = 0;
      for (let i = 0; i < curve.segmentCount; i++) {
        const segment = curve.segmentCurve(i);
        const points = curvePositions(segment, depth + 1);
        segment.delete();
        chunks.push(points);
        length += points.length;
      }
      const joined = new Float32Array(length);
      let offset = 0;
      for (const points of chunks) {
        joined.set(points, offset);
        offset += points.length;
      }
      return joined;
    }
    if (curve instanceof rhino.LineCurve) {
      count(2, 0);
      return Float32Array.from([...curve.pointAtStart, ...curve.pointAtEnd]);
    }
    const polyline = curve.degree === 1 && curve.tryGetPolyline();
    const steps = polyline ? polyline.count - 1 : curve instanceof rhino.ArcCurve
      ? Math.max(2, Math.ceil(curve.angleDegrees / 2.5))
      : Math.min(4096, Math.max(64, curve.spanCount * 16));
    if (!Number.isInteger(steps) || steps < 1) throw Error('invalid');
    count(steps + 1, 0);
    const positions = new Float32Array((steps + 1) * 3);
    const [start, end] = curve.domain;
    for (let i = 0; i <= steps; i++) {
      const point = polyline ? polyline.get(i) : curve.pointAt(start + (end - start) * i / steps);
      positions.set(point, i * 3);
    }
    if (polyline) polyline.delete();
    return positions;
  }

  function extract(geometry) {
    let mesh = geometry;
    switch (geometry.objectType) {
      case types.Curve:
        return { positions: curvePositions(geometry), line: true };
      case types.Point:
        count(1, 0);
        return { positions: Float32Array.from(geometry.location) };
      case types.PointSet:
        count(geometry.count, 0);
        break;
      case types.Brep: {
        // A B-rep stores its display tessellation separately on each face.
        const faces = geometry.faces();
        mesh = new rhino.Mesh();
        for (let i = 0; i < faces.count; i++) {
          const face = faces.get(i);
          const part = face.getMesh(rhino.MeshType.Any);
          if (part) {
            countMesh(part);
            mesh.append(part);
            part.delete();
          }
          face.delete();
        }
        break;
      }
      case types.Extrusion:
        mesh = geometry.getMesh(rhino.MeshType.Any);
        if (!mesh) return;
        countMesh(mesh);
        break;
      case types.Mesh:
        countMesh(mesh);
        break;
      default:
        return;
    }
    if (geometry.objectType !== types.PointSet && !mesh.faces().count) return;
    const { attributes: data, index } = mesh.toThreejsJSON().data;
    if (mesh !== geometry) mesh.delete();
    if (!data.position?.array.length) return;
    return {
      positions: Float32Array.from(data.position.array),
      indices: index && Uint32Array.from(index.array),
      normals: data.normal && Float32Array.from(data.normal.array),
      colors: data.color && Float32Array.from(data.color.array),
    };
  }

  // Instances reuse their definition's geometry. Limit expansion as well as
  // source geometry so cyclic or heavily nested references cannot run forever.
  function visit(object, transform, depth) {
    if (depth > 64 || ++visits > 100000) throw Error('limit');
    const attributes = object.attributes();
    if ((!depth && attributes.isInstanceDefinitionObject) || !attributes.visible) return;
    if (attributes.layerIndex >= 0 && layers.get(attributes.layerIndex)?.visible === false) return;
    const geometry = object.geometry();
    if (!geometry) return;
    if (geometry.objectType === types.InstanceReference) {
      const block = blocks.findId(geometry.parentIdefId);
      if (!block) return;
      const next = transform ? rhino.Transform.multiply(transform, geometry.xform) : geometry.xform;
      for (const id of block.getObjectIds()) {
        const member = objects.findId(id);
        if (member) visit(member, next, depth + 1);
      }
      return;
    }
    let index = known.get(attributes.id);
    if (index === undefined) {
      const part = extract(geometry);
      if (!part?.positions.length) return;
      const { r, g, b } = attributes.drawColor(doc);
      part.color = (r << 16 | g << 8 | b) || (part.line ? 0x24547d : 0x8ba9c8);
      for (const value of Object.values(part)) if (ArrayBuffer.isView(value)) buffers.push(value.buffer);
      index = parts.push(part) - 1;
      known.set(attributes.id, index);
    } else {
      const part = parts[index];
      count(part.positions.length / 3, (part.indices?.length ?? 0) / 3);
    }
    placements.push({ index, matrix: transform?.toFloatArray(true) });
  }
  for (let i = 0; i < objects.count; i++) visit(objects.get(i), null, 0);
  if (!placements.length) throw Error('invalid');
  self.postMessage({ mm, parts, placements }, buffers);
}

self.onmessage = async ({ data: { file } }) => {
  let rhino;
  try {
    importScripts(base + 'rhino3dm.min.js');
    rhino = await self.rhino3dm({ locateFile: () => base + 'rhino3dm.wasm' });
    const doc = rhino.File3dm.fromByteArray(new Uint8Array(await file.arrayBuffer()));
    decode(rhino, doc);
  } catch (error) {
    self.postMessage({ failure: !rhino ? 'cad' : error.message === 'limit' ? 'limit' : 'invalid' });
  }
};
