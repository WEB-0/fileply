// Run against the local Fileply server. Pass --direct after the URL to start
// from the OCR tool instead of the empty source-text view.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage({ viewport: { width: 1360, height: 850 }, serviceWorkers: 'block' });
    const errors = [];
    p.on('pageerror', error => errors.push(error.message));
    p.setDefaultTimeout(30000);
    await p.goto(base + '?dev&lang=ko', { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => window.PS);
    await p.evaluate(async () => {
      const pdf = await PS.pdf.newPdf();
      const canvas = document.createElement('canvas');
      canvas.width = 2090; canvas.height = 1540;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fffcf5'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.font = 'bold 72px "Apple SD Gothic Neo", sans-serif';
      ctx.fillStyle = '#18325a'; ctx.fillText('과학 실험실 안전 안내문', 100, 175);
      ctx.fillStyle = '#262626'; ctx.font = '50px "Apple SD Gothic Neo", sans-serif';
      ctx.fillText('실험실에서는 반드시 보호 안경을 착용하세요.', 100, 310);
      ctx.fillText('제출 기한 2026년 12월 31일', 100, 410); ctx.fillText('평가 기준 100점', 1230, 410);
      ctx.fillText('보호자 서명', 100, 535); ctx.fillText('담당 교사 확인', 1230, 535);
      ctx.fillText('Complete the safety checklist before class.', 100, 650);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.93));
      const image = await pdf.embedJpg(await blob.arrayBuffer());
      const page = pdf.addPage([canvas.width * 72 / 300, canvas.height * 72 / 300]);
      page.drawImage(image, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
      pdf.addPage().drawText('Untouched page');
      const file = new File([await PS.pdf.savePdf(pdf)], 'scan.pdf', { type: 'application/pdf' });
      window.ocrFile = file;
      window.ocrBytes = new Uint8Array(await file.arrayBuffer());
      document.addEventListener('click', event => {
        const link = event.target.closest?.('a[download]');
        if (!link) return;
        event.preventDefault();
        window.ocrCopy = fetch(link.href).then(r => r.arrayBuffer());
      }, true);
      PS.go('edit', [file]);
    });
    await p.waitForSelector('.ed-canvas');
    const changes = () => p.evaluate(() => document.querySelector('.ed')._editor.st.ocr);
    if (process.argv.includes('--direct')) {
      await p.click('[data-ed-tool="ocr"]');
    } else {
      await p.click('[data-ed-tool="source"]');
      await p.click('.ed-scan-link');
    }
    const title = p.locator('.ed-ocr-hit[aria-label*="과학"]');
    const changed = p.locator('.ed-ocr-hit.changed');
    await title.waitFor();
    assert.ok(await p.locator('.ed-ocr-hit').count() >= 7);
    assert.deepEqual(await changes(), {});
    const id = await title.getAttribute('data-line');
    await title.click();
    assert.match(await p.inputValue('.ed-src-input'), /과학 실험실/);
    await p.fill('.ed-src-input', '안전 교육 결과');
    await p.click('.ed-src-apply');
    await changed.waitFor();
    const expected = await changes();
    assert.deepEqual(Object.keys(expected), ['1']);
    assert.deepEqual(Object.keys(expected[1]), [id]);
    assert.equal(expected[1][id].text, '안전 교육 결과');
    await changed.click();
    await p.click('.ed-src-restore');
    await title.waitFor();
    assert.deepEqual(await changes(), {});
    await p.keyboard.press('Control+z');
    await changed.waitFor();
    assert.deepEqual(await changes(), expected);
    await p.keyboard.press('Control+Shift+z');
    await title.waitFor();
    assert.deepEqual(await changes(), {});
    await p.keyboard.press('Control+z');
    await changed.waitFor();
    await p.click('.ed-save');
    await p.locator('.result-item').first().locator('button').first().click();
    await p.waitForFunction(() => window.ocrCopy);
    const { texts, intact, visible, leftover } = await p.evaluate(async () => {
      const doc = await window.pdfjsLib.getDocument({ data: await window.ocrCopy }).promise;
      try {
        const texts = [];
        for (let n = 1; n <= doc.numPages; n++) texts.push(await PS.pdf.pageText(doc, n));
        const current = new Uint8Array(await ocrFile.arrayBuffer());
        // The replacement is shorter. Check that the old title is gone from
        // the visible scan as well as from the searchable text layer.
        const rendered = await PS.pdf.renderPage(doc, 1, { dpi: 300 });
        const ctx = rendered.getContext('2d');
        function inkAt(x, w) {
          const pixels = ctx.getImageData(x, 90, w, 120).data;
          let count = 0;
          for (let i = 0; i < pixels.length; i += 4) if (pixels[i] < 145) count++;
          return count;
        }
        const visible = inkAt(90, 400), leftover = inkAt(620, 200);
        rendered.width = rendered.height = 0;
        return { texts, visible, leftover, intact: ocrBytes.length === current.length && ocrBytes.every((v, i) => v === current[i]) };
      } finally { await doc.destroy(); }
    });
    assert.equal(texts.length, 2);
    const scan = texts[0].replace(/\s+/gu, '');
    assert.equal(scan.match(/안전교육결과/g)?.length, 1);
    assert.doesNotMatch(scan, /과학|안전안내문/);
    assert.match(scan, /반드시보호안경/);
    assert.match(scan, /safetychecklistbeforeclass/);
    assert.match(texts[1], /Untouched page/);
    assert.ok(visible > 500, 'The replacement must be visible on the page.');
    assert.equal(leftover, 0, 'A shorter replacement must erase the full original title.');
    assert.equal(intact, true);
    assert.deepEqual(errors, []);
    console.log('Editor OCR passed – scan, edit, restore, undo/redo, searchable PDF readback and original integrity.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
