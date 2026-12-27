const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage();
    await p.goto(base + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    p.setDefaultTimeout(90000);
    p.on('pageerror', (e) => console.error(e));
    p.on('requestfailed', (r) => console.log('failed', r.url()));
    const valid = await p.evaluate(async () => {
      const { fileToCanvas } = await import('./js/core/image.js');
      const { actionsFor } = await import('./js/core/file-actions.js');
      if (!actionsFor([{ name: 'a.nef' }]).includes('image-adjust')) return false;
      try {
        await fileToCanvas(new File(['bad'], 'invalid.dng'));
        return false;
      } catch (e) {
        return e.name === 'UserError';
      }
    });
    assert.ok(valid);
    const fixture = process.argv[3];
    if (!fixture)
      return console.log(
        'RAW eligibility and invalid file handling passed. Supply an optional camera original to test development.',
      );
    await p.evaluate(() => PS.go('image-adjust'));
    await p.locator('.ix-tool input[type=file]').first().setInputFiles(fixture);
    const preview = p.locator('.ix-wrap canvas');
    const average = () =>
      preview.evaluate((c) => {
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let sum = 0;
        for (let i = 0; i < d.length; i += 4) sum += d[i];
        return sum / (d.length / 4);
      });
    const before = await average();
    const ev = p.locator('.ix-side input[type=range]').first();
    await ev.fill('-1');
    const apply = p.getByRole('button', { name: '현상 설정 적용' });
    await apply.click();
    await p.waitForFunction(() =>
      [...document.querySelectorAll('button')].some((b) => b.textContent === '현상 설정 적용' && b.disabled),
    );
    const after = await average();
    assert.ok(after > 0 && after < before);
    await p.locator('.ix-side .btn-primary').click();
    await p.locator('.result-item').first().waitFor();
    const info = await p.evaluate(async () => {
      const { shelf } = await import('./js/core/shelf.js');
      const f = shelf.selection[0];
      const b = await createImageBitmap(f);
      return [f.name, f.size, b.width, b.height];
    });
    console.log({ before, after, info });
    assert.match(info[0], /\.jpg$/i);
    assert.ok(info[1] && info[2] > 0 && info[3] > 0);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
