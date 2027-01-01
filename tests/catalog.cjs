const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const site = process.argv[2] || 'http://127.0.0.1:19743/';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const lang of ['ko','en']) {
      const p = await browser.newPage({ viewport: { width: 320, height: 740 } });
      p.setDefaultTimeout(15000);
      const errors = [];
      p.on('pageerror', e => errors.push(e.message));
      await p.goto(site + '?dev&lang=' + lang + '#/tools');
      await p.waitForSelector('.catalog-section');
      const sections = p.locator('.catalog-section');
      const open = p.locator('.catalog-section[open]');
      const shown = p.locator('.tool-link:visible');
      const total = Number(await p.innerText('.catalog-heading small'));
      const fits = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
      assert.equal(await sections.count(),6);
      assert.equal(await open.count(),0);
      assert.ok(await fits());
      await p.click('.catalog-fold');
      // Merged tools for two kinds of files stand in both sections. The number above counts them once.
      const counts = (await p.locator('.catalog-section summary small').allInnerTexts()).map(Number);
      assert.equal(await shown.count(), counts.reduce((sum, n) => sum + n, 0));
      assert.equal(total, await p.evaluate(async () => {
        const { groupFor } = await import('./js/groups.js');
        return new Set([...document.querySelectorAll('.catalog .tool-link')].map(a => a.getAttribute('href').slice(2)).map(id => groupFor(id)?.id ?? id)).size;
      }));
      const headings = await p.locator('.tool-part h2').count();
      assert.ok(headings > 5);
      await p.click('.layout-toggle [data-id=list]');
      assert.equal(await p.locator('.tool-grid.as-list').count(), await p.locator('.tool-grid').count());
      await p.click('.catalog-fold');
      await p.click('.catalog-section[data-section=pdf] summary');
      assert.equal(await open.count(),1);
      assert.equal(await shown.count(),Number(await open.locator('summary small').innerText()));
      await p.fill('.search-inp','PDF');
      assert.ok(await p.locator('.catalog-fold').isHidden());
      assert.equal(await p.locator('.tool-link[href^="#/pdf-to-"]').count(),1);
      await p.fill('.search-inp','');
      assert.equal(await open.count(),1);
      await p.click('.tool-link[href="#/merge"]');
      await p.waitForSelector('.tool-head');
      await p.goBack();
      await p.waitForSelector('.catalog-section[open]');
      assert.equal(await open.count(),1);
      await p.click('#toggle-rail');
      await p.click('#brand');
      await p.waitForSelector('.studio-hero');
      await p.evaluate(async () => {
        const dt = new DataTransfer();
        dt.items.add(await PS.sample.pdf(3));
        document.querySelector('.studio-hero').dispatchEvent(new DragEvent('drop', {dataTransfer:dt}));
      });
      await p.waitForSelector('.desk h1');
      assert.ok(await p.locator('[data-format=docx]').isVisible());
      const title = await p.evaluate(() => PS.TOOLS.find(t => t.id === 'pdf-to-text').title);
      await p.fill('.search-inp', title);
      await p.press('.search-inp','Enter');
      await p.waitForSelector('.tool-modes a[href="#/pdf-to-text"][aria-current]');
      assert.equal(await p.innerText('.fi-name'),'sample.pdf');
      assert.ok(await fits());
      assert.deepEqual(errors,[]);
      console.log(lang, total, 'menus, folding, exact search and file handoff passed');
      await p.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
