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
      const { openHwp } = await import('./js/tools/hwp-to-pdf.js');
      const tool = (await import('./js/tools/word-batch.js')).default;
      const D = await lib.docx(),
        zip = await lib.jszip();
      async function photo(color) {
        const c = document.createElement('canvas');
        c.width = 160;
        c.height = 80;
        const g = c.getContext('2d');
        g.fillStyle = color;
        g.fillRect(0, 0, 160, 80);
        const data = await (await new Promise((r) => c.toBlob(r))).arrayBuffer();
        return new D.ImageRun({ type: 'png', data, transformation: { width: 96, height: 48 } });
      }
      const para = new D.Paragraph({
        children: [new D.TextRun('앞'), await photo('red'), new D.TextRun('뒤')],
      });
      const cell = new D.TableCell({ children: [new D.Paragraph({ children: [await photo('blue')] })] });
      const tbl = new D.Table({ rows: [new D.TableRow({ children: [cell] })] });
      const pictures = new D.Paragraph({ children: [await photo('green')] });
      const checks = [];
      for (const children of [[para, tbl], [pictures]]) {
        const input = await D.Packer.toBlob(new D.Document({ sections: [{ children }] }));
        for (const format of ['hwp', 'hwpx']) {
          const [result] = await tool.run({
            files: [new File([input], 'test.docx')],
            opts: { format },
            progress() {},
          });
          const hw = await openHwp(new File([result.bytes], result.name));
          try {
            const pkg = await zip.loadAsync(hw.doc.exportHwpx());
            const xml = await pkg.file('Contents/section0.xml').async('string');
            const imgs = Object.keys(pkg.files).filter((k) => /^BinData\/.+\.png$/i.test(k));
            const actual = [];
            for (const k of imgs) {
              const bmp = await createImageBitmap(await pkg.file(k).async('blob'));
              const g = document.createElement('canvas').getContext('2d');
              g.drawImage(bmp, 0, 0);
              actual.push([...g.getImageData(5, 5, 1, 1).data].slice(0, 3).join(','));
              bmp.close();
            }
            checks.push([
              format,
              actual.sort(),
              xml.includes('width="7200"'),
              children.length === 1 ||
                /앞[\s\S]*?<hp:pic [\s\S]*?뒤[\s\S]*?<hp:tc [\s\S]*?<hp:pic /.test(xml),
            ]);
          } finally {
            hw.doc.free();
          }
        }
      }
      return checks;
    });
    console.log(out);
    for (const [i, [format, colors, size, position]] of out.entries()) {
      assert.deepEqual(colors, i < 2 ? ['0,0,255', '255,0,0'] : ['0,128,0']);
      assert.ok(size && position, format);
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
