// Rebuild the shared Three.js subset from the repository root with
// npm install --no-save --package-lock=false three@0.180.0 esbuild@0.28.2 fflate@0.8.2 meshoptimizer@0.25.0
// node scripts/viewer-engine.mjs
import { build } from 'esbuild';
import { copyFile, readFile } from 'node:fs/promises';

const entries = {
  three: `
    export {
      AnimationClip, AnimationMixer, PropertyBinding, VectorKeyframeTrack,
      Box3, BufferAttribute, BufferGeometry, CanvasTexture, CylinderGeometry, DirectionalLight,
      DoubleSide, Group, HemisphereLight, Line, LineBasicMaterial, LoadingManager, Mesh, MeshBasicMaterial, MeshStandardMaterial,
      LineSegments, Matrix4, OrthographicCamera, Plane, Quaternion, Raycaster, Vector2,
      PerspectiveCamera, PlaneGeometry, PMREMGenerator, Points, PointsMaterial,
      Scene, ShaderMaterial, SphereGeometry, TorusGeometry, Vector3, WebGLRenderer
    } from 'three';
    export { OrbitControls } from 'three/addons/controls/OrbitControls.js';
    export { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
    export { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
    export { STLLoader } from 'three/addons/loaders/STLLoader.js';
    export { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
    export { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
    export { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
  `,
  'scene-loaders': `
    export { ColladaLoader } from 'three/addons/loaders/ColladaLoader.js';
    export { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
    export { TDSLoader } from 'three/addons/loaders/TDSLoader.js';
  `,
  'gltf-exporter': `
    export { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
    export { clone as cloneModel } from 'three/addons/utils/SkeletonUtils.js';
    export { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
    export { BoxGeometry, CapsuleGeometry, EdgesGeometry, WireframeGeometry } from 'three';
    export { zipSync, strToU8 } from 'fflate';
  `,
};

// Keep changes to the pinned upstream sources explicit and fail on version drift.
function replace(source, before, after) {
  if (source.split(before).length !== 2) throw Error('Check the installed Three.js version: ' + before);
  return source.replace(before, after);
}

await build({
  entryPoints: Object.fromEntries(Object.keys(entries).map(name => [name, 'viewer:' + name])),
  outdir:'js/studio', chunkNames:'three-shared', splitting:true,
  bundle:true, minify:true, format:'esm', target:'es2022',
  banner: { js: '/*! Three.js 0.180.0 | MIT | Copyright 2010-2025 three.js authors | see three-LICENSE.txt */' },
  plugins:[{
    name:'viewer',
    setup(api) {
      api.onResolve({filter:/^viewer:/}, ({path}) => ({path:path.slice(7), namespace:'viewer'}));
      api.onLoad({filter:/.*/, namespace:'viewer'}, ({path}) => ({contents:entries[path], resolveDir:process.cwd()}));
      api.onLoad({filter:/TDSLoader\.js$/}, async ({path}) => {
        // A zero-sized subchunk would keep the 3DS parser on the same byte forever.
        const src = await readFile(path, 'utf8');
        return {contents:replace(src, 'this.position += next.size;', `
          if (next.size < 6 || next.end > this.end) return null;
          this.position += next.size;`)};
      });
      api.onLoad({filter:/FBXLoader\.js$/}, async ({path}) => {
        // Keep embedded image URLs scoped to this file and release global parser
        // references when the user switches to another model or tool.
        let src = await readFile(path, 'utf8');
        src = replace(src, 'window.URL.createObjectURL(', 'this.manager.createTextureURL(');
        src = replace(src, 'parse( FBXBuffer, path ) {', 'parse( FBXBuffer, path ) { try {');
        src = replace(src, 'return new FBXTreeParser( textureLoader, this.manager ).parse( fbxTree );', `
          const result = new FBXTreeParser( textureLoader, this.manager ).parse( fbxTree );
          result.userData.upAxis = fbxTree.GlobalSettings?.UpAxis?.value;
          result.userData.unitScaleFactor = fbxTree.GlobalSettings?.UnitScaleFactor?.value;
          return result;
        } finally { sceneGraph = fbxTree = connections = null; }`);
        return {contents:src};
      });
    },
  }],
});
await copyFile('node_modules/three/LICENSE', 'js/studio/three-LICENSE.txt');
await copyFile('node_modules/fflate/LICENSE', 'js/studio/fflate-LICENSE.txt');
await copyFile('node_modules/meshoptimizer/meshopt_simplifier.module.js', 'js/studio/meshopt.js');
await copyFile('node_modules/meshoptimizer/LICENSE.md', 'js/studio/meshopt-LICENSE.txt');
