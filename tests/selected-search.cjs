const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const url = process.argv[2] || 'http://127.0.0.1:19743/';
(async () => {
  const b = await chromium.launch({channel:'chrome'});
  try {
    for (const [lang,width] of [['ko',390],['en',320]]) {
      const p = await b.newPage({viewport:{width,height:816}});
      const errors = [];
      p.on('pageerror',e => errors.push(e.message));
      p.setDefaultTimeout(15000);
      const pdf = name => p.evaluate(async name => {
        const dt = new DataTransfer();
        dt.items.add(await PS.sample.pdf(2,{ name }));
        document.querySelector('.studio-hero').dispatchEvent(new DragEvent('drop',{dataTransfer:dt}));
      },name);
      await p.goto(url + '?lang=' + lang + '&dev');
      await p.waitForFunction(() => window.PS);
      await pdf('a.pdf');
      await p.click('[data-task=convert]');
      const direct = id => p.locator('.start-choices a[href="#/' + id + '"]');
      assert.ok(await direct('pdf-to-docx').isVisible());
      assert.ok(await direct('pdf-to-text').isVisible());
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await p.fill('.search-inp','Word');
      assert.equal(await p.locator('.tool-link[href="#/password"]').count(),0);
      assert.ok(await direct('pdf-to-docx').isVisible());
      assert.equal(await p.locator('.catalog .tool-link:visible').count(),0);
      await p.click('.other-matches');
      assert.ok(await p.locator('.catalog .tool-link:visible').count() > 0);
      await p.click('.choice-matches button');
      await p.click('[data-task=privacy]');
      assert.ok(await direct('redact').isVisible());
      await p.click('[data-task=edit]');
      assert.ok(await direct('sign').isVisible());
      await p.fill('.search-inp', lang==='ko'?'서명':'sign');
      assert.ok(await direct('sign').isVisible());
      await pdf('b.pdf');
      assert.equal(await direct('sign').count(),0);
      await p.press('.search-inp','Enter');
      assert.equal(await p.locator('.start-row').count(),2);
      await p.fill('.search-inp','pdf-to-text');
      assert.equal(await direct('pdf-to-text').count(),0);
      await p.locator('.start-row button').first().click();
      assert.ok(await direct('pdf-to-text').isVisible());
      await p.click('.choice-matches button');
      assert.equal(await p.inputValue('.search-inp'),'');
      assert.equal(await p.getAttribute('[data-task=top]','aria-pressed'),'true');
      await p.click('[data-task=convert]');
      await direct('pdf-to-text').click();
      await p.waitForSelector('.simple[data-tool=pdf-to-text] .fi-name');
      assert.equal(await p.innerText('.fi-name'),'b.pdf');
      await p.click('.work-side .btn-primary');
      assert.match(await p.inputValue('.text-preview'),/Page 2/);
      await p.goto(url + '?lang=' + lang + '&dev');
      await p.waitForFunction(() => window.PS);
      await pdf('old.pdf');
      await pdf('new.pdf');
      await p.fill('.search-inp','file-diff');
      await direct('file-diff').click();
      await p.locator('.diff-initial').nth(1).waitFor();
      assert.deepEqual(await p.locator('.diff-initial').allTextContents(),['old.pdf','new.pdf']);
      assert.deepEqual(errors,[]);
      console.log(lang,'direct tasks, compatible search, reselecting files, text export and comparison passed');
      await p.close();
    }
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
