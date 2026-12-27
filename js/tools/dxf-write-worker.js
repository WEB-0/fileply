// The CLI runs with no access to host paths. Only exchange the two drawing files.
const base = new URL('../../vendor/dxf2dwg/', self.location.href);
self.onmessage = async ({ data: file }) => {
  try {
    importScripts(new URL('dxf2dwg.js', base).href);
    let failed = false;
    const cli = await DxfConverter({
      print: () => {},
      printErr: (line) => {
        if (line.includes('ERROR:')) failed = true;
      },
      locateFile: (path) => new URL(path, base).href,
    });
    cli.FS.writeFile('in.dxf', new Uint8Array(await file.arrayBuffer()));
    const status = cli.callMain(['--as', 'r2000', '-o', 'out.dwg', 'in.dxf']);
    const bytes = cli.FS.readFile('out.dwg');
    if (failed || status || new TextDecoder().decode(bytes.subarray(0, 6)) !== 'AC1015') throw Error();
    self.postMessage({ bytes }, [bytes.buffer]);
  } catch (e) {
    self.postMessage({
      error: [
        'DWG 생성 실패. 원본 CAD에서 일반 텍스트 DXF로 저장해 보세요.',
        'DWG export failed. Try saving a text DXF from your CAD program.',
      ],
    });
  }
};
