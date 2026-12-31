const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
const site = process.argv[2] || 'http://127.0.0.1:19743/';
(async()=>{
  const b = await chromium.launch({channel:'chrome'});
  try {
    for (const lang of ['ko','en']) {
      const p = await b.newPage({viewport:{width:320,height:804}});
      p.setDefaultTimeout(15000);
      const errors = [];
      p.on('pageerror',e=>errors.push(e.message));
      await p.goto(site + '?dev&lang=' + lang);
      await p.waitForFunction(()=>window.PS);
      await p.evaluate(async () => {
        const d = new DataTransfer();
        d.items.add(await PS.sample.pdf(1,{name:'A.pdf'}));
        d.items.add(new File(['abc'],'clip.mp4',{type:'video/mp4'}));
        d.items.add(await PS.sample.pdf(2,{name:'B.pdf'}));
        document.querySelector('.studio-hero').dispatchEvent(new DragEvent('drop',{dataTransfer:d}));
      });
      // Files of one kind can have a page of their own, with the same list and the same filters.
      const names = () => p.locator('.start-row span, .desk-open').allTextContents();
      const scopes = p.locator('.start-scopes button');
      const files = ['A.pdf','clip.mp4','B.pdf'];
      assert.deepEqual(await names(), files);
      assert.equal(await scopes.count(),3);
      assert.ok(await p.locator('.start-choices [href="#/archive-create"]').isVisible());
      await scopes.nth(1).click();
      assert.deepEqual(await names(),['A.pdf','B.pdf']);
      assert.equal(await p.locator('.desk-tasks button').first().getAttribute('data-tool'),'merge');
      await p.click('#work-files');
      assert.equal(await p.locator('.tray-list li').count(),3);
      assert.equal(await p.locator('.tray-list input:checked').count(),2);
      await p.keyboard.press('Escape');
      await scopes.nth(2).click();
      assert.deepEqual(await names(),['clip.mp4']);
      assert.equal(await p.locator('.start-grid button').first().getAttribute('data-tool'),'video-edit');
      await scopes.first().click();
      assert.deepEqual(await names(),files);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await p.click('.start-choices [href="#/archive-create"]');
      await p.locator('.fileitem').nth(2).waitFor();
      assert.deepEqual(await p.locator('.fi-name').allTextContents(),files);
      await p.click('.work-side .btn-primary');
      await p.waitForSelector('.result-item');
      await p.click('#toggle-rail');
      await p.click('#brand');
      await p.waitForSelector('.hero-cta');
      await p.locator('.studio-hero input').setInputFiles(files.map(name => ({
        name, mimeType:'application/octet-stream', buffer:Buffer.from('demo'),
      })));
      await scopes.nth(1).click();
      await p.locator('.desk-remove').first().click();
      assert.equal(await p.innerText('.desk h1'),'B.pdf');
      assert.equal(await scopes.filter({hasText:'PDF 1'}).getAttribute('aria-pressed'),'true');
      await scopes.first().click();
      assert.deepEqual(await names(),['clip.mp4','B.pdf']);
      assert.deepEqual(errors,[]);
      console.log(lang,'mixed types, restored order, tray consistency and archive output passed');
      await p.close();
    }
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
