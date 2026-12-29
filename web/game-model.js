import { BufferAttribute, BufferGeometry, CanvasTexture, Group, PropertyBinding, Vector3 } from './three.js';
import { release } from './scene.js';

// STL repeats every corner and typically gives all three vertices the same
// face normal. Rebuild these normals after reduction so they don't prevent
// neighboring faces from sharing an edge. Keep UV, color and smooth seams.
function faceNormals(normal) {
  if (!normal) return false;
  for (let i = 0; i < normal.count; i += 3) {
    for (let k = 0; k < 3; k++) {
      const n = normal.getComponent(i,k);
      if (n !== normal.getComponent(i+1,k) || n !== normal.getComponent(i+2,k)) return false;
    }
  }
  return true;
}

function weld(positions, attributes) {
  const count = positions.length / 3;
  const indices = new Uint32Array(count);
  const table = new Uint32Array(2 ** Math.ceil(Math.log2(count * 1.5)));
  const mask = table.length - 1;
  const bits = new Uint32Array(positions.buffer, positions.byteOffset, positions.length);
  function equal(i,j) {
    for (const attr of attributes) {
      for (let k = 0; k < attr.itemSize; k++) if (attr.getComponent(i,k) !== attr.getComponent(j,k)) return false;
    }
    return true;
  }
  for (let i = 0; i < count; i++) {
    const hash = Math.imul(bits[3*i], 73856093) ^ Math.imul(bits[3*i+1], 19349663) ^ Math.imul(bits[3*i+2], 83492791);
    let slot = (hash ^ (hash >>> 16)) & mask;
    indices[i] = i;
    // Bound work for coincident points with thousands of different colors.
    for (let attempt = 0; attempt < 64; attempt++) {
      const previous = table[slot] - 1;
      if (previous < 0) { table[slot] = i + 1; break; }
      if (equal(i,previous)) { indices[i] = previous; break; }
      slot = (slot + 1) & mask;
    }
  }
  return indices;
}

function compact(g, indices, remap, count, flat) {
  const result = new BufferGeometry();
  result.setIndex(new BufferAttribute(count < 65535 ? new Uint16Array(indices) : indices, 1));
  for (const [key, attr] of Object.entries(g.attributes)) {
    if (flat && key === 'normal') continue;
    const { array, itemSize, normalized } = attr;
    const stride = attr.isInterleavedBufferAttribute ? attr.data.stride : itemSize;
    const values = new array.constructor(count * itemSize);
    for (let i = 0; i < remap.length; i++) {
      if (remap[i] === 0xffffffff) continue;
      const offset = i * stride + (attr.offset || 0);
      for (let k = 0; k < itemSize; k++) values[remap[i] * itemSize + k] = array[offset + k];
    }
    result.setAttribute(key,new BufferAttribute(values, itemSize, normalized));
  }
  if (!flat) return result;
  const surface = result.toNonIndexed();
  surface.computeVertexNormals();
  return surface;
}

function reduce(node, ratio, optimizer) {
  const g = node.geometry, pos = g.attributes.position;
  const length = g.index?.count ?? pos.count;
  // A new vertex order would invalidate joint or morph deltas. Retain those
  // meshes at full fidelity, including their shared skeleton bindings.
  if (!node.isMesh || node.isSkinnedMesh || g.attributes.skinIndex || Object.keys(g.morphAttributes).length ||
      length < 15 || g.drawRange.start || g.drawRange.count < length) return;
  const multi = Array.isArray(node.material);
  const groups = multi ? g.groups : [{ start:0, count:length }];
  if (!groups.length || groups.length > 128) return;
  const coordinates = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    coordinates[3*i] = pos.getX(i);
    coordinates[3*i+1] = pos.getY(i);
    coordinates[3*i+2] = pos.getZ(i);
  }
  const flat = !g.index && faceNormals(g.attributes.normal);
  const streams = Object.values(g.attributes).filter(a => !flat || a !== g.attributes.normal);
  const input = g.index ? Uint32Array.from(g.index.array) : weld(coordinates, streams);
  const output = new Uint32Array(input.length);
  const ranges = [];
  let size = 0;
  for (const {start, count, materialIndex} of groups) {
    if (!count || count % 3 || start < 0 || start + count > input.length || size + count > output.length) return;
    const part = input.subarray(start,start + count);
    const target = 3 * Math.max(1, Math.round(count / 3 * ratio));
    // Never collapse across two materials. Protect each partial mesh's rim
    // from moving independently of its neighbor.
    const flags = groups.length > 1 ? ['LockBorder','Sparse'] : g.index ? [] : ['Sparse'];
    const [reduced] = optimizer.simplify(part, coordinates, 3, target, .05, flags);
    const selected = reduced.length ? reduced : part;
    output.set(selected, size);
    if (multi) ranges.push({start:size, count:selected.length, materialIndex});
    size += selected.length;
  }
  if (!size || size >= length) return;
  const indices = output.slice(0, size);
  const [remap, count] = optimizer.compactMesh(indices);
  const geometry = compact(g, indices, remap, count, flat);
  geometry.groups = ranges;
  return geometry;
}

