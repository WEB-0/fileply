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
      const { PDFDocument } = await lib.pdflib();
      const pdf = await PDFDocument.create();
      const page = pdf.addPage([600, 400]);
      for (const [x, y, title] of [
        [30, 200, 'One'],
        [330, 200, 'Two'],
        [30, 32, 'Three'],
      ]) {
        const line = (a, b, c, d) =>
          page.drawLine({ start: { x: x + a, y: y + b }, end: { x: x + c, y: y + d }, thickness: 1 });
        for (const i of [0, 50, 100]) line(0, i, 240, i);
        for (const i of [0, 120, 240]) line(i, 0, i, i === 120 ? 50 : 100);
        page.drawText(title, { x: x + 15, y: y + 65, size: 14 });
        page.drawText('110', { x: x + 15, y: y + 18, size: 14 });
        page.drawText('220', { x: x + 135, y: y + 18, size: 14 });
      }
      const c = document.createElement('canvas');
      c.width = 1200;
      c.height = 800;
      const g = c.getContext('2d');
      g.fillStyle = 'white';
      g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = 'black';
      g.lineWidth = 4;
      g.font = 'bold 64px Arial';
      g.strokeRect(60, 75, 1080, 600);
      for (const y of [275, 475]) g.fillRect(60, y - 2, 1080, 4);
      g.fillRect(598, 275, 4, 400);
      g.fillText('TOTAL SALES', 160, 205);
      for (const [v, x, y] of [
        ['APPLE', 135, 400],
        ['BANANA', 135, 600],
        ['125', 715, 400],
        ['230', 715, 600],
      ])
        g.fillText(v, x, y);
      const png = await pdf.embedPng(c.toDataURL());
      pdf.addPage([432, 288]).drawImage(png, { width: 432, height: 288 });
      const files = [new File([await pdf.save()], 'tables.pdf')];
      const tool = (await import('./js/tools/pdf-to-xlsx.js')).default;
      const { bytes } = await tool.run({ files, opts: { recognize: 'eng', rules: true }, progress() {} });
      const X = await lib.xlsx(),
        wb = X.read(bytes);
      return wb.SheetNames.map((n) => {
        const sheet = wb.Sheets[n];
        return {
          grid: X.utils.sheet_to_json(sheet, { header: 1 }),
          merges: sheet['!merges']?.map((m) => X.utils.encode_range(m)),
        };
      });
    });
    console.log(JSON.stringify(result));
    assert.deepEqual(result[0].merges, ['A1:B1', 'A3:B3', 'A5:B5']);
    assert.deepEqual(
      result[0].grid.map((row) => row[0]),
      ['One', 110, 'Two', 110, 'Three', 110],
    );
    assert.deepEqual(result[1].merges, ['A1:B1']);
    assert.equal(result[1].grid[1][1], 125);
    assert.equal(result[1].grid[2][0], 'BANANA');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
