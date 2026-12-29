// Use a fixed-size blank stage to check PDF points independently of PDF rendering.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage({ viewport: { width: 900, height: 740 }, hasTouch: true });
    p.setDefaultTimeout(4000);
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.route('**/measure-test*', route => route.fulfill({
      contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><div id="page"></div><aside></aside>',
    }));
    await p.goto(base + 'measure-test?lang=ko');
    await p.addStyleTag({ url: new URL('css/t-editor-measure.css', base).href });
    await p.addStyleTag({ content: '*{box-sizing:border-box}body{margin:0}#page{position:relative}aside{position:absolute;top:10px;right:10px;width:208px}' });
    await p.evaluate(async () => {
      const { measureTool } = await import('./js/tools/_ed-measure.js');
      const stage = document.getElementById('page');
      window.hits = 0;
      for (const event of ['pointerdown', 'pointerup', 'dblclick']) stage.addEventListener(event, () => hits++);
      window.tool = measureTool();
      document.querySelector('aside').append(tool.panel);
      window.show = (page, scale = 1) => {
        stage.style.width = stage.style.height = 300 * scale + 'px';
        tool.show({ stage, scale, page, size: { W: 300, H: 300 } });
      };
      show(1);
    });
    const drag = async (x, y, endX, endY) => {
      await p.mouse.move(x, y);
      await p.mouse.down();
      await p.mouse.move(endX, endY, { steps: 5 });
      await p.mouse.up();
    };
    const values = () => p.locator('.ed-ms-items b').allTextContents();
    await drag(10, 10, 82, 10);
    assert.deepEqual(await values(), ['25.4 mm']);
    await p.click('[data-mode="area"]');
    await drag(100, 100, 172, 172);
    assert.deepEqual(await values(), ['25.4 mm', '645.16 mm²']);
    await p.click('[data-mode="scale"]');
    await p.touchscreen.tap(20, 20);
    await p.touchscreen.tap(92, 20);
    await p.fill('.ed-ms-known', '0');
    await p.press('.ed-ms-known', 'Enter');
    assert.deepEqual(await values(), ['25.4 mm', '645.16 mm²']);
    await p.fill('.ed-ms-known', '10');
    await p.evaluate(() => show(1, 2));
    assert.equal(await p.inputValue('.ed-ms-known'), '10');
    await p.press('.ed-ms-known', 'Enter');
    assert.deepEqual(await values(), ['10 mm', '100 mm²']);
    await p.click('[data-mode="area"]');
    await p.mouse.click(100, 100);
    await p.mouse.click(244, 100);
    await p.mouse.dblclick(244, 244);
    assert.deepEqual(await values(), ['10 mm', '100 mm²', '50 mm²']);
    await p.mouse.click(100, 100);
    await p.mouse.click(200, 200);
    await p.mouse.click(200, 100);
    await p.mouse.click(100, 200);
    assert.match(await p.locator('.ed-ms-hint').textContent(), /교차/);
    assert.equal(await p.locator('.ed-ms-draft circle').count(), 3);
    await p.keyboard.press('Backspace');
    assert.equal(await p.locator('.ed-ms-draft circle').count(), 2);
    await p.keyboard.press('Escape');
    assert.equal(await p.locator('.ed-ms-draft circle').count(), 0);
    const csv = p.waitForEvent('download');
    await p.getByText('CSV 저장').click();
    const download = await csv;
    assert.equal(download.suggestedFilename(), 'measurements-p1.csv');
    const content = (await require('node:fs/promises').readFile(await download.path(), 'utf8')).trim();
    assert.match(content, /1,3,면적,50,mm²,/);
    await p.evaluate(() => { tool.hide(); show(2); });
    assert.deepEqual(await values(), []);
    await p.click('[data-mode="distance"]');
    await drag(10, 10, 82, 10);
    assert.deepEqual(await values(), ['25.4 mm']);
    await p.getByText('모두 삭제').click();
    assert.equal(await p.evaluate(() => tool.count(2)), 0);
    await p.evaluate(() => show(1));
    await p.locator('.ed-ms-items .ed-ms-icon').last().click();
    assert.deepEqual(await values(), ['10 mm', '100 mm²']);
    await p.locator('.ed-ms-scale .ed-ms-icon').click();
    assert.deepEqual(await values(), ['25.4 mm', '645.16 mm²']);
    assert.equal(await p.evaluate(() => hits), 0);
    assert.equal(await p.evaluate(() => tool.panel.scrollWidth <= tool.panel.clientWidth), true);
    await p.evaluate(() => tool.destroy());
    assert.equal(await p.locator('.ed-measure-layer, .ed-measure-panel').count(), 0);
    assert.deepEqual(errors, []);
    console.log('PDF measurement checks passed');
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
