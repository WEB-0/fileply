const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage();
    await p.goto(base + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    await p.setViewportSize({ width: 340, height: 800 });
    for (const id of ['image-resize', 'batch-convert']) {
      await p.goto(base + '?dev&lang=ko');
      await p.waitForFunction(() => window.PS);
      await p.evaluate(async (id) => {
        localStorage.removeItem('ps:presets:1:' + id);
        const f = await PS.sample.image(120, 100, { name: 'private.jpg' });
        PS.go(id, [f]);
      }, id);
      await p.click('.preset-save');
      await p.fill('.modal-box input', 'Print 01');
      await p.click('.modal-box .btn-primary');
      const [d] = await Promise.all([p.waitForEvent('download'), p.click('.preset-export')]);
      const raw = require('node:fs').readFileSync(await d.path(), 'utf8');
      assert.ok(!raw.includes('private.jpg'));
      const data = JSON.parse(raw);
      assert.equal(data.tool, id);
      assert.ok(Object.keys(data.settings).length);
      data.name = 'Imported';
      data.settings.password = 'secret';
      data.settings.pages = '1-2';
      const input = p.locator('.preset-file');
      const load = (tool) =>
        input.setInputFiles({
          name: 'import.json',
          mimeType: 'application/json',
          buffer: Buffer.from(JSON.stringify({ ...data, tool })),
        });
      await load('unknown');
      await load(id);
      await p.click('.modal-box .btn-primary');
      await p.waitForFunction(() => document.querySelector('.preset-list').value === 'Imported');
      const rows = await p.evaluate((id) => JSON.parse(localStorage.getItem('ps:presets:1:' + id)), id);
      assert.equal(rows.length, 2);
      assert.deepEqual(rows[0].settings, rows[1].settings);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    console.log('Export/import, tool checks, field allowlist and narrow layout passed.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
