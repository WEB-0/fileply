const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await b.newPage();
    await p.goto((process.argv[2] || 'http://127.0.0.1:4173/') + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    p.on('requestfailed', (r) => console.log('Failed', r.url()));
    for (const [lang, phrase, font] of [
      ['chi_sim', '中文测试', 'PingFang SC'],
      ['chi_tra', '中文測試', 'PingFang TC'],
      ['jpn', '日本語', 'Hiragino Sans'],
    ]) {
      const res = await p.evaluate(
        async ({ lang, phrase, font }) => {
          const c = document.createElement('canvas');
          c.width = 1400;
          c.height = 470;
          const g = c.getContext('2d');
          g.fillStyle = 'white';
          g.fillRect(0, 0, c.width, c.height);
          g.fillStyle = 'black';
          g.font = '100px "' + font + '", sans-serif';
          g.fillText(phrase, 110, 190);
          const image = new File([await new Promise((r) => c.toBlob(r))], 'sample.png', {
            type: 'image/png',
          });
          const [text] = await PS.run('image-ocr', [image], { lang, out: 'one' });
          const { PDFDocument } = await PS.lib.pdflib();
          const doc = await PDFDocument.create();
          const img = await doc.embedPng(c.toDataURL());
          doc.addPage([700, 235]).drawImage(img, { width: 700, height: 235 });
          const input = new File([await doc.save()], 'scan.pdf', { type: 'application/pdf' });
          const results = await PS.run('ocr', [input], { lang, dpi: 144, out: 'both' });
          const { openDoc } = await import('./js/core/pdf.js');
          const pdf = await openDoc(
            new File([results.find((o) => o.name.endsWith('.pdf')).blob], 'output.pdf'),
          );
          try {
            const page = await pdf.getPage(1);
            return [
              await text.blob.text(),
              await results.find((o) => o.name.endsWith('.txt')).blob.text(),
              (await page.getTextContent()).items.map((t) => t.str).join(''),
            ].map((s) => s.replace(/\s/g, ''));
          } finally {
            await pdf.destroy();
          }
        },
        { lang, phrase, font },
      );
      console.log(lang, res);
      for (const s of res) assert.ok(s.includes(phrase));
    }
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
