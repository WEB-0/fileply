const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const url = process.argv[2] || 'http://127.0.0.1:19743/';
(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  try {
    for (const lang of ['ko','en']) {
      const p = await b.newPage({ viewport: { width: 1240, height: 820 } });
      const errors = [];
      p.on('pageerror', e => errors.push(e.message));
      p.setDefaultTimeout(15000);
      await p.goto(url + '?lang=' + lang + '&dev#/tools');
      await p.waitForFunction(() => window.PS);
      const dir = await p.evaluate(async () => {
        const { groups, directory } = await import('./js/groups.js');
        return { count: directory().length, groups };
      });
      assert.equal(await p.locator('.tool-link').count(), dir.count);
      const categories = await p.locator('.top-nav a[href^="#/tools/"]').evaluateAll(links =>
        links.map(a => [a.hash, Number(a.querySelector('small').textContent)]));
      for (const [hash, count] of categories) {
        await p.click('.top-nav a[href="' + hash + '"]');
        await p.waitForSelector('.top-nav a[aria-current][href="' + hash + '"]');
        assert.equal(await p.locator('.tool-link').count(), count);
      }
      await p.click('.top-nav a[href="#/tools"]');
      await p.waitForSelector('.top-nav a[aria-current][href="#/tools"]');
      await p.fill('.search-inp', lang === 'ko' ? '쪽 회전' : 'rotate pages');
      await p.click('.tool-link[href="#/rotate-pages"]');
      await p.waitForSelector('.tool-body .dropzone');
      await p.click('.fav-btn');
      await p.click('.top-nav a[href="#/favorites"]');
      await p.click('.tool-link[href="#/rotate-pages"]');
      await p.waitForSelector('.tool-modes a[aria-current][href="#/rotate-pages"]');
      await p.click('.tool-modes a[href="#/organize"]');
      await p.waitForSelector('.tool-modes a[aria-current][href="#/organize"]');
      await p.evaluate(async () => PS.go('organize',[await PS.sample.pdf(3)]));
      await p.locator('.og-grid .thumb').nth(2).waitFor();
      await p.locator('.og-toolbar button').first().click();
      await p.waitForSelector('.og-each');
      assert.equal(await p.locator('.tool-modes').isVisible(), false);
      await p.click('.og-each');
      await p.locator('.og-foot button').nth(-2).click();
      await p.locator('.result-item').nth(2).waitFor();
      await p.evaluate(async () => PS.go('repair',[await PS.sample.pdf(1),await PS.sample.pdf(2)]));
      await p.locator('.fileitem').nth(1).waitFor();
      await p.click('.tool-modes a[href="#/web-optimize"]');
      await p.waitForFunction(() => location.hash === '#/web-optimize');
      await p.locator('.fileitem').nth(1).waitFor();
      await p.setViewportSize({width:320,height:740});
      for (const group of dir.groups) for (const { id } of group.items) {
        await p.evaluate(id => PS.go(id),id);
        await p.waitForSelector('.tool-modes a[href="#/' + id + '"][aria-current]');
        await p.waitForSelector('.tool-body > :not(.tool-loading)');
        assert.ok(await p.locator('.tool-modes').isVisible(), id);
        assert.equal(await p.locator('.tool-modes a').count(), group.items.length);
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), id);
      }
      assert.deepEqual(errors, []);
      console.log(lang, dir.count, 'cards, all category counts, deep links, favorites, extraction and mobile modes passed');
      await p.close();
    }
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exitCode=1; });
