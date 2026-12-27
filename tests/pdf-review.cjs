const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const url = process.argv[2] || 'http://127.0.0.1:19743/';
(async () => {
  const b = await chromium.launch({ channel:'chrome' });
  try {
    const p = await b.newPage();
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    p.setDefaultTimeout(15000);
    for (const [lang,width] of [['ko',320],['en',1366]]) {
      await p.setViewportSize({width,height:820});
      await p.goto(url + '?dev&lang=' + lang);
      await p.waitForFunction(() => window.PS);
      await p.evaluate(async () => {
        const doc = await PS.pdf.newPdf();
        for (const text of ['Cover','reader@example.test','010-0000-0000','','','990101-1******']) {
          const page = doc.addPage([440,560]);
          if (text) page.drawText(text,{x:22,y:300,size:18});
        }
        PS.go('share-check',[new File([await PS.pdf.savePdf(doc)],'sample.pdf',{type:'application/pdf'})]);
      });
      const btn = p.locator('.text-review button').first();
      await btn.waitFor();
      assert.equal(await p.innerText('.text-findings'),'');
      await btn.evaluate(el => { el.click(); el.click(); });
      await p.getByText(/검사를 중지|Check stopped/).waitFor();
      assert.equal(await p.innerText('.text-findings'),'');
      await btn.click();
      await p.waitForSelector('.text-findings dd');
      const text = await p.innerText('.text-findings');
      assert.doesNotMatch(text,/reader|990101|010-0000/);
      assert.deepEqual(await p.locator('.text-findings dd').allTextContents(),
        ['6','3','2','4-5'].map(n => n + (lang === 'ko' ? '쪽' : '')));
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await p.click('.review-copy .btn-primary');
      await p.click('.review-inline summary');
      await btn.click();
      await p.waitForSelector('.text-findings dd');
      assert.equal(await p.innerText('.text-findings'),text);
      assert.match(await p.innerText('.review-inline summary'), /3쪽|3 pages/);
    }
    assert.deepEqual(errors,[]);
    console.log('Page checks, stop/retry, metadata copy and inline report passed in Korean and English');
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
