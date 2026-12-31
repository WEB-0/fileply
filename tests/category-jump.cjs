const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const site = process.argv[2] || 'http://127.0.0.1:19743/';

(async () => {
  const browser = await chromium.launch({ channel:'chrome' });
  try {
    for (const lang of ['ko','en']) {
      const p = await browser.newPage({ viewport:{ width:1280, height:730 } });
      p.setDefaultTimeout(12000);
      await p.goto(site + '?lang=' + lang + '#/tools');
      await p.waitForSelector('.catalog-jump select', { state:'attached' });
      await p.evaluate(() => document.fonts.ready);
      await p.click('.catalog-fold');
      const picker = p.locator('.catalog-jump select');
      await picker.selectOption('media');
      const section = p.locator('.catalog-section[data-section=media] summary');
      assert.ok(await section.evaluate(el => document.activeElement === el && el.parentNode.open));
      await p.click('.catalog-fold');
      await p.click('.catalog-fold');
      await picker.selectOption('image');
      const pos = await p.evaluate(() => window.scrollY);
      assert.ok(pos > 500);
      assert.ok(await p.evaluate(() => document.activeElement.getBoundingClientRect().top >=
        document.querySelector('.catalog-heading').getBoundingClientRect().bottom - 1));
      await p.keyboard.press('/');
      await p.keyboard.type('PDF');
      assert.equal(await p.evaluate(() => window.scrollY), 0);
      assert.ok(await p.locator('.catalog-jump').isHidden());
      await p.keyboard.press('Escape');
      assert.ok(Math.abs(await p.evaluate(() => window.scrollY) - pos) < 2);
      await p.click('.top-nav [href="#/tools/media"]');
      await p.waitForSelector('.top-nav [href="#/tools/media"][aria-current]');
      assert.equal(await picker.count(), 0);
      const headings = p.locator('.tool-part h2');
      await p.click('.top-nav [href="#/tools/pdf"]');
      await headings.first().waitFor();
      for (const width of [1280, 390]) {
        await p.setViewportSize({ width, height:730 });
        await p.evaluate(() => scrollTo(0, 0));
        await picker.selectOption('security');
        const at = await headings.nth(3).evaluate(el => ({ focused:document.activeElement === el,
          top:el.getBoundingClientRect().top, bar:document.querySelector('.top').getBoundingClientRect().bottom }));
        assert.ok(at.focused && at.top >= at.bar && at.top < at.bar + 60, width + ' ' + JSON.stringify(at));
      }
      await p.setViewportSize({ width:1280, height:730 });
      await p.click('.top-nav [href="#/tools/media"]');
      await p.waitForSelector('.top-nav [href="#/tools/media"][aria-current]');
      const term = lang === 'ko' ? 'PDF 합치기' : 'Merge PDF';
      await p.fill('.search-inp', term);
      await p.click('.search-all');
      await p.waitForSelector('.tool-link[href="#/merge"]');
      assert.equal(await p.inputValue('.search-inp'), term);
      assert.equal(await p.evaluate(() => window.scrollY), 0);
      await p.goBack();
      await p.waitForSelector('.search-all');
      assert.equal(await p.inputValue('.search-inp'), term);
      await p.close();
      console.log(lang,'section and heading jumps, focus, scroll restoration and wider search passed');
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
