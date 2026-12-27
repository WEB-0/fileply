const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage();
    await p.goto(base + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);

    const result = await p.evaluate(async () => {
      const { lib } = await import('./js/core/libs.js');
      const { PDFDocument, rgb } = await lib.pdflib(),
        pdf = await PDFDocument.create();
      const pg = pdf.addPage([500, 400]);
      pg.drawText('Inventory', { x: 50, y: 355, size: 20 });
      const c = document.createElement('canvas');
      c.width = 120;
      c.height = 60;
      const g = c.getContext('2d');
      g.fillStyle = 'navy';
      g.fillRect(0, 0, 120, 60);
      const img = await pdf.embedPng(c.toDataURL());
      pg.drawImage(img, { x: 350, y: 335, width: 80, height: 40 });
      pg.drawRectangle({ x: 50, y: 50, width: 150, height: 35, color: rgb(0.2, 0.7, 0.4) });
      const line = (x, y, X, Y) => pg.drawLine({ start: { x, y }, end: { x: X, y: Y }, thickness: 1 });
      for (const x of [50, 230, 410]) line(x, 140, x, 280);
      for (const y of [140, 210, 280]) line(50, y, 410, y);
      pg.drawText('Code', { x: 60, y: 240, size: 14 });
      pg.drawText('001', { x: 60, y: 172, size: 14 });
      pg.drawText('Item', { x: 240, y: 240, size: 14 });
      pg.drawText('Desk', { x: 240, y: 172, size: 14 });
      const input = new File([await pdf.save()], 'list.pdf');
      const data = [];
      for (const objects of [true, false]) {
        const [out] = await PS.run('pdf-to-pptx', [input], { mode: 'editable', objects, dpi: 150 });
        const zip = await (await lib.jszip()).loadAsync(out.blob);
        const xml = await zip.file('ppt/slides/slide1.xml').async('string');
        const dom = new DOMParser().parseFromString(xml, 'application/xml');
        const bg = await createImageBitmap(
          await zip
            .file(Object.keys(zip.files).find((f) => f.startsWith('ppt/media/') && !zip.files[f].dir))
            .async('blob'),
        );
        c.width = bg.width;
        c.height = bg.height;
        g.drawImage(bg, 0, 0);
        bg.close();
        data.push([
          dom.getElementsByTagNameNS('*', 'pic').length,
          dom.getElementsByTagNameNS('*', 'tbl').length,
          /33b[23]66/i.test(xml) && xml.includes('prst="rect"'),
          xml.split('Desk').length - 1,
          g.getImageData(Math.round(c.width * 0.77), Math.round(c.height * 0.11), 1, 1).data[0] > 220,
          out.note,
        ]);
      }
      return data;
    });
    console.log(result);
    assert.deepEqual(
      result.map((a) => a.slice(0, 5)),
      [
        [2, 1, true, 1, true],
        [1, 0, false, 1, false],
      ],
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
