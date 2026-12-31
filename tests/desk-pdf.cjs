// The page for opened PDF files. Run with Chrome and playwright-core:
// node tests/desk-pdf.cjs http://localhost:4173/
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const url = process.argv[2] || 'http://localhost:4173/';
  const errors = [];
  async function open(options = {}, query = '?dev&lang=ko') {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true, ...options });
    const p = await context.newPage();
    p.setDefaultTimeout(20000);
    p.on('pageerror', error => errors.push(error.message));
    p.saved = [];
    p.on('download', download => p.saved.push(download));
    await p.goto(url + query);
    await p.waitForFunction(() => window.PS);
    // Each entry is [name, pages, password]. A page is its text, a table as rows of words, or a
    // picture of its text for { scan }. No pages stands for a damaged file.
    p.drop = list => p.evaluate(async list => {
      const { StandardFonts } = await PS.lib.pdflib();
      const { newPdf, savePdf, qpdf } = await import('./js/core/pdf.js');
      // A stand-in for the recognition engine: every picture shows the same two words.
      PS.lib.tesseract = async () => ({ createWorker: async () => ({
        async recognize({ width }) {
          window.pagesRead = (window.pagesRead ?? 0) + 1;
          const at = (x0, x1) => ({ x0: x0 * width, x1: x1 * width, y0: 300, y1: 330 });
          return { data: { lines: [{ text: 'SCANNED LETTER\n', bbox: at(.1, .4), baseline: { y0: 328, y1: 328 },
            words: [{ text: 'SCANNED', bbox: at(.1, .25), confidence: 95 }, { text: 'LETTER', bbox: at(.27, .4), confidence: 95 }] }] } };
        },
        async terminate() {},
      }) });
      const dataTransfer = new DataTransfer();
      for (const [name, pages, password] of list) {
        if (!pages) { dataTransfer.items.add(new File(['damaged'], name)); continue; }
        const pdf = await newPdf(), font = await pdf.embedFont(StandardFonts.Helvetica);
        for (const content of pages) {
          const page = pdf.addPage([595, 842]);
          if (content.scan) {
            const canvas = document.createElement('canvas');
            Object.assign(canvas, { width: 595, height: 842 });
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = 'white';
            ctx.fillRect(0, 0, 595, 842);
            ctx.fillStyle = 'black';
            ctx.font = '24px sans-serif';
            ctx.fillText(content.scan, 60, 110);
            page.drawImage(await pdf.embedPng(canvas.toDataURL()), { x: 0, y: 0, width: 595, height: 842 });
          } else if (Array.isArray(content)) {
            const line = (x0, y0, x1, y1) => page.drawLine({ start: { x: x0, y: y0 }, end: { x: x1, y: y1 } });
            for (let i = 0; i <= content.length; i++) line(60, 700 - i * 30, 360, 700 - i * 30);
            for (let i = 0; i <= content[0].length; i++) line(60 + i * 150, 700, 60 + i * 150, 700 - content.length * 30);
            content.forEach((row, r) => row.forEach((text, c) => page.drawText(text, { x: 70 + c * 150, y: 680 - r * 30, size: 12, font })));
          } else page.drawText(content, { x: 60, y: 740, size: 12, font });
        }
        let bytes = await savePdf(pdf);
        if (password) bytes = await qpdf(bytes, ['--encrypt', password, password, '256', '--']);
        dataTransfer.items.add(new File([bytes], name));
      }
      document.querySelector('.studio-hero').dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
    }, list);
    p.line = () => p.locator('.desk-note').innerText();
    p.done = format => p.locator(`[data-format=${format}].done`).waitFor();
    p.act = label => p.locator('.desk-note button', { hasText: label }).click();
    p.fits = async () => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    // The parts of a saved archive or Office file: one of them as text, or all their names.
    p.inside = ({ bytes }, part) => p.evaluate(async ([bytes, part]) => {
      const zip = await (await PS.lib.jszip()).loadAsync(new Uint8Array(bytes));
      return part ? zip.file(part).async('string') : Object.keys(zip.files);
    }, [[...bytes], part]);
    // The tool that opened, and the files it was given.
    p.tool = async hash => {
      await p.waitForFunction(hash => location.hash === hash, hash);
      await p.locator('.fi-name').first().waitFor();
      return p.locator('.fi-name').allInnerTexts();
    };
    return p;
  }
  // The name of a saved file and its bytes.
  async function last(p, count) {
    for (let i = 0; i < 100 && p.saved.length < count; i++) await p.waitForTimeout(50);
    assert.equal(p.saved.length, count);
    const download = p.saved.at(-1);
    return { name: download.suggestedFilename(), bytes: await readFile(await download.path()) };
  }

  const report = ['report.pdf', ['First page', [['Item', 'Price'], ['Pencil', '1200']], 'Last page']];

  async function oneFile() {
    const p = await open();
    await p.drop([report]);
    await p.locator('.desk h1').waitFor();
    assert.equal(await p.locator('.desk h1').innerText(), 'report.pdf');
    assert.equal(await p.locator('.desk-work h2').innerText(), 'PDF 작업');
    assert.equal(await p.locator('.desk-tasks button').count(), 7);
    assert.equal(await p.locator('.desk-format').count(), 8);
    assert.equal(await p.locator('.desk-lists button').count(), 14);
    assert.ok(await p.locator('.catalog').isHidden(), 'one page, without the list of every tool below it');
    await p.locator('.desk-page canvas').waitFor();
    assert.match(await p.locator('.desk-facts').innerText(), /^3쪽 · /);

    let count = 0;
    const save = async format => {
      await p.click(`[data-format=${format}]`);
      await p.done(format);
      return last(p, ++count);
    };
    const word = await save('docx');
    assert.equal(word.name, 'report.docx');
    assert.match(await p.inside(word, 'word/document.xml'), /First page.*<w:tbl>.*Item.*Price.*Pencil.*1200.*<\/w:tbl>.*Last page/s);
    const sheet = await save('xlsx');
    assert.equal(sheet.name, 'report.xlsx');
    assert.match(await p.inside(sheet, 'xl/worksheets/sheet2.xml'), /1200/);
    assert.match((await save('txt')).bytes.toString(), /First page\s+Item\tPrice\s+Pencil\t1200\s+Last page/);
    assert.equal((await save('hwpx')).bytes.subarray(0, 2).toString(), 'PK');
    const slides = await save('pptx');
    assert.equal((await p.inside(slides)).filter(name => /slides\/slide\d+\.xml$/.test(name)).length, 3);
    await p.click('[aria-controls=desk-more]');
    const book = await save('epub');
    assert.equal(book.name, 'report.epub');
    assert.match(await p.inside(book, 'c0.xhtml'), /<td><p>Item<\/p><\/td>/);
    const pictures = await save('jpg');
    assert.equal(pictures.name, 'report_JPG.zip');
    assert.deepEqual((await p.inside(pictures)).sort(), ['report_1.jpg', 'report_2.jpg', 'report_3.jpg']);

    await p.click('.desk-set');
    await p.fill('.desk-options input[type=text]', '3');
    assert.equal((await save('txt')).bytes.toString().trim(), 'Last page');

    await p.locator('.desk-lists button', { hasText: '쪽 번호' }).click();
    assert.deepEqual(await p.tool('#/page-numbers'), ['report.pdf']);
    console.log('One document: tasks, lists, eight formats and a page range passed');
  }

  async function scans() {
    const p = await open();
    await p.drop([['scan.pdf', [{ scan: 'Scanned letter' }]]]);
    await p.locator('.desk-page canvas').waitFor();
    // Text cannot be made of a scan. The same line offers to read it.
    await p.click('[data-format=txt]');
    await p.locator('.desk-note.warn').waitFor();
    assert.match(await p.line(), /글자가 없는 스캔 문서입니다/);
    assert.equal(p.saved.length, 0);
    await p.act('글자 읽고 바꾸기');
    await p.done('txt');
    assert.equal((await last(p, 1)).bytes.toString().trim(), 'SCANNED LETTER');
    // Later formats use what was read, without reading the page again.
    await p.click('[data-format=docx]');
    await p.done('docx');
    assert.match(await p.inside(await last(p, 2), 'word/document.xml'), /SCANNED LETTER/);
    assert.equal(await p.evaluate(() => window.pagesRead), 1);

    await p.goto(url + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    p.saved.length = 0;
    await p.drop([['mixed.pdf', ['Typed page', { scan: 'Scanned letter' }]]]);
    await p.click('[data-format=docx]');
    await p.done('docx');
    assert.match(await p.line(), /2쪽은 글자가 없어 그림으로 넣었습니다/);
    await p.click('[data-format=txt]');
    await p.done('txt');
    assert.match(await p.line(), /2쪽은 글자가 없어 빠졌습니다/);
    assert.doesNotMatch((await last(p, 2)).bytes.toString(), /SCANNED/);
    await p.act('글자 읽고 바꾸기');
    await p.locator('.desk-note.saved').waitFor();
    assert.match((await last(p, 3)).bytes.toString(), /Typed page\s+SCANNED LETTER/);
    console.log('Scans: the reason, reading the text once and mixed documents passed');
  }

  async function locked() {
    const p = await open();
    await p.drop([['locked.pdf', ['Secret page'], '1234']]);
    await p.locator('.desk-note.lock').waitFor();
    assert.match(await p.line(), /암호가 걸린 PDF입니다/);
    assert.equal(await p.locator('.desk-page canvas').count(), 0);
    await p.act('암호 입력');
    const answer = async (question, password) => {
      const field = p.getByRole('textbox', { name: question });
      await field.fill(password);
      await field.press('Enter');
    };
    await answer(/파일을 열려면/, 'wrong');
    await answer(/암호가 맞지 않습니다/, '1234');
    await p.locator('.desk-page canvas').waitFor();
    assert.match(await p.locator('.desk-facts').innerText(), /^1쪽 · /);
    await p.click('[data-format=txt]');
    await p.done('txt');
    assert.equal((await last(p, 1)).bytes.toString().trim(), 'Secret page');
    assert.equal(await p.locator('input[type=password]').count(), 0, 'the password is asked for once');
    console.log('Locked document: the reason, a wrong password and the first page passed');
  }

  async function severalFiles() {
    const p = await open();
    await p.drop([['a.pdf', ['First file']], ['broken.pdf', 0], ['b.pdf', ['Second file']]]);
    await p.locator('.desk-file').nth(2).waitFor();
    assert.equal(await p.locator('.desk h1').innerText(), '파일 3개');
    assert.equal(await p.locator('.desk-lists').count(), 0);
    assert.equal(await p.locator('[data-tool=share-check]').count(), 1);
    await p.click('[data-format=txt]');
    await p.done('txt');
    const zip = await last(p, 1);
    assert.equal(zip.name, 'a_TXT.zip');
    assert.deepEqual((await p.inside(zip)).sort(), ['a.txt', 'b.txt']);
    assert.match(await p.line(), /broken\.pdf — PDF가 손상되었거나 PDF 형식이 아닙니다/);
    await p.act('PDF 복구');
    assert.deepEqual(await p.tool('#/repair'), ['broken.pdf']);

    await p.goto(url + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    await p.drop([['a.pdf', ['First file']], ['b.pdf', ['Second file']]]);
    await p.locator('.desk-file').nth(1).waitFor();
    assert.equal(await p.locator('[data-tool=compare]').count(), 1);
    await p.click('[data-tool=workflow]');
    assert.deepEqual(await p.tool('#/workflow'), ['a.pdf', 'b.pdf']);
    assert.equal(await p.locator('.seg-b.on', { hasText: 'PDF 한 개로' }).count(), 1);
    assert.equal(await p.getByRole('spinbutton', { name: '최종 PDF 최대 용량' }).inputValue(), '5');
    console.log('Several documents: one ZIP, repairing the damaged one and merging within a limit passed');
  }

  async function narrow() {
    for (const [width, lang, saved] of [[390, 'ko', '저장됨'], [320, 'en', 'saved']]) {
      const p = await open({ viewport: { width, height: 740 }, isMobile: true, hasTouch: true }, '?dev&lang=' + lang);
      await p.drop([report]);
      await p.locator('.desk h1').waitFor();
      await p.fits();
      await p.tap('[data-format=txt]');
      await p.done('txt');
      assert.match(await p.line(), new RegExp(saved, 'i'));
      await p.waitForFunction(() => {
        const box = document.querySelector('.desk-note').getBoundingClientRect();
        return box.top >= 0 && box.bottom <= innerHeight;
      });
      await p.fits();
    }
    console.log('Phone widths: result in view, nothing wider than the screen passed');
  }

  try {
    await Promise.all([oneFile(), scans(), locked(), severalFiles(), narrow()]);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
