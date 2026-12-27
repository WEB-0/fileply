// Run the standalone LibreDWG converter in a disposable virtual filesystem.
// Source and license: https://github.com/mlightcad/libredwg-web (GPL-3.0).
const base = 'https://cdn.jsdelivr.net/npm/@mlightcad/libredwg-web@0.10.1';
self.onmessage = async ({ data: file }) => {
  try {
    const { LibreDwg } = await import(base + '/dist/libredwg-web.js');
    const engine = await LibreDwg.create(base + '/wasm');
    const bytes = engine.dwg_write_dxf(await file.arrayBuffer());
    if (!bytes?.length) throw Error();
    self.postMessage({ bytes }, [bytes.buffer]);
  } catch {
    self.postMessage({ error: ['DWG 버전과 파일을 확인하세요. CAD에서 DXF로 저장한 뒤 다시 열어 볼 수 있습니다.',
      'Check the DWG version and file, or save a DXF from your CAD program first.'] });
  }
};
