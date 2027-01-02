// Comparing documents: pages whose letters are pictures are named, and can be read or compared by their looks.
// node tests/diff-scans.cjs http://127.0.0.1:4173/
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' }), url = process.argv[2] || 'http://127.0.0.1:4173/', errors = [];
  /** The tool with two made-up files. A page of a PDF is a text, or the number on a scan as { scan }. */
  async function open(before, after, { lang = 'ko', width = 390 } = {}) {
    const p = await browser.newPage({ viewport: { width, height: 844 } });
    p.setDefaultTimeout(20000);
    p.on('pageerror', error => errors.push(error.message));
    await p.goto(url + '?dev&lang=' + lang);
    await p.waitForFunction(() => window.PS);
    await p.evaluate(async sides => {
      const { StandardFonts } = await PS.lib.pdflib(), { newPdf, savePdf } = await import('./js/core/pdf.js');
      // A stand-in for the recognition engine. It tells the two scans apart by the height of their line.
      PS.lib.tesseract = async () => ({ createWorker: async () => ({
        async recognize(canvas) {
          window.pagesRead = (window.pagesRead ?? 0) + 1;
          if (window.isBlind) return { data: { lines: [] } };
          const { width, height } = canvas, px = value => Math.round(value * width / 595);
          const isHigh = canvas.getContext('2d').getImageData(px(60), px(92), px(60), px(18)).data.some((value, i) => i % 4 === 0 && value < 128);
          const text = (isHigh ? '1' : '9') + ',000,000', y = isHigh ? 110 : 160, bbox = { x0: px(60), x1: px(180), y0: px(y - 18), y1: px(y + 1) };
          return { data: { lines: [{ text: text + '\n', bbox, baseline: { y0: px(y), y1: px(y) }, words: [{ text, bbox, confidence: 95 }] }] } };
        },
        async terminate() {},
      }) });
      const files = [];
      for (const [i, pages] of sides.entries()) {
        const pdf = await newPdf(), font = await pdf.embedFont(StandardFonts.Helvetica);
        for (const content of pages) {
          const page = pdf.addPage([595, 842]);
          if (typeof content === 'string') { if (content) page.drawText(content, { x: 60, y: 740, size: 16, font }); continue; }
          const canvas = Object.assign(document.createElement('canvas'), { width: 1190, height: 1684 }), ctx = canvas.getContext('2d');
          ctx.scale(2, 2);
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 595, 842);
          ctx.fillStyle = '#000'; ctx.font = '24px sans-serif'; ctx.fillText(content.scan, 60, content.scan.startsWith('1') ? 110 : 160);
          page.drawImage(await pdf.embedPng(canvas.toDataURL()), { x: 0, y: 0, width: 595, height: 842 });
        }
        files.push(new File([await savePdf(pdf)], ['before', 'after'][i] + '.pdf', { type: 'application/pdf' }));
      }
      PS.go('file-diff', files);
    }, [before, after]);
    p.say = async () => {
      await p.waitForFunction(() => {
        const output = [...document.querySelectorAll('.tool-body [aria-live=polite]')].at(-1), text = output?.textContent.trim();
        return text && text !== '…' && !output.querySelector('.cover');
      });
      return p.locator('.tool-body [aria-live=polite]').last().innerText();
    };
    p.compare = async () => { await p.locator('.tool-body .btn-primary').first().click(); return p.say(); };
    p.read = p.getByRole('button', { name: '글자 읽고 비교하기' });
    p.look = p.getByRole('button', { name: '쪽 모양으로 비교하기' });
    return p;
  }

  async function scans() {
    const p = await open(['Contract', { scan: '1,000,000' }], ['Contract', { scan: '9,000,000' }]);
    let text = await p.compare();
    // "+ 0 − 0" would say that the amount is the same.
    assert.doesNotMatch(text, /\+ 0/);
    assert.match(text, /읽을 수 있는 글자에는 차이가 없습니다/);
    assert.match(text, /글자가 그림이라 비교하지 못한 쪽: 원본 2쪽 · 수정본 2쪽/);
    assert.equal(await p.evaluate(() => window.pagesRead), undefined, 'nothing is read before one asks for it');
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.read.click();
    await p.locator('.diff-pages', { hasText: '그림에서 읽은 글자로 비교한 쪽' }).waitFor();
    text = await p.say();
    assert.match(text, /\+ 1\s+− 1/);
    assert.match(text, /- 1,000,000[^]*\+ 9,000,000/);
    assert.match(text, /그림에서 읽은 글자로 비교한 쪽: 원본 2쪽 · 수정본 2쪽/);
    assert.equal(await p.read.count(), 0);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    // The other tab gets both files and shows how far the pages differ.
    await p.look.click();
    await p.locator('.vw-cmp-sum').waitFor();
    assert.match(await p.locator('.vw-cmp-sum').innerText(), /1/);
    assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('.tool-body')].map(body => /before\.pdf/.test(body.textContent) && /after\.pdf/.test(body.textContent))), [true]);
    await p.close();
    console.log('Scans: named, read on request and handed to the comparison by looks passed');
  }

  async function others() {
    // A page that is missing is no matter of its letters alone.
    const p = await open(['Contract', { scan: '1,000,000' }], ['Contract'], { width: 1280 });
    const missing = await p.compare();
    assert.match(missing, /쪽 수가 다릅니다: 원본 2쪽 · 수정본 1쪽/);
    assert.match(missing, /글자가 그림이라 비교하지 못한 쪽: 원본 2쪽/);
    await p.close();

    // Nothing but scans, and an engine that finds no letters.
    const q = await open([{ scan: '1,000,000' }], [{ scan: '9,000,000' }]);
    assert.match(await q.compare(), /^글자가 그림이라 비교하지 못한 쪽: 원본 1쪽 · 수정본 1쪽/);
    await q.evaluate(() => { window.isBlind = true; });
    await q.read.click();
    await q.locator('.diff-pages', { hasText: '글자를 찾지 못해' }).waitFor();
    assert.match(await q.say(), /글자를 찾지 못해 비교하지 못한 쪽: 원본 1쪽 · 수정본 1쪽/);
    await q.close();

    // Documents with letters, and a page with nothing on it, need no remark.
    const r = await open(['First line', ''], ['Second line', '']);
    const plain = await r.compare();
    assert.match(plain, /\+ 1\s+− 1/);
    assert.equal(await r.locator('.diff-pages').count(), 0, plain);
    await r.close();
    console.log('Missing pages, scans without letters and plain documents passed');
  }

  async function hangul() {
    // A Hangul file has such pages as well. Its pictures are not read here.
    const p = await open(['Contract'], ['Contract']);
    await p.evaluate(async () => {
      const { samples, photo, makeFile } = await import('./tests/hwp-samples.js'), { HwpDocument } = await PS.lib.rhwp();
      PS.go('file-diff', [photo, samples.find(({ name }) => name === 'font')].map(example => makeFile(HwpDocument, example, 'hwpx')));
    });
    await p.locator('.diff-initial', { hasText: 'photo.hwpx' }).waitFor();
    const text = await p.compare();
    assert.match(text, /글자가 그림이라 비교하지 못한 쪽: 원본 1쪽/);
    assert.equal(await p.read.count(), 0);
    await p.close();
    console.log('Hangul files with pictures only passed');
  }

  try {
    const results = await Promise.allSettled([scans(), others(), hangul()]);
    for (const { reason } of results) if (reason) throw reason;
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
