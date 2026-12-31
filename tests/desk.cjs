// The page for opened Hangul files. Run with Chrome and playwright-core:
// node tests/desk.cjs http://localhost:4173/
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
    // Each entry is [name, pages, cells]. No pages stands for a damaged file, and three cells
    // make a table whose first row is one merged cell.
    p.drop = list => p.evaluate(async list => {
      const { HwpDocument } = await PS.lib.rhwp();
      const dataTransfer = new DataTransfer();
      for (const [name, pages, cells] of list) {
        if (!pages) { dataTransfer.items.add(new File(['damaged'], name)); continue; }
        const doc = HwpDocument.createEmpty();
        try {
          doc.createBlankDocument();
          const line = '한글 화면 시험 문서 '.repeat(pages > 9 ? 40 : 1);
          for (let i = 0; i < pages; i++) {
            if (i) doc.insertPageBreak(0, i - 1, line.length);
            doc.insertText(0, i, 0, line);
          }
          if (cells) {
            const { paraIdx, controlIdx } = JSON.parse(doc.createTable(0, pages - 1, line.length, 2, 2));
            doc.mergeTableCells(0, paraIdx, controlIdx, 0, 0, 0, 1);
            cells.forEach((text, i) => doc.insertTextInCell(0, paraIdx, controlIdx, i, 0, 0, text));
          }
          dataTransfer.items.add(new File([name.endsWith('x') ? doc.exportHwpx() : doc.exportHwp()], name));
        } finally { doc.free(); }
      }
      document.querySelector('.studio-hero').dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
    }, list);
    p.names = () => p.locator('.desk-open').evaluateAll(all => all.map(el => el.textContent));
    p.line = () => p.locator('.desk-note').innerText();
    p.done = format => p.locator(`[data-format=${format}].done`).waitFor();
    p.box = selector => p.locator(selector).first().evaluate(el => {
      const box = el.getBoundingClientRect();
      return [box.x, box.y + scrollY, box.width, box.height].map(Math.round);
    });
    p.fits = async () => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    return p;
  }
  // The name of a saved file and its bytes.
  async function last(p, count) {
    for (let i = 0; i < 100 && p.saved.length < count; i++) await p.waitForTimeout(50);
    assert.equal(p.saved.length, count);
    const download = p.saved.at(-1);
    return { name: download.suggestedFilename(), bytes: await readFile(await download.path()) };
  }

  async function oneFile() {
    const p = await open();
    await p.drop([['안내.hwpx', 3]]);
    await p.locator('.desk h1').waitFor();
    assert.equal(await p.locator('.desk h1').innerText(), '안내.hwpx');
    assert.equal(await p.locator('.desk-tasks button').count(), 7);
    assert.equal(await p.locator('.desk-format').count(), 8);
    assert.ok(await p.locator('.catalog').isHidden(), 'one page, without the list of every tool below it');
    // Installed copies of the Mac app count these before they report a failed opening.
    assert.equal(await p.locator('.start-row').count(), 1);
    await p.locator('.desk-page canvas').waitFor();
    assert.match(await p.locator('.desk-facts').innerText(), /^3쪽 · /);

    const before = [await p.box('.desk-formats'), await p.box('.site-foot, footer')];
    await p.click('[data-format=pdf]');
    await p.done('pdf');
    const pdf = await last(p, 1);
    assert.equal(pdf.name, '안내.pdf');
    assert.equal(pdf.bytes.subarray(0, 5).toString(), '%PDF-');
    assert.equal(await p.locator('.desk h1').innerText(), '안내.hwpx', 'the opened file stays');
    assert.deepEqual([await p.box('.desk-formats'), await p.box('.site-foot, footer')], before, 'saving moves nothing');
    assert.equal(await p.evaluate(async () => (await import('./js/core/shelf.js')).shelf.size), 2);

    // The same result again: no second conversion and no copy among the Work files.
    await p.click('[data-format=pdf]');
    assert.deepEqual((await last(p, 2)).bytes, pdf.bytes);
    await p.getByRole('button', { name: '다시 받기' }).click();
    assert.equal((await last(p, 3)).name, '안내.pdf');
    assert.equal(await p.evaluate(async () => (await import('./js/core/shelf.js')).shelf.size), 2);

    // Settings apply to the next file, and a badge never stands for other settings.
    await p.click('.desk-set');
    await p.fill('.desk-options input[type=text]', '2');
    assert.equal(await p.locator('.desk-format.done').count(), 0);
    await p.click('[data-format=png]');
    await p.done('png');
    assert.equal((await last(p, 4)).name, '안내_2.png');
    await p.fill('.desk-options input[type=text]', '9');
    await p.click('[data-format=png]');
    await p.locator('.desk-note.warn').waitFor();
    assert.match(await p.line(), /3쪽까지/);
    assert.equal(await p.locator('.desk-format.done').count(), 0);
    await p.fill('.desk-options input[type=text]', '');

    // Two presses in a row are both saved, one after the other.
    await p.click('[aria-controls=desk-more]');
    await p.click('[data-format=docx]');
    await p.click('[data-format=epub]');
    await p.done('docx');
    await p.done('epub');
    assert.deepEqual((await last(p, 6), p.saved.slice(4).map(d => d.suggestedFilename())), ['안내.docx', '안내.epub']);

    // Search covers the page and gives it back afterwards.
    await p.fill('.search-inp', '합치기');
    await p.locator('.desk-found a[href="#/hwp-merge"]').waitFor();
    assert.ok(await p.locator('.desk-convert').isHidden());
    await p.press('.search-inp', 'Escape');
    assert.ok(await p.locator('.desk-convert').isVisible());

    await p.click('[data-format=pdf]');
    await p.locator('.desk-note b', { hasText: '안내.pdf' }).waitFor();
    await p.getByRole('button', { name: '이 파일로 계속' }).click();
    await p.locator('.desk h1', { hasText: '안내.pdf' }).waitFor();
    assert.equal(await p.locator('.desk-work h2').innerText(), 'PDF 작업');
    console.log('One document: tasks, formats, settings, search and carrying on passed');
  }

  async function severalFiles() {
    const p = await open();
    await p.drop([['안내.hwpx', 1], ['망가진 문서.hwp', 0], ['계획.hwp', 2]]);
    await p.locator('.desk-file').nth(2).waitFor();
    assert.equal(await p.locator('.start-row').count(), 3);
    assert.equal(await p.locator('.desk h1').innerText(), '파일 3개');
    await p.click('[data-format=jpg]');
    await p.done('jpg');
    const zip = await last(p, 1);
    assert.equal(zip.name, '안내_JPG.zip');
    const inside = await p.evaluate(async bytes => {
      const Zip = await PS.lib.jszip();
      return Object.keys((await Zip.loadAsync(new Uint8Array(bytes))).files);
    }, [...zip.bytes]);
    assert.deepEqual(inside.sort(), ['계획_1.jpg', '계획_2.jpg', '안내.jpg'].sort());
    const line = await p.line();
    assert.match(line, /JPG 3개/);
    assert.match(line, /망가진 문서\.hwp — /);
    assert.doesNotMatch(line, /rhwp|UNSUPPORTED/);

    await p.locator('.desk-remove').nth(1).click();
    assert.deepEqual(await p.names(), ['안내.hwpx', '계획.hwp']);
    assert.equal(await p.locator('.desk-remove:focus').count(), 1);
    // The older format is already what one of them is asked to become.
    await p.click('[data-format=hwpx]');
    await p.done('hwpx');
    assert.equal((await last(p, 2)).name, '안내_HWPX.zip');
    await p.locator('.desk-remove').last().click();
    assert.equal(await p.locator('.desk h1').innerText(), '안내.hwpx');
    assert.equal(await p.locator('.desk h1:focus').count(), 1);
    await p.getByRole('button', { name: '비우기' }).click();
    assert.ok(await p.locator('.hero-cta').isVisible());
    console.log('Several documents: one ZIP, a damaged file named once, removing files passed');
  }

  async function tables() {
    const p = await open();
    await p.drop([['표.hwpx', 1, ['합친 칸', '왼쪽', '오른쪽']]]);
    await p.locator('.desk h1').waitFor();
    await p.click('[aria-controls=desk-more]');
    let count = 0;
    const save = async (format, inside) => {
      await p.click(`[data-format=${format}]`);
      await p.done(format);
      const { bytes } = await last(p, ++count);
      if (!inside) return bytes.toString();
      return p.evaluate(async ([bytes, inside]) => {
        const zip = await (await PS.lib.jszip()).loadAsync(new Uint8Array(bytes));
        return zip.file(inside).async('string');
      }, [[...bytes], inside]);
    };
    assert.match(await save('txt'), /\n합친 칸\n왼쪽\t오른쪽\n/);
    assert.match(await save('html'), /<td colspan="2">합친 칸<\/td><\/tr><tr><td>왼쪽<\/td><td>오른쪽<\/td>/);
    assert.match(await save('md'), /\n\| 합친 칸 \| {2}\|\n\| --- \| --- \|\n\| 왼쪽 \| 오른쪽 \|\n/);
    assert.match(await save('epub', 'c0.xhtml'), /<td colspan="2"><p>합친 칸<\/p><\/td>/);
    // PowerPoint shows the pages as pictures, and says so without calling them empty.
    await save('pptx', 'ppt/presentation.xml');
    assert.match(await p.line(), /쪽마다 그림으로 넣었습니다\./);
    assert.doesNotMatch(await p.line(), /글자/);
    // Word keeps the table with a page range as well.
    await p.click('.desk-set');
    await p.fill('.desk-options input[type=text]', '1');
    assert.match(await save('docx', 'word/document.xml'), /<w:gridSpan w:val="2"\/>.*합친 칸.*왼쪽.*오른쪽/s);
    console.log('Tables: text, web page, Markdown, e-book and a page range in Word passed');
  }

  async function longFile() {
    const p = await open();
    await p.drop([['긴 문서.hwpx', 60]]);
    await p.locator('.desk-page canvas').waitFor();
    await p.click('[data-format=pdf]');
    await p.locator('.desk-note button', { hasText: '취소' }).click();
    assert.equal(await p.line(), '누르면 바로 바꿔서 저장합니다.');
    assert.equal(await p.locator('.run').count(), 0);
    assert.equal(await p.locator('[data-format=pdf]:focus').count(), 1);
    await p.click('[data-format=txt]');
    await p.done('txt');
    assert.equal((await last(p, 1)).name, '긴 문서.txt', 'only the second format was saved');
    assert.equal(await p.locator('[data-format=pdf].done').count(), 0);
    // Leaving while a file is being made saves nothing afterwards.
    await p.click('[data-format=pdf]');
    await p.locator('.desk-note button', { hasText: '취소' }).waitFor();
    await p.click('.desk-hero');
    await p.waitForFunction(() => location.hash === '#/hwp-edit');
    await p.waitForTimeout(1500);
    assert.equal(p.saved.length, 1);
    console.log('Long document: stopping, restarting and leaving passed');
  }

  async function narrow() {
    for (const [width, lang, blank] of [[390, 'ko', '저장됨'], [320, 'ja', '保存済み']]) {
      const p = await open({ viewport: { width, height: 740 }, isMobile: true, hasTouch: true }, '?dev&lang=' + lang);
      await p.drop([['안내.hwpx', 1]]);
      await p.locator('.desk h1').waitFor();
      await p.fits();
      // A blank range means every page in each language.
      await p.tap('[data-format=txt]');
      await p.done('txt');
      assert.equal((await last(p, 1)).name, '안내.txt');
      assert.match(await p.line(), new RegExp(blank));
      await p.waitForFunction(() => {
        const box = document.querySelector('.desk-note').getBoundingClientRect();
        return box.top >= 0 && box.bottom <= innerHeight;
      });
      await p.fits();
    }
    console.log('Phone widths: result in view, nothing wider than the screen passed');
  }

  try {
    await Promise.all([oneFile(), severalFiles(), tables(), longFile(), narrow()]);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
