const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const url = process.argv[2] || 'http://127.0.0.1:19743/';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage({ viewport: { width: 375, height: 812 } });
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    p.setDefaultTimeout(14000);
    await p.goto(url + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    for (const [id, size] of Object.entries({ passport: '3.5x4.5', license: '3.5x4.5',
      qnet: '3x4', kuksiwon: '3.5x4.5', history: '3x4', korcham: '4x5' })) {
      await p.evaluate(async () => PS.go('photo-form', [await PS.sample.image(1024, 1024)]));
      await p.locator('.simple .work-side select').first().selectOption(id);
      const sliders = p.locator('.work-side input[type=range]:visible');
      await sliders.first().fill('120');
      await sliders.nth(1).fill('30');
      await p.locator('.preview-stage canvas').waitFor();
      await p.locator('.work-side .btn-primary').evaluate(el => el.scrollIntoView({ block: 'end' }));
      if (id === 'passport' && process.env.SHEET_SHOT) await p.screenshot({ path: process.env.SHEET_SHOT });
      assert.ok(await p.evaluate(() => {
        const preview = document.querySelector('.preview-stage canvas').getBoundingClientRect();
        const slider = document.querySelector('.work-side input[type=range]').getBoundingClientRect();
        return preview.top >= 0 && preview.bottom <= slider.top && slider.bottom <= innerHeight;
      }), id + ' preview while adjusting the crop');
      await p.click('.work-side .btn-primary');
      await p.fill('.name-inp', 'renamed-' + id);
      assert.equal(await p.locator('.next-buttons button').first().getAttribute('data-tool'), 'id-photo');
      await p.click('.next [data-tool=id-photo]');
      await p.waitForSelector('.im-id-head');
      const sizeInput = p.locator('.im-id .work-side select').first();
      assert.equal(await sizeInput.inputValue(), size);
      const crop = p.locator('.box-layer .box');
      assert.equal(await crop.evaluate(el => el.style.width), '100%');
      assert.equal(await crop.evaluate(el => el.style.height), '100%');
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), id + ' overflow');
      if (id === 'license') {
        await sizeInput.selectOption('3x4');
        await p.click('.im-id-head button');
        assert.notEqual(await crop.evaluate(el => el.style.width), '100%');
        await sizeInput.selectOption(size);
        await p.click('.im-id-head button');
      }
      await p.click('.im-id .btn-primary');
      await p.locator('.result-item').nth(2).waitFor();
      const verified = await p.evaluate(async name => {
        const { shelf } = await import('./js/core/shelf.js');
        const { loadPdf } = await import('./js/core/pdf.js');
        const original = shelf.rows.find(row => row.file.name === name).file;
        const input = new Uint8Array(await original.arrayBuffer());
        const [output, , single] = shelf.selection;
        const same = bytes => input.length === bytes.length && input.every((byte, i) => byte === bytes[i]);
        const pdf = await loadPdf(output);
        return pdf.getPageCount() === 1 && same(new Uint8Array(await single.arrayBuffer())) &&
          pdf.context.enumerateIndirectObjects().some(([, obj]) => obj.contents && same(obj.contents));
      }, 'renamed-' + id + '.jpg');
      assert.ok(verified, id + ' original JPEG in print-ready PDF');
    }
    await p.evaluate(async () => PS.go('id-photo', [await PS.sample.image(413, 531)]));
    await p.waitForSelector('.im-id .box-layer .box');
    assert.notEqual(await p.locator('.box-layer .box').evaluate(el => el.style.width), '100%');
    assert.deepEqual(errors, []);
    console.log('All six crops, renamed images, exact embedded JPEGs, manual changes and standalone print layout passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
