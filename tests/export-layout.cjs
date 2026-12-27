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
      const { PDFDocument, rgb, degrees } = await lib.pdflib();
      const pdf = await PDFDocument.create();
      for (let i = 0; i < 3; i++) {
        const pg = pdf.addPage([400, 300]);
        if (i === 2) {
          pg.drawText('2026 Summary', { x: 30, y: 260, size: 16 });
          pg.drawText('Source A', { x: 30, y: 40, size: 12 });
        }
        const line = (x, y, u, v) => pg.drawLine({ start: { x, y }, end: { x: u, y: v }, thickness: 1 });
        for (const x of [30, 130, 230, 330]) line(x, 80, x, x === 130 ? 180 : 230);
        for (const y of [80, 130, 180, 230]) line(y === 130 ? 130 : 30, y, 330, y);
        for (const [str, x, y] of [
          ['Merged', 50, 200],
          ['A', 260, 200],
          ['Both', 55, 140],
          ['123', 150, 150],
          ['001', 250, 95],
        ])
          pg.drawText(str, { x, y, size: 16, color: rgb(0.8, 0.1, 0.1) });
      }
      pdf.addPage([400, 300]).drawText('Vertical', { x: 150, y: 40, rotate: degrees(90) });
      const files = [new File([await pdf.save()], 'layout.pdf')];
      async function run(id, opts) {
        return (await import('./js/tools/pdf-to-' + id + '.js')).default.run({ files, opts, progress() {} });
      }
      const ppt = await run('pptx', { mode: 'editable', dpi: 150 });
      const zip = await (await lib.jszip()).loadAsync(ppt.blob);
      const xml = (n) => zip.file('ppt/slides/slide' + n + '.xml').async('string');
      const media = Object.keys(zip.files).find((x) => x.startsWith('ppt/media/') && !zip.files[x].dir);
      const img = await createImageBitmap(await zip.file(media).async('blob'));
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const bg = ctx.getImageData(90, 160, 160, 70).data;
      const xlsx = await run('xlsx', { sheets: 'one', pages: '1-3' });
      const XLSX = await lib.xlsx();
      const wb = XLSX.read(xlsx.bytes);
      const ws = wb.Sheets[wb.SheetNames[0]];
      return {
        note: ppt.note,
        title: (await xml(1)).includes('<a:t>Merged</a:t>'),
        vertical: (await xml(4)).includes('<a:t>Vertical') && (await xml(4)).includes('rot="16200000"'),
        white: bg.every((n) => n > 230),
        merges: ws['!merges']?.map((m) => XLSX.utils.encode_range(m)),
        captions: [ws.A7?.v, ws.A11?.v],
        num: ws.B2?.v,
        code: ws.C6?.v,
      };
    });
    console.log(result);
    assert.ok(result.title && result.vertical && result.white);
    assert.deepEqual(result.merges?.sort(), ['A1:B1', 'A2:A3', 'A4:B4', 'A5:A6', 'A8:B8', 'A9:A10']);
    assert.deepEqual(result.captions, ['2026 Summary', 'Source A']);
    assert.equal(result.num, 123);
    assert.equal(result.code, '001');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
