const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage();
    p.on('pageerror', (e) => console.log(e.message));
    const failures = [];
    p.on('requestfailed', (r) => {
      if (r.url().includes('tesseract')) failures.push(r.url());
    });
    await p.goto(base + '?dev&lang=ko');
    await p.locator('#offline-state[data-ready="true"]').waitFor();
    await p.click('#offline-state');
    await p.click('[data-pack=ocr]');
    await p.waitForSelector('[data-pack=ocr][data-ready=true]', { timeout: 60000 });
    const bytes = await p.evaluate(async () => {
      const key = (await caches.keys()).find((k) => k.endsWith(':ocr'));
      const cache = await caches.open(key);
      let size = 0;
      for (const r of await cache.keys()) size += (await (await cache.match(r)).blob()).size;
      return size;
    });
    console.log('OCR cache', bytes);
    await p.context().setOffline(true);
    await p.reload();
    await p.waitForFunction(() => window.PS);
    const out = await p.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 1400;
      c.height = 540;
      const g = c.getContext('2d');
      g.fillStyle = 'white';
      g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = 'black';
      g.font = 'bold 86px Arial';
      g.fillText('SEOUL REPORT', 100, 165);
      g.font = 'bold 86px sans-serif';
      g.fillText('서울 학교', 100, 340);
      const file = new File([await new Promise((r) => c.toBlob(r))], 'image.png', { type: 'image/png' });
      const [txt] = await PS.run('image-ocr', [file], { lang: 'kor+eng', out: 'one' });
      const { PDFDocument } = await PS.lib.pdflib();
      const pdf = await PDFDocument.create();
      const png = await pdf.embedPng(c.toDataURL());
      pdf.addPage([700, 270]).drawImage(png, { width: 700, height: 270 });
      const scan = new File([await pdf.save()], 'scan.pdf', { type: 'application/pdf' });
      const results = await PS.run('ocr', [scan], { lang: 'kor+eng', out: 'both', dpi: 144 });
      const searched = results.find((r) => r.name.endsWith('.pdf'));
      const { openDoc } = await import('./js/core/pdf.js');
      const doc = await openDoc(new File([searched.blob], 'result.pdf', { type: 'application/pdf' }));
      try {
        const page = await doc.getPage(1);
        return [await txt.blob.text(), (await page.getTextContent()).items.map((i) => i.str).join('')];
      } finally {
        await doc.destroy();
      }
    });
    assert.deepEqual(failures, []);
    console.log(out);
    for (const text of out) {
      assert.match(text, /SEOUL/);
      assert.match(text.replace(/\s/g, ''), /서울/);
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
