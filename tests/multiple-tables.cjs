const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage();
    await p.goto(base + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    const { result, sizes, tables } = await p.evaluate(async () => {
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
      // A sentence above a table is as wide as its columns, but it belongs into one cell.
      const report = pdf.addPage([600, 400]);
      report.drawText('Visitors of the library went up by 12.4% in the last year. The evening hours were busy.', { x: 60, y: 300, size: 12 });
      for (const y of [200, 230, 260]) report.drawLine({ start: { x: 60, y }, end: { x: 540, y }, thickness: 1 });
      for (const x of [60, 220, 380, 540]) report.drawLine({ start: { x, y: 200 }, end: { x, y: 260 }, thickness: 1 });
      [['Hours', '2024', '2025'], ['Evening', '410', '532']].forEach((row, r) =>
        row.forEach((text, c) => report.drawText(text, { x: 70 + c * 160, y: 240 - r * 30, size: 12 })));
      // A spreadsheet without lines: headings at the left, numbers at the right, and hardly a gap between them.
      const sheet = pdf.addPage([600, 400]);
      const branches = [
        ['Seoul', 32190, 78678, 'Kim'], ['Busan', 8301, 77133, 'Lee'], ['Daegu', 73192, 3171, 'Kim'],
        ['Jeju', 695, 52109, 'Lee'], ['Ulsan', 78476, 6608, 'Kim'], ['Suwon', 59277, 18583, 'Lee'],
      ];
      ['Name', 'Jan', 'Feb', 'Owner'].forEach((text, c) => sheet.drawText(text, { x: [60, 97, 132, 166][c], y: 300, size: 10 }));
      branches.forEach((row, r) => row.forEach((value, c) => sheet.drawText(String(value),
        { x: typeof value === 'number' ? 93 + c * 35 - String(value).length * 5.56 : c ? 166 : 60, y: 287 - r * 13, size: 10 })));
      const files = [new File([await pdf.save()], 'tables.pdf')];
      const tool = (await import('./js/tools/pdf-to-xlsx.js')).default;
      const { bytes } = await tool.run({ files, opts: { recognize: 'eng', rules: true }, progress() {} });
      const X = await lib.xlsx(),
        wb = X.read(bytes);
      // Pages of another size get their own section in a Word file.
      const word = (await import('./js/tools/pdf-to-docx.js')).default;
      const { blob } = await word.run({ files, opts: { mode: 'rich', pages: '' }, progress() {} });
      const xml = await (await (await lib.jszip()).loadAsync(blob)).file('word/document.xml').async('string');
      const all = (name) => [...new DOMParser().parseFromString(xml, 'application/xml').getElementsByTagName(name)];
      const sizes = all('w:pgSz').map((e) => e.getAttribute('w:w') + '×' + e.getAttribute('w:h'));
      const tables = all('w:tbl').map((e) => [...e.getElementsByTagName('w:tr')].map((row) => [...row.getElementsByTagName('w:tc')].map((cell) => cell.textContent)));
      const result = wb.SheetNames.map((n) => {
        const sheet = wb.Sheets[n];
        return {
          grid: X.utils.sheet_to_json(sheet, { header: 1 }),
          merges: sheet['!merges']?.map((m) => X.utils.encode_range(m)),
        };
      });
      return { result, sizes, tables };
    });
    console.log(JSON.stringify({ result, sizes, tables }));
    assert.deepEqual(result[0].merges, ['A1:B1', 'A3:B3', 'A5:B5']);
    assert.deepEqual(
      result[0].grid.map((row) => row[0]),
      ['One', 110, 'Two', 110, 'Three', 110],
    );
    assert.deepEqual(result[1].merges, ['A1:B1']);
    assert.equal(result[1].grid[1][1], 125);
    assert.equal(result[1].grid[2][0], 'BANANA');
    assert.deepEqual(result[2].grid, [
      ['Visitors of the library went up by 12.4% in the last year. The evening hours were busy.'],
      ['Hours', 2024, 2025],
      ['Evening', 410, 532],
    ]);
    assert.deepEqual(result[3].grid[0], ['Name', 'Jan', 'Feb', 'Owner']);
    assert.deepEqual(result[3].grid.slice(1, 3), [['Seoul', 32190, 78678, 'Kim'], ['Busan', 8301, 77133, 'Lee']]);
    assert.equal(result[3].grid.length, 7);
    assert.deepEqual(sizes, ['12000×8000', '8640×5760', '12000×8000']);
    assert.equal(tables.length, 5);
    assert.deepEqual(tables.at(-1).slice(0, 2), [['Name', 'Jan', 'Feb', 'Owner'], ['Seoul', '32190', '78678', 'Kim']]);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
