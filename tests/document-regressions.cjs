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

    // Word text can be hidden directly, by a style, by a row or with its anchor.
    const word = await page.evaluate(async () => {
      const { toHtml } = await import('./js/tools/doc-to-pdf.js');
      const batch = (await import('./js/tools/word-batch.js')).default;
      const ebook = (await import('./js/tools/ebook-create.js')).default;
      const JSZip = await PS.lib.jszip();
      const off = '<w:vanish w:val="0"/>', on = '<w:vanish/>';
      const r = (text, props = '') => `<w:r><w:rPr>${props}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`;
      const p = (content, props = '') => `<w:p><w:pPr>${props}</w:pPr>${content}</w:p>`;
      const use = (type, id) => `<w:${type}Style w:val="${id}"/>`;
      const style = (type, id, content) => `<w:style w:type="${type}" w:styleId="${id}"><w:name w:val="${id}"/>${content}</w:style>`;
      const row = (cells, props = '') => `<w:tr><w:trPr>${props}</w:trPr>${cells.map(c => `<w:tc>${p(c)}</w:tc>`).join('')}</w:tr>`;
      const picture = (id, width, extra = '') => `<w:drawing><wp:inline><wp:extent cx="${width * 9525}" cy="190500"/>
        <wp:docPr id="1" name="p" descr="${id}"${extra}/><a:graphic><a:graphicData><pic:pic><pic:blipFill>
        <a:blip r:embed="${id}"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`;
      const box = (text, state) => `<w:r><w:pict><v:shape style="position:absolute;visibility:${state}"><v:textbox><w:txbxContent>${p(r(text))}</w:txbxContent></v:textbox></v:shape></w:pict></w:r>`;
      const field = type => `<w:r><w:rPr>${on}</w:rPr><w:fldChar w:fldCharType="${type}"/></w:r>`;
      const ns = { w: 'schemas.openxmlformats.org/wordprocessingml/2006/main', r: 'schemas.openxmlformats.org/officeDocument/2006/relationships',
        wp: 'schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing', a: 'schemas.openxmlformats.org/drawingml/2006/main',
        pic: 'schemas.openxmlformats.org/drawingml/2006/picture' };
      const part = (name, content) => `<w:${name} ${Object.entries(ns).map(([k, v]) => `xmlns:${k}="http://${v}"`).join(' ')} xmlns:v="urn:schemas-microsoft-com:vml">${content}</w:${name}>`;
      const relations = list => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target, mode = '']) =>
        `<Relationship Id="${id}" Type="http://${ns.r}/${type}" Target="${target}"${mode}/>`).join('')}</Relationships>`;
      const body = [
        p(r('직접 ') + r('비공개', on) + r('꺼 둠 ', off) + r('웹에서만 숨김', '<w:webHidden/>')),
        // A tracked change remembers that this text used to be hidden.
        p(r('예전에만 숨김', '<w:rPrChange w:id="1" w:author="a"><w:rPr><w:vanish/></w:rPr></w:rPrChange>')),
        p(r('비공개', use('r', 'HiddenChild')) + r('글자 스타일 해제', use('r', 'Shown'))),
        p(r('비공개') + r('문단 스타일 해제 ', off) + r('겹쳐서 상쇄', use('r', 'Hidden')), use('p', 'HiddenParagraph')),
        p(`<w:hyperlink r:id="secret">${r('비공개', on)}</w:hyperlink><w:hyperlink r:id="link">${r('링크')}</w:hyperlink>`),
        p(field('begin') + `<w:r><w:instrText> HYPERLINK "https://example.com/field" </w:instrText></w:r>` + field('separate') + r('필드') + field('end') + r(' 뒤')),
        `<w:tbl>${row([r('표'), r('비공개', on)])}${row([r('비공개', on), r('비공개', on)], '<w:hidden/>')}</w:tbl>`,
        p(r('글상자') + box('보이는 상자', 'visible') + box('비공개', 'hidden') + box('비공개 공백', ' hidden;')),
        p(`<w:r>${picture('seen', 80)}</w:r><w:r><w:rPr>${on}</w:rPr>${picture('비공개', 40)}</w:r><w:r>${picture('비공개', 40, ' hidden="1"')}</w:r>`),
        p(r('각주') + '<w:r><w:footnoteReference w:id="2"/></w:r>' + `<w:r><w:rPr>${on}</w:rPr><w:footnoteReference w:id="3"/></w:r>`),
      ].join('');
      const canvas = document.createElement('canvas');
      canvas.width = 160; canvas.height = 40;
      const image = await new Promise(done => canvas.toBlob(done));
      const zip = new JSZip();
      zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="png" ContentType="image/png"/></Types>');
      zip.file('_rels/.rels', relations([['r1', 'officeDocument', 'word/document.xml']]));
      zip.file('word/_rels/document.xml.rels', relations([['seen', 'image', 'a.png'], ['비공개', 'image', 'a.png'],
        ['link', 'hyperlink', 'https://example.com/link', ' TargetMode="External"'], ['secret', 'hyperlink', 'https://secret.example/', ' TargetMode="External"']]));
      zip.file('word/a.png', image);
      zip.file('word/document.xml', part('document', `<w:body>${body}</w:body>`));
      zip.file('word/styles.xml', part('styles', style('character', 'Hidden', `<w:rPr>${on}</w:rPr>`) + style('character', 'HiddenChild', '<w:basedOn w:val="Hidden"/>')
        + style('character', 'Shown', `<w:basedOn w:val="Hidden"/><w:rPr>${off}</w:rPr>`) + style('paragraph', 'HiddenParagraph', `<w:rPr>${on}</w:rPr>`)));
      zip.file('word/footnotes.xml', part('footnotes', [[2, r('주석 ') + r('비공개', on)], [3, r('비공개')]].map(([id, text]) => `<w:footnote w:id="${id}">${p(text)}</w:footnote>`).join('')));
      const file = new File([await zip.generateAsync({ type: 'uint8array' })], '문서.docx');
      const { html } = await toHtml(file);
      const page = document.createElement('div');
      page.innerHTML = html;
      const [hangul] = await batch.run({ files: [file], opts: { format: 'hwpx' }, progress() {} });
      const section = await (await JSZip.loadAsync(hangul.bytes)).file('Contents/section0.xml').async('string');
      const book = await ebook.run({ files: [file], opts: { title: '책', lang: 'ko' }, progress() {} });
      const epub = await JSZip.loadAsync([book].flat()[0].bytes || [book].flat()[0].blob);
      const chapters = await Promise.all(epub.file(/html$/).map(entry => entry.async('string')));
      // Word omits pStyle for the default paragraph style. Direct run formatting wins over both defaults.
      const preview = async (styles, body) => {
        const doc = new JSZip();
        doc.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
        doc.file('_rels/.rels', relations([['r1', 'officeDocument', 'word/document.xml']]));
        doc.file('word/_rels/document.xml.rels', relations([['r2', 'styles', 'styles.xml']]));
        doc.file('word/styles.xml', part('styles', styles));
        doc.file('word/document.xml', part('document', `<w:body>${body}</w:body>`));
        const el = document.createElement('div');
        el.innerHTML = (await toHtml(new File([await doc.generateAsync({ type: 'uint8array' })], '기본.docx'))).html;
        return [...el.children].map(node => node.textContent);
      };
      const implicit = `<w:p>${r('비공개')}${r('직접 표시', off)}${r('비공개', on)}</w:p>`;
      const defaultStyle = await preview(
        `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr>${on}</w:rPr></w:style>`
          + style('paragraph', 'Plain', '') + style('character', 'Hidden', `<w:rPr>${on}</w:rPr>`),
        implicit + p(r('다른 문단') + r('비공개', on), use('p', 'Plain')) + p(r('겹쳐서 상쇄', use('r', 'Hidden'))));
      const docDefaults = await preview(
        `<w:docDefaults><w:rPrDefault><w:rPr>${on}</w:rPr></w:rPrDefault></w:docDefaults>`, implicit);
      return { html, defaultStyle, docDefaults, lines: [...page.children].map(el => el.localName === 'table' ? [...el.rows].map(x => [...x.cells].map(c => c.textContent)) : el.textContent),
        links: [...page.querySelectorAll('a[href^=http]')].map(a => [a.textContent, a.href]), pictures: [...page.querySelectorAll('img')].map(i => i.alt),
        section, pictureWidths: [...section.matchAll(/<hp:pic [\s\S]*?<hp:sz [^>]*width="(\d+)"/g)].map(m => m[1]), chapters: chapters.join('') };
    });
    assert.deepEqual(word.lines, ['직접 꺼 둠 웹에서만 숨김', '예전에만 숨김', '글자 스타일 해제', '문단 스타일 해제 겹쳐서 상쇄', '링크', '필드 뒤',
      [['표', '']], '글상자', '보이는 상자', '', '각주[1]', '주석  ↑']);
    assert.deepEqual(word.links, [['링크', 'https://example.com/link'], ['필드', 'https://example.com/field']]);
    assert.deepEqual(word.pictures, ['seen']);
    assert.deepEqual(word.pictureWidths, ['6000']); // 80 px, as set in Word
    assert.deepEqual(word.defaultStyle, ['직접 표시', '다른 문단', '겹쳐서 상쇄']);
    assert.deepEqual(word.docDefaults, ['직접 표시']);
    for (const output of [word.html, word.section, word.chapters]) {
      assert.match(output, /글자 스타일 해제/);
      assert.doesNotMatch(output, /비공개|secret/);
    }
    console.log('Hidden Word text stays out of the PDF view, Hangul and EPUB output. Visible text, links and picture sizes are kept.');

    // Many business systems download a CP949 web page named .xls.
    const web = (name, value, encode) => Buffer.concat(['<html><body>', name, '<table><tr><td>', name, '</td></tr><tr><td>', value, '</td></tr></table></body></html>']
      .map(s => encode[s] ? Buffer.from(encode[s]) : Buffer.from(s)));
    const cp949 = { 이름: [0xc0, 0xcc, 0xb8, 0xa7], 가: [0xb0, 0xa1] };
    const read = await page.evaluate(async pages => {
      const { toHtml } = await import('./js/tools/doc-to-pdf.js');
      const { readRosterRows } = await import('./js/tools/_mail-data.js');
      return Promise.all(pages.map(async bytes => {
        const file = new File([Uint8Array.from(bytes)], '명단.xls');
        const roster = await readRosterRows(file);
        const table = document.createElement('div');
        table.innerHTML = (await toHtml(file)).html;
        return [[...table.querySelectorAll('td')].map(td => td.textContent), [...roster.headers.keys()], roster.rows.map(row => [...row.values.values()])];
      }));
    }, [web('이름', '가', cp949), web('이름', '가', {}), Buffer.from('\ufeff' + web('이름', '가', {}), 'utf16le')].map(b => [...b]));
    for (const result of read) assert.deepEqual(result, [['이름', '가'], ['이름'], [['가']]]);
    console.log('CP949, UTF-8 and UTF-16 web pages named .xls keep their Korean text in the PDF view and in mail merge.');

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
    for (const [i, page949] of [web('이름', '가', cp949), web('이름', '나', {})].entries()) {
      await inputs.nth(i).setInputFiles({ name: i + '.xls', mimeType: 'application/vnd.ms-excel', buffer: page949 });
    }
    await page.getByRole('button', { name: '비교하기', exact: true }).click();
    assert.match(await page.locator('.tool-body pre').textContent(), /이름\n- 가\n\+ 나\n/);
    const declared = Buffer.from('<html><head><meta charset="euc-kr"></head><body><table><tr><td>\xc7\xa5</td></tr><tr><td>\xc8\xab\xc3\xb6</td></tr></table></body></html>', 'latin1');
    for (const [i, buffer] of [declared, web('표', '수정', {})].entries())
      await inputs.nth(i).setInputFiles({ name: i + '.xls', mimeType: 'application/vnd.ms-excel', buffer });
    await page.getByRole('button', { name: '비교하기', exact: true }).click();
    assert.match(await page.locator('.tool-body pre').textContent(), /표\n- 홍철\n\+ 수정\n/);
    await inputs.first().setInputFiles({ name:'잘린.txt', mimeType:'text/plain', buffer:Buffer.from([0xb0]) });
    await page.getByRole('button', { name: '비교하기', exact: true }).click();
    await page.getByText(/문자 인코딩을 확인할 수 없어요/).waitFor();
    assert.equal(await page.locator('.tool-body pre').count(), 0);
    assert.deepEqual(errors, []);
    console.log('CP949 TXT, CSV and web-page XLS differences, leading zeros and UTF-8/UTF-16 decoding passed.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
