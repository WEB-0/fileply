import { extOf } from '../js/core/files.js';
import { decodeInWorker } from './decode-worker.js';
import {
  BufferGeometry, BufferAttribute, Group, Mesh, MeshStandardMaterial, Points, PointsMaterial,
  DoubleSide, LoadingManager, STLLoader, OBJLoader, PLYLoader, GLTFLoader,
} from './three.js';

const baseColor = 0x8ba9c8;

function surface(geometry, points = false) {
  const vertexColors = !!geometry.getAttribute('color');
  const options = { vertexColors, color: vertexColors ? 0xffffff : baseColor };
  if (points) return new Points(geometry, new PointsMaterial(options));
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
  return new Mesh(geometry, new MeshStandardMaterial({ ...options, side: DoubleSide }));
}

function parts(meshes) {
  const group = new Group();
  for (const { positions, indices, color } of meshes) {
    if (!indices.every(i => Number.isInteger(i) && i >= 0 && i < positions.length / 3)) throw Error('invalid');
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    const index = indices instanceof Uint32Array ? indices : Uint32Array.from(indices);
    geometry.setIndex(new BufferAttribute(index, 1));
    const part = surface(geometry);
    if (color?.length >= 3) part.material.color.fromArray(color);
    group.add(part);
  }
  return group;
}

// Keep channels targeting only the previewed scene. A file can reference a
// single sampler many times, so bound the expanded tracks as well as the bytes.
function sceneAnimations(json, visited) {
  const clips = json.animations ?? [];
  if (clips.length > 512) throw Error('limit');
  let tracks = 0, values = 0;
  for (const clip of clips) {
    if (!Array.isArray(clip.channels) || !Array.isArray(clip.samplers) || clip.parameters) {
      clip.channels = [];
      continue;
    }
    clip.channels = clip.channels.filter(({target, sampler}) => {
      const {node, path} = target ?? {};
      if (!visited.has(node) || !['translation','rotation','scale','weights'].includes(path)) return false;
      const sample = clip.samplers[sampler];
      const input = json.accessors[sample?.input], output = json.accessors[sample?.output];
      if (!input?.count || !output?.count || input.type !== 'SCALAR' || input.componentType !== 5126) return false;
      const morph = path === 'weights';
      const primitives = morph && json.meshes?.[json.nodes[node].mesh]?.primitives;
      const n = morph ? primitives?.[0]?.targets?.length : 1;
      const shape = morph ? 'SCALAR' : path === 'rotation' ? 'VEC4' : 'VEC3';
      const cubic = sample.interpolation === 'CUBICSPLINE';
      if (output.type !== shape || output.count !== input.count * n * (cubic ? 3 : 1)) return false;
      const copies = morph ? primitives.length : 1;
      tracks += copies;
      values += copies * (input.count + output.count * (morph ? 1 : 4));
      if (tracks > 32768 || values > 12000000) throw Error('limit');
      return true;
    });
  }
  return clips.filter(clip => clip.channels.length);
}

// Ignore empty or damaged tracks without sacrificing the rest pose. In
// particular FBX can emit a one-value placeholder for a missing rotation.
function withClips(model, clips = model.animations) {
  let tracks = 0, values = 0;
  if (clips.length > 512) throw Error('limit');
  model.animations = clips.filter(clip => {
    clip.tracks = clip.tracks.filter(track => {
      const width = track.getValueSize() / (track.createInterpolant.isInterpolantFactoryMethodGLTFCubicSpline ? 3 : 1);
      const {times, values:keys, name} = track;
      values += times.length + keys.length;
      if (++tracks > 32768 || values > 12000000) throw Error('limit');
      if (!Number.isInteger(width) || width < 1 || width > 4096) return false;
      if (name.endsWith('.quaternion') && width !== 4) return false;
      if (/\.(position|scale)$/.test(name) && width !== 3) return false;
      return times.every((t,i) => Number.isFinite(t) && (!i || t >= times[i-1])) && keys.every(Number.isFinite);
    });
    return clip.tracks.length && Number.isFinite(clip.duration) && clip.duration > 0;
  });
  return model;
}

