const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const url = process.argv[2] || 'http://127.0.0.1:19743/';
(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await b.newPage({ viewport: { width: 390, height: 780 } });
    p.setDefaultTimeout(15000);
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    for (const lang of ['ko', 'en']) {
      await p.goto(url + '?dev&lang=' + lang);
      await p.waitForFunction(() => window.PS);
      const drop = async pair => p.evaluate(async pair => {
        const dt = new DataTransfer();
        dt.items.add(await PS.sample.image(770, 660, { name: 'photo.jpg' }));
        if (pair) dt.items.add(await PS.sample.pdf(2));
        document.querySelector('.studio-hero').dispatchEvent(new DragEvent('drop', { dataTransfer: dt }));
      }, pair);
      await drop(true);
      await p.click('.start-compare');
      await p.locator('.vc-stage canvas').nth(1).waitFor();
      assert.match(await p.innerText('.vc-labels'), /770 × 660/);
      await p.keyboard.press('Escape');
      await p.waitForSelector('.visual-compare', { state: 'detached' });
      assert.ok(await p.locator('.start-grid [data-tool=share-check]').isVisible());
      await p.locator('.start-row button').last().click();
      await p.click('#work-files');
      assert.equal(await p.locator('.tray-list input:checked').count(), 1);
      await p.locator('.tray-list input').last().check();
      await p.keyboard.press('Escape');
      assert.equal(await p.locator('.start-row').count(), 2);
      await p.click('.start-top button');
      await drop(false);
      assert.equal(await p.locator('.start-row').count(), 1);
      assert.equal(await p.locator('.start-grid [data-tool]:visible').count(), 6);
      assert.ok(await p.locator('.start-grid [data-tool=image-crop]').isVisible());
      assert.equal(await p.locator('.start-grid [data-tool=image-convert]').count(), 0);
      await p.click('.start-grid .choices-more');
      assert.ok(await p.locator('.start-grid [data-tool=workflow]').isVisible());
      await p.click('.start-grid .choices-more');
      if (lang === 'ko') {
        await p.click('.tool-link[href="#/image-compress"]');
      } else {
        await p.fill('.search-inp', 'compress');
        await p.click('.tool-link[href="#/image-compress"]');
      }
      await p.waitForSelector('.fileitem');
      assert.equal(await p.innerText('.fi-name'), 'photo.jpg');
      assert.equal(await p.locator('.related').isVisible(), true);
      await p.click('.work-side .btn-primary');
      await p.fill('.name-inp', 'out');
      assert.equal(await p.locator('.related').isVisible(), false);
      assert.equal(await p.locator('.next [data-tool]:visible').count(), 3);
      await p.click('#toggle-rail'); await p.click('#brand');
      await p.click('.resume-files');
      assert.deepEqual(await p.locator('.start-row span').allTextContents(), ['out.jpg']);
      await p.click('.start-compare');
      await p.locator('.vc-stage canvas').nth(1).waitFor();
      assert.match(await p.innerText('.vc-labels'), /photo.jpg[\s\S]*out.jpg/);
      await p.keyboard.press('Escape');
      await p.click('#work-files');
      const rows = p.locator('.tray-list li');
      assert.equal(await rows.count(), 4);
      await rows.first().locator('button').click();
      assert.ok(await p.locator('.tray-compare').isVisible());
      await rows.nth(1).locator('button').click();
      assert.equal(await p.locator('.tray-compare').count(), 0);
      await p.keyboard.press('Escape');
      assert.equal(await p.locator('.start-compare').count(), 0);
      for (const width of [320, 390, 768, 1200]) {
        await p.setViewportSize({ width, height: 780 });
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      }
      await p.setViewportSize({ width: 390, height: 780 });
      await p.click('.start-top button');
      await p.click('.tool-link[href="#/image-compress"]');
      await p.waitForSelector('.tool-body .dropzone');
      assert.equal(await p.locator('.fileitem').count(), 0);
    }
    assert.deepEqual(errors, []);
    console.log('Shared selection, home compare, rename, duplicate names, removal and more tools passed');
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
