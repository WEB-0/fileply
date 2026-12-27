const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage();
    await p.goto(base + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    const out = await p.evaluate(async () => {
      const { lib } = await import('./js/core/libs.js');
      const { PDFDocument } = await lib.pdflib();
      const pdf = await PDFDocument.create();
      const c = document.createElement('canvas');
      c.width = 1200;
      c.height = 650;
      const g = c.getContext('2d');
      g.fillStyle = 'white';
      g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = 'black';
      g.font = 'bold 76px Arial';
      g.fillText('SUMMER REPORT', 80, 170);
      g.fillText('TOTAL SALES', 80, 320);
      g.fillStyle = 'navy';
      g.fillRect(90, 440, 650, 70);
      const png = await pdf.embedPng(c.toDataURL());
      pdf.addPage([600, 325]).drawImage(png, { width: 600, height: 325 });
      const files = [new File([await pdf.save()], 'scan.pdf')];
      const tool = (await import('./js/tools/pdf-to-pptx.js')).default;
      const notes = [];
      for (const recognize of ['off', 'eng']) {
        const r = await tool.run({ files, opts: { mode: 'editable', recognize, dpi: 144 }, progress() {} });
        const z = await (await lib.jszip()).loadAsync(r.blob);
        const xml = await z.file('ppt/slides/slide1.xml').async('string');
        const img = await createImageBitmap(
          await z
            .file(Object.keys(z.files).find((x) => x.startsWith('ppt/media/') && !z.files[x].dir))
            .async('blob'),
        );
        g.drawImage(img, 0, 0);
        const bg = g.getImageData(75, 90, 375, 100).data;
        notes.push([
          r.note,
          xml.includes('<a:t>SUMMER'),
          bg.every((n) => n > 225),
          g.getImageData(100, 460, 1, 1).data[2] > 100,
        ]);
      }
      return notes;
    });
    console.log(out);
    assert.deepEqual(
      out.map((r) => r.slice(1)),
      [
        [false, false, true],
        [true, true, true],
      ],
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
