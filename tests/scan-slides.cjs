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
    // A tilted page with a dark heading and a table. The words become text where they stand, and nothing of them stays.
    const tilted = await p.evaluate(async () => {
      const { lib } = await import('./js/core/libs.js');
      const { PDFDocument } = await lib.pdflib();
      const pdf = await PDFDocument.create();
      const c = document.createElement('canvas');
      c.width = 1654;
      c.height = 1200;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.fillStyle = 'white';
      g.fillRect(0, 0, c.width, c.height);
      g.rotate(0.014);
      g.fillStyle = 'navy';
      g.fillRect(150, 120, 1300, 110);
      g.font = 'bold 48px Arial';
      g.fillStyle = 'white';
      g.fillText('Annual report', 500, 192);
      g.fillStyle = 'black';
      g.font = '30px Arial';
      const rows = [['Region', 'Orders', 'Total'], ['North', '1204', '2522'], ['South', '1318', '1743']], places = [];
      rows.forEach((row, r) => row.forEach((text, k) => {
        g.strokeRect(150 + k * 433, 400 + r * 70, 433, 70);
        g.fillText(text, 180 + k * 433, 446 + r * 70);
        places.push([180 + k * 433, 446 + r * 70, g.measureText(text).width]);
      }));
      g.resetTransform();
      const png = await pdf.embedPng(c.toDataURL());
      pdf.addPage([595, 432]).drawImage(png, { width: 595, height: 432 });
      const tool = (await import('./js/tools/pdf-to-pptx.js')).default;
      const r = await tool.run({ files: [new File([await pdf.save()], 'tilted.pdf')], opts: { mode: 'editable', recognize: 'eng', dpi: 144 }, progress() {} });
      const z = await (await lib.jszip()).loadAsync(r.blob);
      const xml = new DOMParser().parseFromString(await z.file('ppt/slides/slide1.xml').async('string'), 'application/xml');
      const slide = await z.file('ppt/presentation.xml').async('string');
      const [, cx] = slide.match(/<p:sldSz cx="(\d+)"/);
      const words = [...xml.getElementsByTagName('p:sp')].map((node) => ({
        text: node.textContent.trim(),
        x: (+node.getElementsByTagName('a:off')[0].getAttribute('x') / cx) * c.width,
        color: node.getElementsByTagName('a:srgbClr')[0].getAttribute('val'),
      }));
      const img = await createImageBitmap(await z.file(Object.keys(z.files).find((x) => x.startsWith('ppt/media/') && !z.files[x].dir)).async('blob'));
      g.drawImage(img, 0, 0, c.width, c.height);
      // How many dark points are left where the words of the table stood.
      const left = places.map(([x, y, w]) => {
        let dark = 0;
        for (let dx = 0; dx < w; dx++)
          for (let dy = -22; dy < 0; dy++) {
            const [px, py] = [x + dx - 0.014 * (y + dy), y + dy + 0.014 * (x + dx)].map(Math.round);
            if (g.getImageData(px, py, 1, 1).data[0] < 128) dark++;
          }
        return dark;
      });
      return { words, left, at: places.map(([x, y]) => x - 0.014 * y), bar: [...g.getImageData(700, 170, 1, 1).data] };
    });
    assert.deepEqual(tilted.words.map(({ text }) => text), ['Annual', 'report', 'Region', 'Orders', 'Total', 'North', '1204', '2522', 'South', '1318', '1743']);
    assert.ok(tilted.words.slice(2).every(({ x }, i) => Math.abs(x - tilted.at[i]) < 8), 'every word stands in its place');
    assert.deepEqual(tilted.left, Array(9).fill(0), 'and its letters are gone from the picture');
    assert.match(tilted.words[0].color, /^F[\dA-F]F[\dA-F]F[\dA-F]$/i, 'white letters stay white');
    assert.ok(tilted.bar[2] > 100 && tilted.bar[0] < 40, 'on their dark heading');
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
