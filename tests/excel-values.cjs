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
      const { PDFDocument } = await lib.pdflib(),
        pdf = await PDFDocument.create();
      const pg = pdf.addPage([560, 400]);
      for (const [r, row] of [
        ['Date', 'Rate', 'Price', 'Code'],
        ['2026-10-05', '12.50%', '$1,230.40', '001'],
        ['2025-02-29', '0%', '-500', '008'],
      ].entries())
        for (const [i, s] of row.entries()) pg.drawText(s, { x: 25 + 130 * i, y: 330 - r * 55, size: 14 });
      const f = new File([await pdf.save()], 'test.pdf');
      const XLSX = await lib.xlsx();
      const rows = [];
      for (const typed of [true, false]) {
        const [out] = await PS.run('pdf-to-xlsx', [f], { typed, style: true });
        const data = await out.blob.arrayBuffer(),
          z = await (await lib.jszip()).loadAsync(data);
        const book = XLSX.read(data, { cellNF: true }),
          sheet = book.Sheets[book.SheetNames[0]];
        const styles = await z.file('xl/styles.xml').async('string');
        rows.push([
          sheet.A2.v,
          sheet.A2.w,
          sheet.B2.v,
          sheet.C2.v,
          sheet.D2.v,
          sheet.A3.v,
          styles.includes('wrapText="1"'),
          styles.includes('style="thin"'),
        ]);
      }
      return rows;
    });
    console.log(result);
    assert.deepEqual(result[0], [46300, '2026-10-05', 0.125, 1230.4, '001', '2025-02-29', true, true]);
    assert.deepEqual(result[1].slice(0, 5), ['2026-10-05', '2026-10-05', '12.50%', '$1,230.40', '001']);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
