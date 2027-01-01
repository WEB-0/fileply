const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const site = process.argv[2] || 'http://127.0.0.1:19743/';
const pages = ['', 'tools', 'favorites', 'recent', 'tools/pdf', 'tools/hangul', 'tools/image', 'tools/media', 'tools/cad', 'tools/other'];

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const lang of ['ko', 'en']) {
      const p = await browser.newPage({ viewport: { width: 320, height: 740 } });
      p.setDefaultTimeout(12000);
      await p.goto(site + '?lang=' + lang + '#/tools');
      const on = p.locator('.top-nav a[aria-current]');
      const recent = p.locator('.top-nav a[href="#/recent"] small');
      const drawer = async () => {
        await p.click('#toggle-rail');
        await p.waitForSelector('#rail:modal');
      };
      await drawer();
      assert.deepEqual(await p.locator('.top-nav a').evaluateAll(links => links.map(a => a.hash.slice(2))), pages);
      // Every page is within reach without scrolling the drawer.
      assert.ok(await p.locator('.top-nav').evaluate(nav => nav.scrollHeight <= nav.clientHeight));
      await p.click('.top-nav a[href="#/tools/other"]');
      await p.waitForSelector('.rail:not([open])', {state:'attached'});
      await drawer();
      assert.equal(await on.getAttribute('href'), '#/tools/other');
      await p.click('.rail-close');
      await p.waitForSelector('#toggle-rail[aria-expanded="false"]');
      await drawer();
      await p.keyboard.press('Escape');
      await p.waitForSelector('#toggle-rail[aria-expanded="false"]');
      await p.setViewportSize({width:1200,height:800});
      await p.waitForSelector('.rail[open]');
      await p.locator('.save-tool').first().click();
      assert.equal(await p.innerText('.top-nav a[href="#/favorites"] small'), '1');
      await p.locator('.tool-link').first().click();
      await p.waitForSelector('.fav-btn[aria-pressed="true"]');
      // The tool belongs to the group, and the bar leads back to it.
      assert.equal(await on.getAttribute('href'), '#/tools/other');
      assert.equal(await p.innerText('#view-name'), await p.innerText('.top-nav a[href="#/tools/other"]'));
      await p.click('.fav-btn');
      assert.ok(await p.locator('.top-nav a[href="#/favorites"] small').isHidden());
      await p.click('#view-name a');
      await p.locator('.catalog h1').waitFor();
      assert.equal(new URL(p.url()).hash, '#/tools/other');
      await p.click('.top-nav a[href="#/recent"]');
      assert.equal(await recent.innerText(), '1');
      await p.click('.catalog-heading .text-button');
      assert.ok(await recent.isHidden());
      await p.click('#toggle-rail');
      assert.equal(await p.locator('#rail').isVisible(), false);
      await p.close();
      console.log(lang, 'six groups, drawer, active page, way back and counts passed');
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
