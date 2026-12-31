const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const url = process.argv[2] || 'http://127.0.0.1:19743/';
(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await b.newPage();
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    p.setDefaultTimeout(12000);
    await p.goto(url + '?lang=ko&dev');
    await p.waitForFunction(() => window.PS);
    await p.evaluate(async () => {
      const dt = new DataTransfer();
      for (const size of [120, 240]) dt.items.add(await PS.sample.image(size, 120, { name: 'same.jpg' }));
      document.querySelector('.studio-hero').dispatchEvent(new DragEvent('drop', {dataTransfer: dt}));
    });
    await p.click('.start-grid .choices-more');
    await p.click('.start-grid [data-tool=image-compress]');
    await p.waitForSelector('.fileitem');
    await p.click('.work-side .btn-primary');
    await p.locator('.result-item').nth(1).waitFor();
    await p.locator('.result-item input').first().fill('edited');
    await p.click('#brand');
    await p.click('#work-files');
    const rows = p.locator('.tray-list li');
    assert.equal(await rows.count(), 4);
    assert.equal(await p.locator('.tray-list input:checked').count(), 2);
    assert.ok((await rows.allTextContents()).some(t => t.includes('edited.jpg')));
    const zip = p.waitForEvent('download');
    await p.click('.file-tray .btn-primary');
    assert.equal((await zip).suggestedFilename(), 'Fileply.zip');
    assert.equal(await p.locator('.tray-tools [data-tool=image-resize]').count(), 0);
    await p.click('.tray-tools [data-tool=image-compress]');
    await p.locator('.fileitem').nth(1).waitFor();
    await p.click('.tool-modes a[href="#/image-resize"]');
    await p.waitForSelector('.simple[data-tool=image-resize]');
    await p.locator('.fileitem').nth(1).waitFor();
    assert.equal((await p.locator('.fi-name').allTextContents())[0], 'edited.jpg');
    await p.goto(url + '?lang=ko&dev#/photo-form');
    await p.waitForSelector('.tool-body .dropzone');
    await p.click('#work-files');
    assert.equal(await p.locator('.tray-import').count(), 0);
    await p.keyboard.press('Escape');
    await p.goto(url + '?lang=ko&dev#/image-exif');
    await p.waitForSelector('.tool-body .dropzone');
    await p.click('#work-files');
    await p.click('.tray-import');
    await p.locator('.fileitem').nth(1).waitFor();
    assert.equal((await p.locator('.fi-name').allTextContents())[0], 'edited.jpg');
    await p.click('#work-files');
    assert.equal(await rows.count(), 4);
    await rows.first().locator('button').click();
    assert.equal(await rows.count(), 3);
    for (const width of [320,390,800,1280]) {
      await p.setViewportSize({ width, height: 720 });
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
        document.querySelector('.file-tray').scrollWidth <= document.querySelector('.file-tray').clientWidth));
    }
    await p.keyboard.press('Escape');
    await p.reload();
    await p.waitForSelector('#work-files');
    assert.equal(await p.innerText('.tray-count'), '0');
    assert.deepEqual(errors, []);
    console.log('Tray, batch handoff, names, ZIP and tab lifetime passed');
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exitCode=1; });