// GLTFLoader passes the JSON for either container to plugins before resolving
// dependencies. Reject sidecars before even optional textures can start loading.
function standalone({ json }) {
  for (const list of [json.buffers, json.images]) {
    for (const { uri } of list || []) {
      if (uri !== undefined && (typeof uri !== 'string' || !/^data:/i.test(uri))) throw Error('external');
    }
  }
  // Accessors without a bufferView can allocate from a count alone. Also
  // limit repeated slices of the same data before Three creates typed arrays.
  let bytes = 0;
  for (const { byteLength } of json.bufferViews || []) {
    if (!Number.isSafeInteger(byteLength) || byteLength < 0 || (bytes += byteLength) > 128 * 1024 ** 2)
      throw Error('limit');
  }
  let elements = 0;
  for (const { count } of json.accessors || []) {
    if (!Number.isSafeInteger(count) || count < 0 || count > 3000000 || (elements += count) > 12000000)
      throw Error('limit');
  }
  if (json.nodes?.length > 10000 || json.images?.length > 128) throw Error('limit');
  // The viewer displays only the default scene.
  json.scenes = [json.scenes[json.scene ?? 0]];
  json.scene = 0;
  // Cyclic nodes can otherwise leave the loader awaiting its own dependency.
  const visited = new Set();
  let parts = 0;
  function visit(index, depth) {
    if (visited.has(index)) throw Error('invalid');
    visited.add(index);
    const node = json.nodes[index];
    const attributes = node.extensions?.EXT_mesh_gpu_instancing?.attributes;
    const copies = attributes ? json.accessors[Object.values(attributes)[0]].count : 1;
    if (node.mesh !== undefined) parts += copies * json.meshes[node.mesh].primitives.length;
    if (depth > 128 || parts > 100000) throw Error('limit');
    for (const child of node.children || []) visit(child, depth + 1);
  }
  for (const root of json.scenes[0].nodes || []) visit(root, 0);
  json.animations = sceneAnimations(json, visited);
  return { name: 'FileplyStandalone' };
}

async function gltf(buffer, signal) {
  const manager = new LoadingManager();
  manager.setURLModifier(url => {
    // The only blobs here are generated by GLTFLoader for embedded images.
    if (!/^(data|blob):/i.test(url)) throw Error('external');
    return url;
  });
  const abort = () => manager.abort();
  signal?.addEventListener('abort', abort, { once: true });
  try {
    const model = await new GLTFLoader(manager).register(standalone).parseAsync(buffer, '');
    return withClips(model.scene, model.animations);
  } finally {
    signal?.removeEventListener('abort', abort);
  }
}

export async function readModel(file, signal) {
  signal?.throwIfAborted();
  const ext = extOf(file.name);
  if (['dae', 'fbx', '3ds'].includes(ext)) {
    const { readScene } = await import('./read-scene.js');
    return withClips(await readScene(file, ext, signal));
  }
  if (ext === 'bim') {
    const { readDotBim } = await import('./dotbim.js');
    const text = await file.text();
    signal?.throwIfAborted();
    return readDotBim(JSON.parse(text));
  }
  if (ext === '3dm') {
    const { readRhino } = await import('./rhino.js');
    return readRhino(file, signal);
  }
  if (ext === 'fcstd') {
    const { readFreeCAD } = await import('./freecad.js');
    return parts(await readFreeCAD(file, signal));
  }
  if (['step', 'stp', 'igs', 'iges', 'brep'].includes(ext)) {
    const { meshes } = await decodeInWorker(new URL('./cad-worker.js', import.meta.url), { file, ext }, signal);
    return parts(meshes);
  }
  if (ext === '3mf') {
    const { read3MF } = await import('./three-mf.js');
    const meshes = await read3MF(file,signal);
    signal?.throwIfAborted();
    const group = parts(meshes);
    group.userData.project = !!meshes.multi;
    return group;
  }
  if (ext === 'obj') {
    const text = await file.text();
    signal?.throwIfAborted();
    // Parse geometry only. Do not attach an MTL loader or resolve mtllib.
    const group = new OBJLoader().parse(text);
    group.traverse(object => {
      if (!object.material) return;
      for (const material of [object.material].flat()) {
        if (!material.vertexColors) material.color.setHex(baseColor);
        material.side = DoubleSide;
      }
    });
    return group;
  }

  const buffer = await file.arrayBuffer();
  signal?.throwIfAborted();
  if (ext === 'glb' || ext === 'gltf') return gltf(buffer, signal);
  if (ext === 'ply') {
    const head = new TextDecoder().decode(buffer.slice(0, 65536)).split(/^end_header\r?$/m);
    if (head.length < 2 || !/^ply[\r\n]/.test(head[0])) throw Error('invalid');
    for (const [, count] of head[0].matchAll(/^\s*element\s+\S+\s+(\S+)/gm)) {
      if (!/^\d+$/.test(count) || Number(count) > 3000000) throw Error('limit');
    }
    const geometry = new PLYLoader().parse(buffer);
    const faces = Number(/^\s*element\s+face\s+(\d+)/m.exec(head[0])?.[1] || 0);
    if (faces && (geometry.index?.count ?? geometry.attributes.position.count) < 3 * faces) throw Error('invalid');
    return surface(geometry, !faces);
  }
  if (ext === 'stl') {
    // A damaged binary header must not cause a large allocation in STLLoader.
    const faces = new DataView(buffer).getUint32(80, true);
    const bytes = 84 + 50 * faces;
    if (bytes === buffer.byteLength || !/^.{0,4}solid/s.test(new TextDecoder().decode(buffer.slice(0, 9)))) {
      if (bytes > buffer.byteLength) throw Error('invalid');
      if (faces > 1000000) throw Error('limit');
    }
    const geometry = new STLLoader().parse(buffer);
    // Many exporters write zero normals for all triangles.
    geometry.computeVertexNormals();
    return surface(geometry);
  }
  throw Error('invalid');
}
