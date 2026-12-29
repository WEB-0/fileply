import { DoubleSide, Group, LoadingManager } from './three.js';
import { ColladaLoader, FBXLoader, TDSLoader } from './scene-loaders.js';

// Use a neutral pixel for missing sidecars. Never pass a path from a file
// to the network, including paths to resources under the Fileply origin.
const white = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC';
const whiteTGA = 'data:application/octet-stream;base64,AAACAAAAAAAAAAAAAQABABgA////';
export async function readScene(file, ext, signal) {
  const data = ext === 'dae' ? await file.text() : await file.arrayBuffer();
  signal?.throwIfAborted();
  const manager = new LoadingManager();
  const images = new Set();
  manager.createTextureURL = blob => {
    const url = URL.createObjectURL(blob);
    images.add(url);
    return url;
  };
  manager.setURLModifier(url => {
    if (images.has(url) || /^data:image\/(?:png|jpe?g|webp|bmp|gif);base64,/i.test(url)) return url;
    return ext === 'dae' && /\.tga$/i.test(url) ? whiteTGA : white;
  });
  // LoadingManager's final itemEnd covers asynchronous texture decoding.
  // The renderer draws on demand, so wait for those pixels before first draw.
  const ready = new Promise(resolve => { manager.onLoad = resolve; });
  manager.itemStart('scene');
  try {
    let model;
    if (ext === 'dae') {
      if (/<!DOCTYPE|<!ENTITY/i.test(data)) throw Error('invalid');
      model = new ColladaLoader(manager).parse(data, '').scene;
      // ColladaLoader already converts distances to metres. Defer its Z-up
      // rotation until after measuring in the original X, Y, Z order.
      if (model.rotation.x === -Math.PI / 2) {
        model.rotation.x = 0;
        model.userData.zUp = true;
      }
    } else if (ext === 'fbx') {
      model = new FBXLoader(manager).parse(data, '');
      const cm = Number(model.userData.unitScaleFactor ?? 1);
      if (!Number.isFinite(cm) || cm <= 0) throw Error('invalid');
      if (model.animations.length) {
        // A clip can drive the FBX root's own scale. Keep conversion to
        // millimetres outside the animated hierarchy.
        const source = model;
        model = new Group();
        model.add(source);
        model.animations = source.animations;
        model.userData.upAxis = source.userData.upAxis;
      }
      model.scale.multiplyScalar(cm * 10);
      model.userData.zUp = Number(model.userData.upAxis) === 2;
    } else {
      const view = new DataView(data);
      if (view.getUint16(0, true) !== 0x4d4d || view.getUint32(2, true) !== data.byteLength) throw Error('invalid');
      model = new TDSLoader(manager).parse(data, '');
    }
    manager.itemEnd('scene');
    await ready;
    model.traverse(part => {
      if (!part.isMesh) return;
      if (!part.geometry.hasAttribute('normal')) part.geometry.computeVertexNormals();
      for (const material of [part.material].flat()) {
        material.side = DoubleSide;
        material.wireframe = false;
        for (const [name, map] of Object.entries(material)) {
          if (!map?.isTexture || (map.image && map.image.src !== white && map.image.naturalWidth !== 0)) continue;
          map.dispose();
          material[name] = null;
          if (name === 'map' && material.color?.getHex() === 0xffffff) material.color.setHex(0x8ba9c8);
        }
      }
    });
    return model;
  } finally {
    images.forEach(url => URL.revokeObjectURL(url));
  }
}
