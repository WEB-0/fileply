const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await b.newPage();
    await p.goto((process.argv[2] || 'http://127.0.0.1:4173/') + '?dev&lang=en');
    await p.waitForFunction(() => window.PS);
    const result = await p.evaluate(async () => {
      const { lib } = await import('./js/core/libs.js');
      const { PDFDocument, rgb } = await lib.pdflib(),
        pdf = await PDFDocument.create();
      const pg = pdf.addPage([480, 360]);
      const rect = (x, y, width, height, color) => pg.drawRectangle({ x, y, width, height, color });
      rect(30, 170, 240, 120, rgb(0.2, 0.4, 0.6));
      const line = (x, y, X, Y) => pg.drawLine({ start: { x, y }, end: { x: X, y: Y }, thickness: 1 });
      for (const x of [30, 270, 390]) line(x, 110, x, 290);
      for (const y of [110, 170, 290]) line(30, y, 390, y);
      line(150, 110, 150, 170);
      line(270, 230, 390, 230);
      pg.drawText('Combined', { x: 100, y: 225, size: 14, color: rgb(1, 1, 1) });
      for (const [x, y, t] of [
        [280, 250, 'North'],
        [280, 185, 'South'],
        [45, 130, 'A'],
        [160, 130, 'B'],
        [280, 130, 'C'],
      ])
        pg.drawText(t, { x, y, size: 14 });
      rect(40, 35, 90, 35, rgb(0.9, 0.2, 0.1));
      rect(85, 24, 85, 28, rgb(0.1, 0.2, 0.9));
      pg.drawCircle({ x: 320, y: 40, size: 16, color: rgb(0.2, 0.8, 0.9) });
      const [out] = await PS.run('pdf-to-pptx', [new File([await pdf.save()], 'merged.pdf')], {
        mode: 'editable',
        objects: true,
        dpi: 150,
      });
      const zip = await (await lib.jszip()).loadAsync(out.blob);
      const xml = await zip.file('ppt/slides/slide1.xml').async('string');
      const dom = new DOMParser().parseFromString(xml, 'application/xml');
      const nodes = (name, root = dom) => Array.from(root.getElementsByTagNameNS('*', name));
      const tc = nodes('tc')[0],
        colors = tc ? nodes('srgbClr', tc).map((c) => c.getAttribute('val').toLowerCase()) : [];
      return {
        rows: nodes('tr').map((row) => nodes('tc', row).length),
        grid: nodes('gridCol').length,
        span: tc && [tc.getAttribute('rowSpan'), tc.getAttribute('gridSpan')],
        merged: nodes('tc').filter((c) => c.hasAttribute('vMerge') || c.hasAttribute('hMerge')).length,
        colors,
        copy: xml.split('Combined').length - 1,
        images: nodes('pic').length,
        label: out.note,
      };
    });
    console.log(result);
    assert.deepEqual(result.rows, [3, 3, 3]);
    assert.equal(result.grid, 3);
    assert.deepEqual(result.span, ['2', '2']);
    assert.equal(result.merged, 3);
    assert.ok(result.colors.includes('336699') && result.colors.includes('ffffff'));
    assert.equal(result.copy, 1);
    assert.equal(result.images, 3);
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
