import { Group, Mesh, MeshBasicMaterial } from './three.js';
import { encodeGame, prepareGame, disposeGame } from './game-model.js';
import { strToU8, zipSync } from './gltf-exporter.js';
import { gameText as t } from './game-text.js';

export const engineNames = {unity:'Unity',unreal:'Unreal Engine',godot:'Godot'};
export const levels = [1,.5,.25,.1];

export function packed(options) {
  return options.lod || (options.engine === 'unity' && (options.prefab || options.collision !== 'none'))
    || (options.engine === 'unreal' && options.collision !== 'none');
}

// Helpers share the live preview geometry. Never merge a helper into the
// input file or leave it attached to subsequent LODs.
function helpers(root, collider, engine, nav) {
  const extra = new Group();
  const material = new MeshBasicMaterial({color:0x29bb93});
  if (collider) {
    const proxy = new Mesh(collider,material);
    proxy.name = engine === 'unreal' ? 'UCX_SM_Fileply_00' :
      engine === 'godot' ? 'FileplyCollision-convcolonly' : 'FileplyCollision';
    extra.add(proxy);
  }
  if (nav) {
    // Duplicate selected walkable geometry without consuming the visual nodes.
    // Godot replaces each suffixed node during import.
    root.updateMatrixWorld(true);
    let i = 0;
    root.traverseVisible(node => {
      if (!node.isMesh || node.isSkinnedMesh || node.isInstancedMesh) return;
      const floor = new Mesh(node.geometry,material);
      floor.name = 'Walkable' + (++i) + '-navmesh';
      floor.matrixAutoUpdate = false;
      floor.matrix.copy(node.matrixWorld);
      extra.add(floor);
    });
    if (!i) throw Error('invalid');
  }
  for (const child of extra.children.slice()) root.add(child);
  return {material};
}

async function encodeWithHelpers(model, opts, collider, navigation) {
  if (!collider && !navigation) return encodeGame(model,opts);
  const n = model.root.children.length;
  const {material} = helpers(model.root,collider,opts.engine,navigation);
  try { return await encodeGame(model,opts); }
  finally {
    for (const child of model.root.children.slice(n)) model.root.remove(child);
    material.dispose();
  }
}

export async function gameFiles(info,name,options,collider,progress) {
  const {signal,engine,prefab,lod} = options;
  const ratios = lod ? levels : [options.ratio];
  const zip = packed(options);
  const folder = 'Model/';
  const files = {};
  const summary = [];
  let bytes = 0;
  async function append(path,blob) {
    if ((bytes += blob.size) > 192 * 1024 ** 2) throw Error('limit');
    files[folder+path] = new Uint8Array(await blob.arrayBuffer());
    signal?.throwIfAborted();
  }
  const base = name + '-' + engine;
  let separate = engine === 'unity' && collider;
  for (const [i,ratio] of ratios.entries()) {
    signal?.throwIfAborted();
    progress(i+1,ratios.length);
    const model = await prepareGame(info,{...options,ratio});
    let combined;
    try {
      if (engine === 'unreal' && collider && !model.clips.length) {
        const { unrealStatic } = await import('./unreal.js');
        combined = unrealStatic(model);
      }
      if (engine === 'unreal' && collider && !combined) separate = true;
      const inside = engine === 'godot' || (combined && !i);
      const blob = await encodeWithHelpers(combined || model, options, inside ? collider : null,
        engine === 'godot' && options.nav);
      if (!zip) return {blob, name:base + '.glb'};
      const path = 'Model_LOD' + i + '.glb';
      await append(path,blob);
      summary.push({file:path, target:ratio, triangles:model.triangles, clips:model.clips.length,
        skippedTracks:model.skippedTracks});
    } finally {
      combined?.dispose();
      disposeGame(model);
    }
  }
  if (separate) {
    await append('Collider.glb',await encodeWithHelpers({root:new Group(),clips:[]},options,collider,false));
  }
  const guide = [engineNames[engine],t[engine]];
  if (engine === 'unity' && prefab) {
    const {unityHelper} = await import('./unity-helper.js');
    files['Editor/FileplyPrefab.cs'] = strToU8(unityHelper());
    guide.push('Assets/Editor/FileplyPrefab.cs','Assets/Model/Model_LOD0.glb → Assets > Fileply > Create Prefab');
  } else if (separate) guide.push('Collider.glb · ' + t.separate);
  else if (engine === 'unreal' && collider) guide.push('SM_Fileply + UCX_SM_Fileply_00 · Import Collision According to Mesh Name');
  else if (engine === 'godot' && collider) guide.push(t.godotCollision);
  files['README.txt'] = strToU8(guide.join('\n')+'\n');
  files[folder+'Fileply.json'] = strToU8(JSON.stringify({
    engine, units:'m', up:'Y', sourceUp:info.zUp?'Z':'Y', sourceUnitMM:info.mm, scale:options.scale,
    pivot:options.pivot, point:options.pivot === 'custom' ? options.point : undefined,
    collision:options.collision, textureLimit:options.texture, models:summary,
  },null,2));
  signal?.throwIfAborted();
  return {blob:new Blob([zipSync(files,{level:0})],{type:'application/zip'}),name:base+'.zip'};
}
