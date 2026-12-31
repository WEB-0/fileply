const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:19743/';

(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    for (const [width,lang] of [[320,'en'], [390,'ko'], [1280,'ko']]) {
      const p = await browser.newPage({viewport:{width,height:810}, isMobile:width<600, hasTouch:width<600});
      p.setDefaultTimeout(18000);
      const errors = [];
      p.on('pageerror', e => errors.push(e.message));
      await p.goto(base+'?dev&lang='+lang);
      await p.waitForFunction(() => window.PS);
      await p.evaluate(async () => {
        const dt = new DataTransfer();
        for (const name of ['a.pdf','b.pdf']) dt.items.add(await PS.sample.pdf(5,{name}));
        document.querySelector('.studio-hero').dispatchEvent(new DragEvent('drop',{dataTransfer:dt}));
      });
      await p.click('.desk-tasks [data-tool=merge]');
      await p.waitForSelector('.fileitem');
      await p.click('#work-files');
      await p.locator('.tray-list input').first().uncheck();
      const group = p.locator('#view-name a[href="#/tools/pdf"]');
      assert.ok(await group.isHidden());
      await p.locator('.tray-list input').last().uncheck(); // nothing left to return to
      assert.ok(await group.isVisible() && await p.locator('.back-to-files').isHidden());
      await p.locator('.tray-list input').last().check();
      await p.keyboard.press('Escape');
      await p.click('.back-to-files');
      await p.waitForSelector('.desk h1');
      assert.equal(await p.innerText('.desk h1'), 'b.pdf');
      assert.ok(await p.locator('.start-work h1:focus').count());
      await p.fill('.search-inp', lang==='ko' ? 'PDF 편집' : 'Edit PDF');
      await p.click('.tool-link[href="#/edit"]');
      await p.waitForSelector('.ed-canvas');
      await p.locator('[data-ed-tool="date"]').click(); // stamp today's date
      await p.waitForSelector('.ed-svg [data-id]');
      for (const w of [320,390,660,768,1024,1280]) {
        await p.setViewportSize({width:w,height:810});
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),lang+' editor '+w);
      }
      await p.setViewportSize({width,height:810});
      await p.click('.ed-exit');
      await p.waitForSelector('.modal-foot .btn-danger');
      await p.keyboard.press('Escape');
      assert.ok(await p.locator('.ed-svg [data-id]').count());
      await p.click('.ed-exit');
      await p.click('.modal-foot .btn-danger');
      await p.click('.back-to-files');
      await p.waitForSelector('.desk h1');
      assert.equal(await p.inputValue('.search-inp'),'');
      assert.equal(await p.evaluate(() => scrollY),0);
      await p.goto(base+'?dev&lang='+lang+'#/split');
      await p.waitForSelector('.dropzone');
      assert.equal(await p.locator('.back-to-files').count(),0);
      assert.ok(await p.locator('#view-name a[href="#/tools/pdf"]').isVisible());
      assert.deepEqual(errors,[]);
      console.log(lang,width,'checked selection, editor fit, discard guard, direct links');
      await p.close();
    }
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
