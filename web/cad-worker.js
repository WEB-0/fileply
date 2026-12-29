// Load OCCT only when a CAD file is selected. workerTask frees its WASM heap
// on completion, cancellation or timeout.
const base = 'https://cdn.jsdelivr.net/npm/occt-import-js@0.0.23/dist/';
function transform(positions, m) {
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    for (let j = 0; j < 3; j++)
      positions[i + j] = m[j] * x + m[j + 4] * y + m[j + 8] * z + m[j + 12];
  }
}

self.onmessage = async ({ data: { file, ext, shapes } }) => {
  try {
    importScripts(base + 'occt-import-js.js');
    const api = await self.occtimportjs({ locateFile: name => base + name });
    const method = { stp: 'ReadStepFile', step: 'ReadStepFile', igs: 'ReadIgesFile', iges: 'ReadIgesFile', brep: 'ReadBrepFile' }[ext];
    const meshes = [];
    let vertices = 0, indices = 0;
    // Reuse one OCCT instance and one geometry budget for a FreeCAD assembly.
    for (const shape of shapes || [{ file }]) {
      const result = api[method](new Uint8Array(await shape.file.arrayBuffer()), null);
      if (!result.success) return self.postMessage({ failure: 'invalid' });
      for (const mesh of result.meshes) {
        vertices += mesh.attributes.position.array.length / 3;
        indices += mesh.index.array.length;
        if (vertices > 3000000 || indices > 3000000) return self.postMessage({ failure: 'limit' });
        const positions = Float32Array.from(mesh.attributes.position.array);
        if (shape.matrix) transform(positions, shape.matrix);
        meshes.push({ positions, indices: Uint32Array.from(mesh.index.array), color: shape.color || mesh.color });
      }
    }
    self.postMessage({ meshes }, meshes.flatMap(m => [m.positions.buffer, m.indices.buffer]));
  } catch {
    self.postMessage({ failure: 'cad' });
  }
};