// GLTFExporter clamps the two sides separately. Resize once with a single
// scale first. Private canvases also keep disposal away from live ImageBitmaps.
function imageCopy(image, limit) {
  const scale = Math.min(1, limit / image.width, limit / image.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const pen = canvas.getContext('2d');
  pen.imageSmoothingQuality = 'high';
  if (image.data) {
    const raw = document.createElement('canvas');
    raw.width = image.width;
    raw.height = image.height;
    raw.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(image.data), raw.width, raw.height), 0, 0);
    image = raw;
  }
  pen.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function materialCopier(limit, snapshot = false) {
  const materials = new Map(), textures = new Map(), images = new Map();
  return source => {
    if (materials.has(source)) return materials.get(source);
    const copy = source.clone();
    copy.wireframe = false;
    copy.clippingPlanes = null;
    copy.userData = {};
    for (const [key, value] of Object.entries(copy)) {
      if (!value?.isTexture) continue;
      const image = value.image;
      if (!image?.width || !image.height) { copy[key] = null; continue; }
      if (snapshot && Math.max(image.width, image.height) <= limit) continue;
      if (!textures.has(value)) {
        if (!images.has(image)) images.set(image, imageCopy(image, limit));
        const texture = new CanvasTexture(images.get(image));
        const userData = value.userData.mimeType === 'image/jpeg' ? {mimeType:'image/jpeg'} : {};
        texture.copy({ ...value, source:texture.source, mipmaps:[], userData });
        textures.set(value, texture);
      }
      copy[key] = textures.get(value);
    }
    materials.set(source,copy);
    return copy;
  };
}

// GLTFLoader and FBXLoader may bind tracks to source UUIDs, names, or the
// root itself. Resolve against the original hierarchy before wrapping it.
function animations(source, copies) {
  const clips = [];
  let skippedTracks = 0;
  for (const clip of source.animations) {
    const copy = clip.clone();
    copy.tracks = copy.tracks.filter(track => {
      let binding;
      try { binding = PropertyBinding.parseTrackName(track.name); } catch { return false; }
      const {nodeName, objectName, objectIndex, propertyName, propertyIndex} = binding;
      let target = PropertyBinding.findNode(source, nodeName);
      if (objectName === 'bones') target = target?.skeleton?.getBoneByName(objectIndex);
      else if (objectName) return false;
      const node = copies.get(target);
      if (!node) return false;
      for (let n = node; n; n = n.parent) if (!n.visible) return false;
      const morph = propertyName === 'morphTargetInfluences';
      if (!morph && (!['position','quaternion','scale'].includes(propertyName) || propertyIndex !== undefined)) return false;
      let suffix = '';
      if (morph && propertyIndex !== undefined) {
        if (!node.morphTargetInfluences?.length) return false;
        const index = node.morphTargetDictionary?.[propertyIndex] ?? Number(propertyIndex);
        if (!Number.isInteger(index) || index < 0 || index >= node.morphTargetInfluences.length) return false;
        node.morphTargetDictionary[index] = index;
        suffix = '[' + index + ']';
      }
      const values = morph ? (suffix ? 1 : node.morphTargetInfluences?.length) : propertyName === 'quaternion' ? 4 : 3;
      const step = track.createInterpolant.isInterpolantFactoryMethodGLTFCubicSpline ? 3 : 1;
      if (!track.times.length || track.getValueSize() !== values * step) return false;
      track.name = node.uuid + '.' + propertyName + suffix;
      return true;
    });
    skippedTracks += clip.tracks.length - copy.tracks.length;
    if (copy.tracks.length) clips.push(copy);
  }
  return { clips, skippedTracks };
}

