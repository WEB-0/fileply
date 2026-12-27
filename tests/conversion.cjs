// Run with playwright-core and Chrome after starting the development server.
const { chromium } = require('playwright-core');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage();
    page.on('console', m => console.log(m.text()));
    await page.goto((process.argv[2] || 'http://localhost:4173/') + '?dev&lang=ko');
    await page.waitForFunction(() => window.PS?.run);
    await page.evaluate(async () => {
      function ok(condition, label) {
        if (!condition) throw Error(label);
        console.log('✓', label);
      }
      const file = o => new File([o.blob], o.name, { type: o.blob.type });
      const triangle = new File(['v 0 0 0\nv 3 0 0\nv 0 3 0\nf 1 2 3\n'], 'p.obj');
      let model = triangle;
      for (const format of ['stl', 'ply', 'obj']) {
        const [out] = await PS.run('model-convert', [model], { format });
        ok(out.blob.size > 18 && out.note.includes('1'), model.name + ' → ' + out.name);
        model = file(out);
      }
      const dxf = ['0','SECTION','2','ENTITIES','0','LINE','8','0','10','0','20','0',
        '11','100','21','50','0','CIRCLE','8','0','10','50','20','25','40','12','0','ENDSEC','0','EOF',''];
      const dx = new File([dxf.join('\n')], 'drawing.dxf');
      const [drawing] = await PS.run('drawing-convert', [dx], { format: 'svg' });
      ok(drawing.text.includes('L1950') && drawing.text.split('M').length === 3, 'DXF → SVG');
    });
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
