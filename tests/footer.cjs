const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const url = process.argv[2] || 'http://127.0.0.1:19743/';
(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const p = await browser.newPage({viewport:{width:320,height:780}});
    p.setDefaultTimeout(15000);
    const errors = [];
    p.on('pageerror',e=>errors.push(e.message));
    for (const lang of ['ko','en']) {
      for (const path of ['', 'stamp/']) {
        await p.goto(url + path + '?lang=' + lang);
        await p.waitForSelector(path ? '.stamp-links' : '.studio-hero');
        const foot = p.locator('footer');
        assert.equal(await foot.locator('a').count(), 3);
        assert.doesNotMatch(await foot.innerText(), /@|제작|Made by/i);
        assert.equal(await foot.locator('a[href^="mailto:"]').count(), 0);
        assert.equal(await foot.locator('.privacy-link').innerText(),lang==='ko'?'개인정보 안내':'Privacy');
        assert.ok(await foot.evaluate(el => el.scrollWidth <= innerWidth));
        const privacy = await foot.locator('.privacy-link').evaluate(a=>a.href);
        assert.equal(privacy, url + (lang === 'ko' ? 'about/ko.html#privacy' : 'about/#privacy'));
        assert.equal(await foot.locator('.issue-link').getAttribute('href'),'https://github.com/WEB-0/fileply/issues');
        await p.goto(privacy);
        await p.waitForSelector('#privacy details[open]');
        assert.doesNotMatch(await p.innerText('footer'), /@|제작|Made by/i);
      }
    }
    assert.deepEqual(errors,[]);
    console.log('Workspace, stamp and about footers passed in both languages.');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
