const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const site = process.argv[2] || 'http://127.0.0.1:19743/';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const lang of ['ko', 'en']) {
      const p = await browser.newPage({ viewport: { width: 320, height: 740 } });
      p.setDefaultTimeout(12000);
      await p.goto(site + '?lang=' + lang + '#/tools');
      await p.click('#toggle-rail');
      const summaries = p.locator('.top-nav summary');
      const on = p.locator('.top-nav a[aria-current]');
      await summaries.last().click();
      assert.equal(await p.locator('.top-nav details[open]').count(), 1);
      await p.click('.top-nav a[href="#/tools/optimize"]');
      await p.waitForSelector('.rail:not([open])', {state:'attached'});
      await p.click('#toggle-rail');
      assert.equal(await on.getAttribute('href'), '#/tools/optimize');
      assert.ok(await on.evaluate(a => a.getBoundingClientRect().bottom <= a.closest('nav').getBoundingClientRect().bottom));
      await p.click('.rail-close');
      await p.waitForSelector('#toggle-rail[aria-expanded="false"]');
      await p.click('#toggle-rail');
      await p.keyboard.press('Escape');
      await p.waitForSelector('#toggle-rail[aria-expanded="false"]');
      await p.setViewportSize({width:1200,height:800});
      await p.waitForSelector('.rail[open]');
      assert.equal(await p.locator('.top-nav details[open]').count(), 2);
      await p.locator('.save-tool').first().click();
      assert.equal(await p.innerText('.top-nav a[href="#/favorites"] small'), '1');
      await p.locator('.tool-link').first().click();
      await p.waitForSelector('.fav-btn[aria-pressed="true"]');
      await p.click('.fav-btn');
      assert.ok(await p.locator('.top-nav a[href="#/favorites"] small').isHidden());
      await p.click('.top-nav a[href="#/recent"]');
      assert.equal(await p.innerText('.top-nav a[href="#/recent"] small'), '1');
      await p.click('.catalog-heading .text-button');
      assert.ok(await p.locator('.top-nav a[href="#/recent"] small').isHidden());
      await p.close();
      console.log(lang, 'drawer, active section, responsive layout and counts passed');
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
