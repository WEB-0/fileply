// Usage: node tests/presets.cjs http://localhost:4173/
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage({ viewport: { width: 320, height: 800 } });
    p.setDefaultTimeout(10000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    const url = process.argv[2] || 'http://localhost:4173/';
    async function open(id, batch = false, lang = 'ko') {
      await p.goto(url + '?dev&lang=' + lang + '#/' + id);
      await p.waitForFunction(() => window.PS?.sample);
      await p.waitForSelector('.dropzone');
      await p.evaluate(
        async ({ id, batch }) => {
          const image = await PS.sample.image(2000, 700, { name: 'private-photo.jpg' });
          PS.go(id, batch ? [await PS.sample.pdf(3), image] : [image]);
        },
        { id, batch },
      );
      await p.waitForSelector('.preset-save');
    }
    async function save(name) {
      await p.click('.preset-save');
      await p.fill('.modal-box input', name);
      await p.click('.modal-box .btn-primary');
      await p.waitForSelector('.preset-list');
    }
    const fit = async () => {
      await p.evaluate(() => document.fonts.ready);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    };
    await open('image-compress');
    await p.locator('.seg-b').nth(1).click();
    await p.locator('.form select').last().selectOption('1280');
    const name = '학교 홈페이지 500KB 이하';
    await save(name);
    await fit();
    await p.reload();
    await open('image-compress', false, 'en');
    await p.selectOption('.preset-list', name);
    assert.equal(await p.locator('.form select').last().inputValue(), '1280');
    assert.ok(await p.locator('input[type=number]').isVisible());
    await fit();
    await p.click('.preset-delete');
    await p.click('.modal-foot .btn-danger');
    assert.ok(await p.locator('.preset-list').isHidden());
    await open('batch-convert', true);
    await p.locator('.bc-format').first().selectOption('png');
    await p.locator('.bc-format').last().selectOption('webp');
    await p.fill('.bc-range:not([hidden])', '1-2');
    await p.selectOption('.bc-dpi', '200');
    await save('인쇄');
    await p.reload();
    await open('batch-convert', true);
    await p.selectOption('.preset-list', '인쇄');
    assert.deepEqual(await p.locator('.bc-format').evaluateAll((els) => els.map((el) => el.value)), [
      'png',
      'webp',
    ]);
    assert.equal(await p.locator('.bc-dpi').inputValue(), '200');
    assert.equal(await p.locator('.bc-range').first().inputValue(), '');
    const settings = await p.evaluate(() => localStorage.getItem('ps:presets:1:batch-convert'));
    assert.ok(!/private-photo|sample.pdf|1-2/.test(settings));
    await fit();
    await p.click('.bc-run');
    await p.locator('.result-item').nth(3).waitFor();
    assert.deepEqual(errors, []);
    console.log('Preset save, load, delete, conversion and mobile layout passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
