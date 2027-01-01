const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const url = process.argv[2] || 'http://127.0.0.1:19743/';
const credit = '© 2026 fileply. All rights reserved. Developed by KKH.';
async function checkFooter(foot) {
  const line = foot.locator('small');
  assert.equal(await line.innerText(), credit);
  assert.ok(await line.isVisible());
  assert.doesNotMatch(await foot.innerText(), /@|제작|Made by/i);
  assert.ok(await foot.evaluate(el => el.scrollWidth <= el.clientWidth));
}
(async () => {
  const browser = await chromium.launch({channel:process.argv[3] || 'chrome'});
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
        assert.equal(await foot.locator('a').count(), 2);
        if (!path) {
          const tools = foot.locator('#offline-state');
          const label = lang === 'ko' ? '확장 도구 설치' : 'Install extra tools';
          assert.equal(await tools.innerText(), label);
          await tools.click();
          const dialog = p.getByRole('dialog', { name: label, exact: true });
          const install = dialog.locator('[data-pack=pdf][data-ready=false]');
          assert.equal(await install.innerText(), lang === 'ko' ? '설치' : 'Install');
          await p.keyboard.press('Escape');
        }
        await checkFooter(foot);
        assert.equal(await foot.locator('a[href^="mailto:"]').count(), 0);
        assert.equal(await foot.locator('.privacy-link').innerText(),lang==='ko'?'개인정보 안내':'Privacy');
        const privacy = await foot.locator('.privacy-link').evaluate(a=>a.href);
        assert.equal(privacy, url + (lang === 'ko' ? 'about/ko.html#privacy' : 'about/#privacy'));
        assert.equal(await foot.locator('.issue-link').getAttribute('href'),'https://github.com/WEB-0/fileply/issues');
        await p.goto(privacy);
        await p.waitForSelector('#privacy details[open]');
        assert.ok(await p.locator('a[href="https://github.com/WEB-0/fileply"]').isVisible());
        assert.ok(await p.locator('#privacy a[href="privacy.html"]').isVisible());
        assert.equal(await p.locator('#privacy a[href="privacy.html"]').evaluate(a => a.href), url + 'about/privacy.html');
        await checkFooter(p.locator('footer'));
      }
    }
    const response = await p.goto(url + 'about/privacy.html');
    assert.equal(response.status(), 200);
    assert.equal(await p.locator('h1').innerText(), 'Fileply 개인정보 처리방침');
    assert.equal(await p.locator('h2[id^="article-"]').count(), 12);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors,[]);
    console.log('Workspace, stamp and about footers passed in both languages.');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
