const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const url = process.argv[2] || 'http://127.0.0.1:19743/';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage({ viewport: { width: 390, height: 840 } });
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    p.setDefaultTimeout(15000);
    await p.goto(url + '?lang=en&dev');
    await p.waitForFunction(() => window.PS);
    const wait = async id => {
      await p.waitForSelector('.tool-modes a[aria-current][href="#/' + id + '"]');
      await p.waitForSelector('.tool-body > :not(.tool-loading)');
    };
    const change = async id => {
      await p.click('.tool-modes a[href="#/' + id + '"]');
      await wait(id);
    };
    for (const ids of [['nup','booklet','poster'],['page-numbers','header-footer'],['watermark','overlay']]) {
      await p.evaluate(async id => PS.go(id, [await PS.sample.pdf(4)]), ids[0]);
      await wait(ids[0]);
      if (ids[0] === 'watermark') await p.fill('.work-side textarea','Draft');
      for (const id of [...ids.slice(1), ids[0]]) {
        await change(id);
        assert.equal(await p.innerText('.fi-name'),'sample.pdf');
      }
      if (ids[0] === 'watermark') assert.equal(await p.inputValue('.work-side textarea'),'Draft');
    }
    await p.evaluate(async () => PS.go('image-to-pdf', [await PS.sample.image(100,120),await PS.sample.image(110,180)]));
    await wait('image-to-pdf');
    await change('photo-report');
    await p.locator('.fileitem').nth(1).waitFor();
    await change('image-to-pdf');
    await p.click('.work-side .btn-primary');
    await p.waitForSelector('.result-item');
    // The address of the former tool for Hangul documents opens the same page with that format.
    await p.evaluate(async () => PS.go('image-to-hwpx', [await PS.sample.image(100,120),await PS.sample.image(110,180)]));
    await wait('image-to-pdf');
    await p.click('.work-side .btn-primary');
    await p.locator('.result-item', { hasText: '.hwpx' }).waitFor();
    await p.evaluate(async () => PS.go('image-split',[await PS.sample.image(80,80),await PS.sample.image(90,80)]));
    await wait('image-split');
    await p.click('.tool-modes a[href="#/social-grid"]');
    await p.waitForSelector('.toast.warn');
    assert.equal(await p.locator('.fileitem').count(),2);
    await p.locator('.fileitem .icon-btn').last().click();
    await change('social-grid');
    assert.equal(await p.locator('.fileitem').count(),1);

    await p.evaluate(async () => {
      const { lib } = await import('./js/core/libs.js');
      const Zip = await lib.jszip();
      const zip = new Zip();
      zip.file('mimetype','application/epub+zip');
      zip.file('images/page.png',await PS.sample.image(80,120));
      const data = await zip.generateAsync({ type: 'blob' });
      PS.go('ebook-export', [new File([data],'pages.epub')]);
    });
    await wait('ebook-export');
    await change('comic-book');
    assert.equal(await p.innerText('.fi-name'),'pages.epub');
    await p.click('.work-side .btn-primary');
    await p.waitForSelector('.result-item');
    await p.evaluate(() => PS.go('qr'));
    await wait('qr');
    await p.fill('textarea:visible','Fileply');
    p.once('dialog', d => d.dismiss());
    await p.click('.tool-modes a[href="#/qr-read"]');
    assert.equal(await p.inputValue('textarea:visible'),'Fileply');
    p.once('dialog', d => d.accept());
    await change('qr-read');
    await p.waitForSelector('.dropzone');
    assert.deepEqual(errors, []);
    console.log('Print layouts, watermark draft, image handoff, file count guard, EPUB picture extraction and QR draft guard passed');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
