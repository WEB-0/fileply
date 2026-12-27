const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage();
    await p.goto(base + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    await p.setViewportSize({ width: 320, height: 800 });
    await p.evaluate(async () => {
      const files = await Promise.all(
        ['IMG_A.jpg', 'IMG_B.jpg'].map((name) => PS.sample.image(64, 64, { name })),
      );
      PS.go('image-convert', files);
    });
    await p.locator('.work-options .form select').first().selectOption('png');
    await p.click('.work-run .btn-primary');
    await p.click('.result .rename-rules summary');
    await p.fill('.result .rule-find', 'IMG_');
    await p.fill('.result .rule-replace', '여행_');
    await p.selectOption('.result .rule-position', 'first');
    await p.fill('.result .rule-start', '9');
    await p.click('.result .rule-apply');
    const current = () =>
      p.evaluate(async () => (await import('./js/core/shelf.js')).shelf.selection.map((f) => f.name));
    assert.deepEqual(await current(), ['09-여행_A.png', '10-여행_B.png']);
    await p.click('.undo-names');
    assert.deepEqual(await current(), ['IMG_A.png', 'IMG_B.png']);
    await p.click('#work-files');
    await p.click('.file-tray .rename-rules summary');
    await p.fill('.file-tray .rule-prefix', 'X_');
    await p.selectOption('.file-tray .rule-letter', 'lower');
    const [d] = await Promise.all([p.waitForEvent('download'), p.click('.file-tray .rule-apply')]);
    const bytes = await require('node:fs/promises').readFile(await d.path());
    const names = await p.evaluate(
      async (data) => Object.keys((await (await PS.lib.jszip()).loadAsync(new Uint8Array(data))).files),
      [...bytes],
    );
    assert.deepEqual(names, ['X_img_a.png', 'X_img_b.png']);
    assert.deepEqual(await current(), ['IMG_A.png', 'IMG_B.png']);
    assert.ok(await p.evaluate(() => document.querySelector('.file-tray').scrollWidth <= innerWidth));
    console.log('Rule preview, renaming, undo and renamed ZIP copies passed.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
