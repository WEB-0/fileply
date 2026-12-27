const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
const url = process.argv[2] || 'http://127.0.0.1:19743/';
(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    for (const lang of ['ko','en']) {
      const p = await browser.newPage({viewport:{width:390,height:812}});
      const errors = [];
      p.on('pageerror',error=>errors.push(error.message));
      p.setDefaultTimeout(16000);
      await p.goto(url + '?dev&lang=' + lang);
      await p.waitForFunction(() => window.PS);
      await p.evaluate(async () => PS.go('merge',[await PS.sample.pdf(2),await PS.sample.pdf(1)]));
      await p.click('.work-side .btn-primary');
      await p.waitForSelector('.result-name');
      assert.equal(await p.locator('.next-copy small:visible').count(),3);
      await p.fill('.name-inp','together');
      const next = p.locator('.next-buttons [data-tool]').first();
      assert.equal(await next.getAttribute('data-tool'),'page-numbers');
      assert.equal(await p.locator('.next [data-tool=merge]').count(),0);
      await next.click();
      await p.waitForSelector('.simple[data-tool=page-numbers] .fi-name');
      assert.equal(await p.innerText('.fi-name'),'together.pdf');
      await p.waitForSelector('.preview-sheet');
      assert.ok(await p.locator('.preview-sheet').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
      await p.click('.page-zoom');
      await p.waitForSelector('dialog .enlarged-sheet');
      await p.keyboard.press('Escape');
      assert.equal(await p.locator('.page-zoom:focus').count(),1);
      await p.click('.work-side .btn-primary');
      await p.waitForSelector('.result-item');
      assert.equal(await next.getAttribute('data-tool'),'compress');
      await p.evaluate(async () => PS.go('image-compress',[await PS.sample.image(220,160),await PS.sample.image(320,180)]));
      await p.click('.work-side .btn-primary');
      await p.locator('.result-item').nth(1).waitFor();
      await p.locator('.name-inp').nth(1).fill('second');
      await p.locator('.next select').selectOption({index:2});
      assert.equal(await p.locator('.next .tray-compare').count(),0);
      assert.equal(await next.getAttribute('data-tool'),'image-to-pdf');
      await next.click();
      await p.waitForSelector('.simple[data-tool=image-to-pdf] .fi-name');
      assert.equal(await p.locator('.fileitem').count(),1);
      assert.match(await p.innerText('.fi-name'),/^second\./);
      assert.deepEqual(errors,[]);
      console.log(lang,'merge, page numbering, compression and renamed single-image handoff passed');
      await p.close();
    }
  } finally { await browser.close(); }
})().catch(e=>{ console.error(e);process.exitCode=1; });
