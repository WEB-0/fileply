// Synthetic fixtures only. With playwright-core and a local Fileply server:
// node tests/document-regressions.cjs http://127.0.0.1:4173/ msedge
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const base = process.argv[2] || 'http://127.0.0.1:4173/';

(async () => {
  const browser = await chromium.launch({ channel: process.argv[3] || 'chrome' });
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(base + '?dev&lang=ko');
    await page.waitForFunction(() => window.PS?.go);
    const result = await page.evaluate(async () => {
      const { toHtml } = await import('./js/tools/doc-to-pdf.js');
      const { decodeText, UserError } = await import('./js/core/files.js');
      const XLSX = await PS.lib.xlsx();
      const u = XLSX.utils;
      function file(sheets, ext = 'xlsx') {
        const book = u.book_new();
        for (const [name, sheet, hidden = 0] of sheets) {
          u.book_append_sheet(book, sheet, name);
          u.book_set_sheet_visibility(book, name, hidden);
        }
        return new File([XLSX.write(book, { type: 'array', bookType: ext })], '명단.' + ext);
      }
      // Start at B2. A visible merge crosses hidden row 3 and column C.
      // Two other merges have hidden anchors and occupied covered cells.
      const sheet = u.aoa_to_sheet([]);
      u.sheet_add_aoa(sheet, [
        ['공개', '비공개 열', '비공개 병합', '제목', '번호'],
        ['비공개 행', null, null, '비공개 기준 행', null],
        [null, null, null, '비공개 하위 행', 7],
        [0, '비공개 기준 열', '비공개 하위 열', '<가&나>', 987654321],
      ], { origin: 'B2' });
      sheet['!ref'] = 'B2:F5';
      sheet['!rows'] = [null, null, { hidden: true }];
      sheet['!cols'] = [null, null, { hidden: true }];
      sheet['!merges'] = ['B2:D4', 'E3:E4', 'C5:D5'].map(r => u.decode_range(r));
      sheet.F4.z = '000';
      sheet.F5.z = ';;;'; // The raw number must not leak through data-v.
      const hidden = () => u.aoa_to_sheet([['비공개 내용']]);
      const onlyHidden = hidden();
      onlyHidden['!rows'] = [{ hidden: true }];
      const primary = file([['비공개 시트', hidden(), 1], ['표', sheet],
        ['비공개 매우 숨김', hidden(), 2], ['비공개 행만', onlyHidden]]);
      let rejected = false;
      try { await toHtml(file([['표', onlyHidden]])); }
      catch (e) { rejected = e instanceof UserError; }
      const legacy = u.aoa_to_sheet([['자료', '비공개 열']]);
      legacy['!cols'] = [{}, { hidden: true }];
      const xls = await toHtml(file([['표', legacy]], 'xls'));
      const csv = await toHtml(new File([Uint8Array.of(48, 48, 49, 44, 0xb0, 0xa1)], '명단.csv'));
      PS.go('doc-to-pdf', [primary]);
      return {
        rejected, xls: xls.html, csv: csv.html,
        strings: [
          new TextEncoder().encode('가'), Uint8Array.of(0xef, 0xbb, 0xbf, 0xea, 0xb0, 0x80),
          Uint8Array.of(0xff, 0xfe, 0, 0xac), Uint8Array.of(0xfe, 0xff, 0xac, 0),
          Uint8Array.of(0x8c, 0x63), // CP949 extension outside KS X 1001
        ].map(bytes => decodeText(bytes)),
      };
    });
    assert.equal(result.rejected, true);
    assert.match(result.xls, /자료/);
    assert.doesNotMatch(result.xls, /비공개/);
    assert.match(result.csv, />001<.*>가</s);
    assert.deepEqual(result.strings, ['가', '가', '가', '가', '똠']);
    const frame = page.frameLocator('.cv-doc-frame');
    await frame.locator('table').first().waitFor();
    assert.doesNotMatch(await page.locator('.cv-doc-frame').getAttribute('srcdoc'), /비공개|987654321/);
    const table = await frame.locator('table').evaluate(el => Array.from(el.rows,
      row => Array.from(row.cells, cell => [cell.textContent, cell.rowSpan, cell.colSpan])));
    assert.deepEqual(table, [
      [['공개', 2, 2], ['제목', 1, 1], ['번호', 1, 1]],
      [['', 1, 1], ['007', 1, 1]],
      [['0', 1, 1], ['', 1, 1], ['<가&나>', 1, 1], ['', 1, 1]],
    ]);
    console.log('Excel print preview excludes hidden sheets, rows, columns and hidden merge anchors.');

    const prints = await page.evaluate(async () => {
      const { stampDocument } = await import('./js/stamp-xlsx.js');
      const { toHtml } = await import('./js/tools/doc-to-pdf.js');
      const canvas = document.createElement('canvas');
      canvas.width = 120;
      canvas.height = 60;
      const context = canvas.getContext('2d');
      context.fillStyle = '#ff0000';
      context.fillRect(20, 20, 20, 20);
      const results = [];
      for (const seal of [true, false]) {
        const file = new File([await stampDocument(canvas, seal)], '서명.xlsx');
        const { html } = await toHtml(file);
        const holder = document.createElement('div');
        holder.innerHTML = html;
        const image = holder.querySelector('img');
        await image.decode();
        context.clearRect(0, 0, 120, 60);
        context.drawImage(image, 0, 0);
        results.push([image.style.width, image.style.height, context.getImageData(0, 0, 1, 1).data[3],
          ...context.getImageData(30, 30, 1, 1).data]);
        const zip = await (await PS.lib.jszip()).loadAsync(file);
        const path = 'xl/drawings/drawing1.xml';
        const xml = await zip.file(path).async('string');
        zip.file(path, xml.replace('fPrintsWithSheet="1"', 'fPrintsWithSheet="0"'));
        const edited = new File([await zip.generateAsync({ type: 'uint8array' })], file.name);
        try { await toHtml(edited); throw Error('Printed a hidden picture'); }
        catch (e) { if (!e.message.includes('그림과 차트')) throw e; }
      }
      return results;
    });
    assert.deepEqual(prints, [
      ['18mm', '9mm', 0, 255, 0, 0, 255], ['25mm', '12.5mm', 0, 255, 0, 0, 255],
    ]);
    console.log('Unedited Fileply XLSX signatures and seals keep their ink, transparency and print size.');

    await page.evaluate(() => PS.go('file-diff'));
    await page.waitForSelector('.tool-body .diff-switch', { state: 'attached' });
    const inputs = page.locator('.tool-body input[type=file]');
    for (const ext of ['txt', 'csv']) {
      for (const [i, bytes] of [[0, [0xb0, 0xa1]], [1, [0xb3, 0xaa]]]) {
        await inputs.nth(i).setInputFiles({
          name: (i ? '수정본.' : '원본.') + ext, mimeType: 'text/' + (ext === 'txt' ? 'plain' : 'csv'),
          buffer: Buffer.from(bytes),
        });
      }
      await page.getByRole('button', { name: '비교하기', exact: true }).click();
      assert.equal(await page.locator('.tool-body pre').textContent(), '- 가\n+ 나\n');
    }
    await inputs.first().setInputFiles({ name:'잘린.txt', mimeType:'text/plain', buffer:Buffer.from([0xb0]) });
    await page.getByRole('button', { name: '비교하기', exact: true }).click();
    await page.getByText(/문자 인코딩을 확인할 수 없어요/).waitFor();
    assert.equal(await page.locator('.tool-body pre').count(), 0);
    assert.deepEqual(errors, []);
    console.log('CP949 TXT/CSV differences, leading zeros and UTF-8/UTF-16 decoding passed.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