export async function prepareGame(info, options = {}) {
  const { pivot:mode = 'origin', point, scale = 1, ratio = 1, animation, texture = 2048, signal } = options;
  signal?.throwIfAborted();
  const meters = info.mm * scale / 1000;
  const pivot = new Vector3();
  if (mode === 'center' || mode === 'bottom') pivot.copy(info.center);
  if (mode === 'bottom') {
    const up = info.zUp ? 'z' : 'y';
    pivot[up] -= info.size[up] / 2;
  } else if (mode === 'custom') pivot.fromArray(point || []);
  if (!pivot.toArray().every(Number.isFinite) || !Number.isFinite(meters) || meters <= 0 ||
      !(ratio > 0 && ratio <= 1) || !(texture > 0)) throw Error('invalid');

  const { cloneModel } = await import('./gltf-exporter.js');
  let optimizer;
  if (ratio < 1) {
    ({MeshoptSimplifier:optimizer} = await import('./meshopt.js'));
    if (!optimizer.supported) throw Error('invalid');
    await optimizer.ready;
  }
  signal?.throwIfAborted();
  const root = new Group(), adapter = new Group(), copy = cloneModel(info.model);
  const source = [], nodes = [], names = new Set(), copies = new Map();
  info.model.traverse(node => { source.push(node); names.add(node.name); });
  copy.traverse(node => { copies.set(source[nodes.length], node); nodes.push(node); });
  root.name = 'FileplyAsset';
  while (names.has(root.name)) root.name += '_';
  root.add(adapter);
  adapter.add(copy);
  adapter.scale.setScalar(meters);
  if (info.zUp) adapter.rotation.x = -Math.PI / 2;
  adapter.position.copy(pivot).multiplyScalar(-meters).applyQuaternion(adapter.quaternion);

  const material = materialCopier(texture);
  const reduced = new Map(), grouped = new Map(), unchanged = new Map();
  let triangles = 0, lastYield = performance.now();
  for (const node of nodes) {
    node.animations = [];
    node.userData = {};
    if (animation && !node.matrixAutoUpdate) {
      node.matrix.decompose(node.position, node.quaternion, node.scale);
      node.matrixAutoUpdate = true;
    }
    const g = node.geometry;
    if (!g) continue;
    const simplify = optimizer && node.isMesh && !node.isSkinnedMesh;
    const cache = !simplify ? unchanged : Array.isArray(node.material) ? grouped : reduced;
    if (!cache.has(g)) {
      const geometry = (simplify && reduce(node,ratio,optimizer)) || new BufferGeometry().copy(g);
      geometry.userData = {};
      cache.set(g, geometry);
    }
    node.geometry = cache.get(g);
    node.material = Array.isArray(node.material) ? node.material.map(material) : material(node.material);
    if (performance.now() - lastYield > 24) {
      await new Promise(resolve => setTimeout(resolve, 0));
      signal?.throwIfAborted();
      lastYield = performance.now();
    }
  }
  root.traverseVisible(node => {
    if (node.isMesh) triangles += (node.geometry.index?.count ?? node.geometry.attributes.position.count) / 3 *
      (node.isInstancedMesh ? node.count : 1);
  });
  const { clips, skippedTracks } = animation ? animations(info.model,copies) : {clips:[], skippedTracks:0};
  root.animations = clips;
  root.updateMatrixWorld(true);
  return { root, triangles, clips, skippedTracks, pivot, meters, texture };
}

export async function encodeGame(prepared, options = {}) {
  const { signal, texture = prepared.texture ?? 2048 } = options;
  signal?.throwIfAborted();
  const { GLTFExporter, cloneModel } = await import('./gltf-exporter.js');
  // Snapshot the hierarchy before the first async texture operation. Preview
  // wireframe toggles must never change a TRIANGLES primitive into LINES.
  const root = cloneModel(prepared.root), sources = [], copies = new Map();
  const animated = options.animation !== false && prepared.clips.length;
  const material = materialCopier(texture, true);
  prepared.root.traverse(node => sources.push(node));
  root.traverse(node => {
    copies.set(sources[copies.size], node);
    // The exporter uses TRS for all nodes when any clip is present,
    // including matrix-only navigation helpers added after preparation.
    if (animated && !node.matrixAutoUpdate) node.matrix.decompose(node.position, node.quaternion, node.scale);
    if (node.material) node.material = Array.isArray(node.material) ? node.material.map(material) : material(node.material);
  });
  const clips = animated ? animations(prepared.root,copies).clips : [];
  const exporter = new GLTFExporter().register(() => ({
    writeMesh(mesh, def) { if (mesh.name) def.name = mesh.name; },
  }));
  const data = await exporter.parseAsync(root, {
    binary:true, maxTextureSize:texture, animations:clips,
  });
  signal?.throwIfAborted();
  return new Blob([data], { type:'model/gltf-binary' });
}

export function disposeGame(prepared) {
  release(prepared.root);
}
