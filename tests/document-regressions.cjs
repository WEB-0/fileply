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
      // Two other merges have hidden anchors. Their text stays visible in the
      // remaining cells, but the values left under a merge never appear.
      const sheet = u.aoa_to_sheet([]);
      u.sheet_add_aoa(sheet, [
        ['공개', '비공개 열', '비공개 병합', '제목', '번호'],
        ['비공개 행', null, null, '세로 병합', null],
        [null, null, null, '비공개 하위 행', 7],
        [0, '가로 병합', '비공개 하위 열', '<가&나>', 987654321],
      ], { origin: 'B2' });
      sheet['!ref'] = 'B2:F5';
      sheet['!rows'] = [null, null, { hidden: true }];
      sheet['!cols'] = [null, null, { hidden: true }];
      sheet['!merges'] = ['B2:D4', 'E3:E4', 'C5:D5'].map(r => u.decode_range(r));
      sheet.F4.z = '000';
      sheet.F5.z = ';;;'; // The raw number must not leak through data-v.
      sheet.E2.l = { Target: 'https://example.com/' };
      const hidden = () => u.aoa_to_sheet([['비공개 내용']]);
      const onlyHidden = hidden();
      onlyHidden['!rows'] = [{ hidden: true }];
      const primary = file([['비공개 시트', hidden(), 1], ['표', sheet],
        ['비공개 매우 숨김', hidden(), 2], ['비공개 행만', onlyHidden]]);
      // Like Google Sheets: no stored range and a formatted blank cell at J5,
      // which must not add columns. Rich text in a visible cell is kept.
      const zip = await (await PS.lib.jszip()).loadAsync(primary);
      const path = 'xl/worksheets/sheet2.xml';
      const xml = (await zip.file(path).async('string')).replace(/<dimension[^>]*>/, '')
        .replace(/<c r="B2"[^>]*>.*?<\/c>/, '<c r="B2" t="inlineStr"><is><r><rPr><b/></rPr><t>공개</t></r></is></c>')
        .replace('</row></sheetData>', '<c r="J5" s="1"/></row></sheetData>');
      zip.file(path, xml);
      const edited = new File([await zip.generateAsync({ type: 'uint8array' })], primary.name);
      let rejected = false;
      try { await toHtml(file([['표', onlyHidden]])); }
      catch (e) { rejected = e instanceof UserError; }
      const legacy = u.aoa_to_sheet([['자료', '비공개 열', '비공개 너비 0', '끝']]);
      legacy['!cols'] = [{ width: 9 }, { width: 9, hidden: true }, { width: 0 }, { width: 9 }];
      const xls = await toHtml(file([['표', legacy]], 'xls'));
      // Excel stores hidden rows and columns this way in a web page named .xls.
      const web = await toHtml(new File([`<table><col><col style='display:none' span=2><col>
        <tr><td>웹</td><td>비공개</td><td>비공개</td><td>열</td></tr>
        <tr height=0 style='display:none'><td>비공개 행</td></tr>
        <tr><td colspan=4>웹 병합</td></tr></table>`], '명단.xls'));
      const csv = await toHtml(new File([Uint8Array.of(48, 48, 49, 44, 0xb0, 0xa1)], '명단.csv'));
      PS.go('doc-to-pdf', [edited]);
      return {
        rejected, xls: xls.html, web: web.html, csv: csv.html,
        strings: [
          new TextEncoder().encode('가'), Uint8Array.of(0xef, 0xbb, 0xbf, 0xea, 0xb0, 0x80),
          Uint8Array.of(0xff, 0xfe, 0, 0xac), Uint8Array.of(0xfe, 0xff, 0xac, 0),
          Uint8Array.of(0x8c, 0x63), // CP949 extension outside KS X 1001
        ].map(bytes => decodeText(bytes)),
      };
    });
    assert.equal(result.rejected, true);
    assert.match(result.xls, /자료.*끝/s);
    assert.doesNotMatch(result.xls, /비공개/);
    assert.match(result.web, />웹<.*>열<.*colspan="2".*>웹 병합</s);
    assert.doesNotMatch(result.web, /비공개/);
    assert.match(result.csv, />001<.*>가</s);
    assert.deepEqual(result.strings, ['가', '가', '가', '가', '똠']);
    const frame = page.frameLocator('.cv-doc-frame');
    await frame.locator('table').first().waitFor();
    assert.doesNotMatch(await page.locator('.cv-doc-frame').getAttribute('srcdoc'), /비공개|987654321/);
    const table = await frame.locator('table').evaluate(el => Array.from(el.rows,
      row => Array.from(row.cells, cell => [cell.textContent, cell.rowSpan, cell.colSpan])));
    assert.deepEqual(table, [
      [['공개', 2, 2], ['제목', 1, 1], ['번호', 1, 1]],
      [['세로 병합', 1, 1], ['007', 1, 1]],
      [['0', 1, 1], ['가로 병합', 1, 1], ['<가&나>', 1, 1], ['', 1, 1]],
    ]);
    assert.equal(await frame.locator('b').textContent(), '공개');
    assert.equal(await frame.locator('a').getAttribute('href'), 'https://example.com/');
    console.log('Excel print preview excludes hidden sheets, rows and columns and keeps visible merges, links and rich text.');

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
