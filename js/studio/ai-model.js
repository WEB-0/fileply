import { AnimationClip, BufferAttribute, Group, Mesh, Vector3 } from './three.js';
import { prepareGame, encodeGame, disposeGame } from './game-model.js';
import { unrealStatic } from './unreal.js';
import { release } from './scene.js';

// Capture the visible pose on private geometry. Just removing joint or morph
// channels would restore the unposed vertices of a rigged input.
function posedSurface(node) {
  const source = node.geometry;
  if (!node.isSkinnedMesh && !source.attributes.skinIndex && !Object.keys(source.morphAttributes).length)
    return source;
  const geo = source.clone();
  const count = source.attributes.position.count;
  const positions = new BufferAttribute(new Float32Array(count * 3), 3);
  const v = new Vector3();
  for (let i = 0; i < count; i++) {
    node.getVertexPosition(i,v);
    positions.setXYZ(i,v.x,v.y,v.z);
  }
  geo.setAttribute('position',positions);
  geo.morphAttributes = {};
  for (const key of ['skinIndex','skinWeight','normal','tangent']) geo.deleteAttribute(key);
  geo.computeVertexNormals();
  return geo;
}

function mergeVisible(prepared) {
  const root = new Group();
  prepared.root.traverseVisible(node => {
    if (!node.isMesh) return;
    const mesh = node.isInstancedMesh ? node.clone(false) : new Mesh(posedSurface(node), node.material);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(node.matrixWorld);
    root.add(mesh);
  });
  // Use the same transform and mirrored-winding handling as static game
  // exports, retaining UV sets and one primitive per material.
  const merged = unrealStatic({root,clips:[]});
  if (!merged) throw Error('invalid');
  const mesh = merged.root.children[0];
  mesh.name = 'FileplyModel';
  mesh.geometry.center();
  mesh.geometry.computeBoundingSphere();
  return mesh;
}

function motionClip(motion, seconds, radius) {
  const floating = motion === 'float';
  const times = [], values = [];
  const steps = motion === 'spin' ? 4 : 32;
  for (let i = 0; i <= steps; i++) {
    const phase = 2 * Math.PI * i / steps;
    times.push(seconds * i / steps);
    if (floating) values.push(0, radius * .08 * Math.sin(phase), 0);
    else {
      // Quarter turns ensure that quaternion interpolation takes a full turn.
      const half = motion === 'spin' ? phase / 2 : Math.sin(phase) * Math.PI / 30;
      const s = Math.sin(half);
      values.push(0, motion === 'spin' ? s : 0, motion === 'rock' ? s : 0, Math.cos(half));
    }
  }
  return AnimationClip.parse({
    name:motion[0].toUpperCase() + motion.slice(1), duration:seconds,
    tracks:[{name:'FileplyModel.' + (floating ? 'position' : 'quaternion'),
      type:floating ? 'vector' : 'quaternion',times,values}],
  });
}

function validateMotion(motion, seconds) {
  if (!['none','spin','float','rock'].includes(motion) || !Number.isFinite(seconds) ||
      seconds < .1 || seconds > 3600) throw Error('invalid');
}

export async function prepareAI(info,{motion='none', seconds=4, signal} = {}) {
  signal?.throwIfAborted();
  validateMotion(motion,seconds);
  if (!info.triangles) throw Error('invalid');
  const prepared = await prepareGame(info,{pivot:'center',animation:false,signal});
  let mesh;
  try {
    signal?.throwIfAborted();
    mesh = mergeVisible(prepared);
  } catch (error) {
    disposeGame(prepared);
    throw error;
  }
  const {meters, texture} = prepared;
  const triangles = mesh.geometry.index.count / 3;
  const makeClips = (kind,time) => kind === 'none' ? [] : [motionClip(kind,time,mesh.geometry.boundingSphere.radius)];
  let clips = makeClips(motion,seconds);
  // The preview and the encoder share immutable geometry, never transforms.
  // Animate only the preview mesh so saving mid-playback keeps a neutral pose.
  const build = () => {
    const root = new Group();
    root.name = 'FileplyAsset';
    root.add(mesh.clone(false));
    root.animations = clips;
    return root;
  };
  const root = build();
  let disposed = false;
  return {
    root, triangles, meters,
    get clips() { return clips; },
    setMotion(kind,time=seconds) {
      if (disposed) throw Error('invalid');
      validateMotion(kind,time);
      seconds = time;
      root.children[0].position.set(0,0,0);
      root.children[0].quaternion.identity();
      root.animations = clips = makeClips(kind,time);
      root.updateMatrixWorld(true);
    },
    async encode() {
      if (disposed) throw Error('invalid');
      return encodeGame({root:build(),clips,texture},{signal});
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      release(root);
    },
  };
}
