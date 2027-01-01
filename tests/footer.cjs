const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const url = process.argv[2] || 'http://127.0.0.1:19743/';
async function checkFooter(foot, { about = false } = {}) {
  const line = foot.locator('small');
  const year = await foot.evaluate(() => new Date().getFullYear());
  const credit = about ? ' Developed by KKH.' : '';
  const issues = foot.locator('a[href="https://github.com/WEB-0/fileply/issues"]');
  assert.equal(await issues.count(), about ? 1 : 0);
  if (about) assert.ok(await issues.isVisible());
  assert.equal(await line.innerText(), `© ${year} Fileply. All rights reserved.${credit}`);
  assert.ok(await line.isVisible());
  assert.doesNotMatch(await foot.innerText(), /@|제작|Made by/i);
  assert.ok(await foot.evaluate(el => el.scrollWidth <= el.clientWidth));
}
(async () => {
  const browser = await chromium.launch({channel:process.argv[3] || 'chrome'});
  try {
    const p = await browser.newPage({viewport:{width:320,height:780}, timezoneId:'Asia/Seoul'});
    await p.clock.install({time: new Date('2030-12-31T23:55:00+09:00')});
    p.setDefaultTimeout(15000);
    const errors = [];
    p.on('pageerror',e=>errors.push(e.message));
    for (const lang of ['ko','en']) {
      for (const path of ['', 'stamp/']) {
        await p.goto(url + path + '?lang=' + lang);
        await p.waitForSelector(path ? '.stamp-links' : '.studio-hero');
        const foot = p.locator('footer');
        assert.equal(await foot.locator('a').count(), 1);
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
        if (!path && lang === 'ko') {
          await p.clock.fastForward(5 * 60 * 1000);
          assert.equal(await foot.locator('#copyright-year').innerText(), '2031');
          await checkFooter(foot);
        }
        assert.equal(await foot.locator('a[href^="mailto:"]').count(), 0);
        assert.equal(await foot.locator('.privacy-link').innerText(),lang==='ko'?'개인정보 안내':'Privacy');
        const privacy = await foot.locator('.privacy-link').evaluate(a=>a.href);
        assert.equal(privacy, url + (lang === 'ko' ? 'about/ko.html#privacy' : 'about/#privacy'));
        await p.goto(privacy);
        await p.waitForSelector('#privacy details[open]');
        assert.ok(await p.locator('a[href="https://github.com/WEB-0/fileply"]').isVisible());
        assert.ok(await p.locator('#privacy a[href="privacy.html"]').isVisible());
        assert.equal(await p.locator('#privacy a[href="privacy.html"]').evaluate(a => a.href), url + 'about/privacy.html');
        await checkFooter(p.locator('footer'), { about: true });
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
