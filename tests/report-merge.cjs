// Synthetic documents only. Run with a local server and the project's browser test dependency.
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { chromium } = require('playwright-core');
const base = process.argv[2] || 'http://127.0.0.1:4173/';

(async () => {
  const browser = await chromium.launch({ channel: process.argv[3] || 'chrome' });
  try {
    const p = await browser.newPage({ serviceWorkers: 'block' });
    const errors = [], uploads = [];
    p.on('pageerror', error => errors.push(error.message));
    p.on('request', req => {
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method())) uploads.push(req.method());
    });
    // Measure before the selection indicator is repositioned by the resize handler.
    await p.addInitScript(() => {
      window.reportWidths = [];
      addEventListener('resize', () => {
        window.reportWidths.push([innerWidth, document.documentElement.scrollWidth]);
      }, { capture: true });
    });
    await p.goto(base + '?lang=ko');
    await p.evaluate(async () => {
      const { lib } = await import('./js/core/libs.js');
      const { openDoc, loadPdf } = await import('./js/core/pdf.js');
      const { changeCapture } = await import('./js/tools/_capture-time.js');
      const { actionsFor } = await import('./js/core/file-actions.js');
      const report = (await import('./js/tools/photo-report.js')).default;
      const merge = (await import('./js/tools/hwp-mailmerge.js')).default;
      const { planMerge } = await import('./js/tools/_mail-data.js');
      const { readPackage } = await import('./js/tools/_hm-package.js');
      const { HwpDocument } = await lib.rhwp();
      const XLSX = await lib.xlsx();
      const check = (ok, name) => { if (!ok) throw Error(name); };
      const rejects = async (run, message) => {
        let error;
        try { await run(); } catch (e) { error = e; }
        check(error && message.test(error.message), String(error) + ' / ' + message);
      };
      const photos = [];
      for (let i = 0; i < 9; i++) {
        const c = document.createElement('canvas');
        c.width = 400;
        c.height = i % 2 ? 400 : 260;
        const g = c.getContext('2d');
        g.fillStyle = i % 2 ? '#2255aa' : '#dd161f';
        g.fillRect(0, 0, c.width, c.height);
        const blob = await new Promise(resolve => c.toBlob(resolve, 'image/jpeg'));
        photos.push(new File([blob], '사진-' + i + '.jpg', { type: 'image/jpeg' }));
      }
      for (const perPage of [1, 2, 4, 6, 8]) {
        const files = photos.slice(0, perPage + 1);
        const title = '여의도중 교육활동 사진대지';
        const results = await report.run({ files, opts: { title, perPage, captions: ['발표 & 토론'], output: perPage === 4 ? 'both' : 'hwpx' } });
        const [hw, pdf] = [results].flat();
        const reopened = new HwpDocument(hw.bytes);
        try {
          check(reopened.pageCount() === 2, 'HWPX page count ' + perPage);
          check(reopened.renderPageSvg(0).match(/<image /g)?.length === perPage, 'HWPX first page');
          check(reopened.renderPageSvg(1).match(/<image /g)?.length === 1, 'HWPX last page');
        } finally { reopened.free(); }
        const hwpx = await readPackage(new File([hw.bytes], hw.name));
        check(hwpx.sections[0].getElementsByTagNameNS('*', 'tbl').length === 2, 'editable report tables');
        check(hwpx.sections[0].documentElement.textContent.includes('발표 & 토론'), 'editable captions');
        if (pdf) {
          check(pdf.name === title + '.pdf', 'PDF name');
          const doc = await openDoc(new File([pdf.bytes], pdf.name));
          try {
            check(doc.numPages === 2, 'PDF page count');
            const page = await doc.getPage(1), viewport = page.getViewport({ scale: 1 });
            const canvas = document.createElement('canvas');
            canvas.width = viewport.width;
            canvas.height = viewport.height;
            const g = canvas.getContext('2d', { willReadFrequently: true });
            await page.render({ canvasContext: g, viewport }).promise;
            check(g.getImageData(190, 200, 1, 1).data[1] < 60, 'red in PDF');
            check(g.getImageData(390, 200, 1, 1).data[2] > 130 && g.getImageData(390, 200, 1, 1).data[0] < 90, 'blue in PDF');
          } finally { await doc.destroy(); }
        }
      }
      const dated = await Promise.all(photos.slice(0, 2).map(async (photo, i) => {
        const out = await changeCapture(photo, { operation: 'set', date: '2026-05-0' + (2-i) + ' 10:30:00' });
        return new File([out.blob], photo.name, { type: 'image/jpeg' });
      }));
      const ctx = {};
      const view = await report.preview({ files: [...dated,photos[2]], opts: { order: 'date', caption: 'name' }, ctx });
      const captions = [...view.querySelectorAll('input')];
      check(captions.map(c => c.value).join() === '사진-1,사진-0,사진-2', 'EXIF date order');
      captions[0].value = '도면 만들기';
      captions[0].dispatchEvent(new Event('input'));
      const reordered = await report.preview({ files: dated, opts: { order: 'manual' }, ctx });
      check(reordered.querySelectorAll('input')[1].value === '도면 만들기', 'caption follows source photo');
      const doc = HwpDocument.createEmpty();
      let template, binary;
      try {
        doc.createBlankDocument();
        const text = '여의도중 {{번호}} · {{이름}} · {{이름}}';
        doc.insertText(0, 0, 0, text);
        doc.applyCharFormat(0, 0, 7, 9, JSON.stringify({ bold: true }));
        doc.splitParagraph(0, 0, doc.getParagraphLength(0, 0));
        const { controlIdx } = JSON.parse(doc.createTable(0, 1, 0, 1, 2));
        doc.insertTextInCell(0, 1, controlIdx, 0, 0, 0, '{{학교}}');
        doc.insertTextInCell(0, 1, controlIdx, 1, 0, 0, '{{이름}}');
        template = new File([doc.exportHwpx()], '수료증.hwpx');
        binary = new File([doc.exportHwp()], '수료증.hwp');
      } finally { doc.free(); }
      const book = XLSX.utils.book_new();
      const sheet = XLSX.utils.aoa_to_sheet([['번호', '이름', '학교'], [1, '김민준', '여의도중'], [2, '이서연', '서강중'], [3, '숨김', '숨긴학교']]);
      sheet.A2.z = sheet.A3.z = '000';
      sheet['!rows'] = [{}, {}, {}, { hidden: true }];
      XLSX.utils.book_append_sheet(book, sheet, '명단');
      XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['번호','이름','학교'],['777','테스트','서울중']]), '추가');
      const excel = new File([XLSX.write(book, { type: 'array', bookType: 'xlsx' })], '명단.xlsx');
      const files = [excel,template];
      check(actionsFor(files)[0] === 'hwp-mailmerge', 'mixed selection recommendation');
      const opts = { output: 'all', pattern: '{{번호}}_{{이름}}' };
      const outputs = await merge.run({ files, opts });
      check(outputs.length === 5, 'two recipients, five outputs ' + outputs.length);
      check(outputs[0].name === '001_김민준.hwpx' && outputs[3].name === '002_이서연.pdf', 'formatted ID and pattern ' + outputs.map(o => o.name));
      for (const i of [0, 2]) {
        const out = outputs[i];
        const body = (await readPackage(new File([out.bytes], out.name))).sections[0].documentElement.textContent;
        check(body.includes(i ? '서강중' : '여의도중') && !body.includes('{{'), 'all fields including tables replaced');
        check(body.split(i ? '이서연' : '김민준').length === 4 && !body.includes(i ? '김민준' : '이서연'), 'independent copies');
        const again = new HwpDocument(out.bytes);
        try { check(again.getPageText(0).includes(i ? '002' : '001'), 'reopen editable merged document'); } finally { again.free(); }
      }
      check((await loadPdf(outputs[4].bytes)).getPageCount() === 2, 'combined PDF');
      const other = await merge.run({ files, opts: { sheet: '추가' } });
      check(other.length === 1 && other[0].name === '수료증_01.hwpx', 'choose worksheet and neutral name');
      const csv = body => new File(['번호,이름,학교\n' + body], '명단.csv');
      const rows = csv('001,나/라,"<문서> & {{이름}}"\n002,나:라,가나다');
      const same = await merge.run({ files: [binary,rows], opts: { pattern: '{{이름}}' } });
      check(same.map(o => o.name).join() === '나_라.hwpx,나_라 (2).hwpx', 'safe unique output names');
      const body = (await readPackage(new File([same[0].bytes], same[0].name))).sections[0].documentElement.textContent;
      check(body.includes('001') && body.includes('<문서> & {{이름}}'), 'CSV format, escaping and non-cascading edit');
      await rejects(() => planMerge(files, { pattern: '{{기관}}' }), /없는 열/);
      await rejects(() => planMerge([template, csv('001,,여의도중')]), /빈칸/);
      await rejects(() => planMerge([template,new File(['이름,이름\n홍,김'], '오류.csv')]), /중복/);
      const controller = new AbortController();
      controller.abort();
      await rejects(() => merge.run({ files, signal: controller.signal }), /abort/i);
      window.reportTest = { template, excel, photos };
    });
    await p.evaluate(() => { location.hash = '#/hwp-mailmerge'; });
    await p.waitForSelector('.simple[data-tool="hwp-mailmerge"] .dropzone');
    await p.getByRole('button', { name: '예시로 해보기' }).click();
    await p.locator('.mail-map').getByText('김하늘', { exact: true }).waitFor();
    assert.equal(await p.evaluate(async () => (await import('./js/core/shelf.js')).shelf.size), 0);
    await p.getByText('첫 쪽 확인', { exact: true }).click();
    await p.waitForSelector('.mail-page canvas');
    const example = [];
    for (const name of ['예시 양식 받기 (HWPX)', '예시 명단 받기 (Excel)']) {
      const [download] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name }).click()]);
      example.push({ name: download.suggestedFilename(), data: [...await readFile(await download.path())] });
    }
    const personalized = await p.evaluate(async example => {
      const files = example.map(f => new File([Uint8Array.from(f.data)], f.name));
      const merge = (await import('./js/tools/hwp-mailmerge.js')).default;
      const { readPackage } = await import('./js/tools/_hm-package.js');
      const results = await merge.run({ files, opts: { pattern: '{{번호}}_{{이름}}' } });
      const first = await readPackage(new File([results[0].bytes],results[0].name));
      return { names: results.map(v => v.name), text: first.sections[0].documentElement.textContent };
    }, example);
    assert.deepEqual(personalized.names, ['001_김하늘.hwpx', '002_박다온.hwpx']);
    assert.match(personalized.text, /연습용 예시 문서.*여의도중/s);
    assert.ok(!personalized.text.includes('{{') && !personalized.text.includes('박다온'));
    await p.locator('.filelist-head').getByText('모두 비우기').click();
    const input = async (selector, key) => p.evaluate(([query,id]) => {
      const choice = document.querySelector(query), transfer = new DataTransfer();
      for (const file of [window.reportTest[id]].flat()) transfer.items.add(file);
      choice.files = transfer.files;
      choice.dispatchEvent(new Event('change', { bubbles: true }));
    }, [selector,key]);
    await input('.simple .dropzone input[type=file]', 'template');
    await p.waitForSelector('.doc-report input[type=file]', { state: 'attached' });
    await input('.doc-report input[type=file]', 'excel');
    const sheetPicker = p.getByRole('combobox', { name: '시트', exact: true });
    await sheetPicker.selectOption('추가');
    await p.locator('.mail-map').getByText('테스트', { exact: true }).waitFor();
    await sheetPicker.selectOption('명단');
    await p.locator('.mail-map').getByText('김민준', { exact: true }).waitFor();
    await p.getByText('첫 쪽 확인', { exact: true }).click();
    await p.waitForSelector('.mail-page canvas');
    await p.locator('.mail-pickers select').last().selectOption('1');
    assert.match(await p.locator('.mail-map').innerText(), /이서연/);
    await p.locator('.work-run .btn-primary').click();
    await p.waitForSelector('.result-list');
    const [download] = await Promise.all([p.waitForEvent('download'), p.locator('.result-all > .btn-primary').click()]);
    const archive = await readFile(await download.path());
    const names = await p.evaluate(async bytes => {
      const { lib } = await import('./js/core/libs.js');
      const JSZip = await lib.jszip();
      const zip = await JSZip.loadAsync(Uint8Array.from(bytes), { checkCRC32: true });
      return Object.keys(zip.files);
    }, [...archive]);
    assert.deepEqual(names, ['수료증_01.hwpx', '수료증_02.hwpx']);
    await p.evaluate(() => { location.hash = '#/photo-report'; });
    await p.waitForSelector('.simple[data-tool="photo-report"] .dropzone');
    await input('.simple .dropzone input[type=file]', 'photos');
    await p.waitForSelector('.report-item canvas');
    await p.locator('.report-item input').first().fill('수업 활동');
    for (const width of [320, 390, 768, 1280, 860, 1190]) {
      await p.setViewportSize({ width, height: 810 });
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'overflow ' + width);
      await p.waitForFunction(w => window.reportWidths.at(-1)?.[0] === w, width);
    }
    for (const [width, scrollWidth] of await p.evaluate(() => window.reportWidths)) {
      assert.ok(scrollWidth <= width + 1, `overflow during resize: ${scrollWidth}px at ${width}px`);
    }
    await p.getByRole('button', { name: '다음 쪽', exact: true }).click();
    await p.getByRole('button', { name: '이전 쪽', exact: true }).click();
    assert.equal(await p.locator('.report-item input').first().inputValue(), '수업 활동');
    await p.locator('.work-run .btn-primary').click();
    await p.waitForSelector('.result-list');
    assert.deepEqual(errors, []);
    assert.deepEqual(uploads, []);
    console.log('Photo report layout, EXIF, captions, HWPX/PDF and Excel/CSV mail merge, preview and validation passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
