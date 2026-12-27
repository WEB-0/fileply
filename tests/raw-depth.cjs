const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage();
    await p.goto(base + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    const preview = await p.evaluate(async () => {
      const { embeddedPreview } = await import('./js/tools/_camera-preview.js');
      const c = document.createElement('canvas');
      c.width = 440;
      c.height = 290;
      const jpeg = await new Promise((r) => c.toBlob(r, 'image/jpeg'));
      const raw = new File([new Uint8Array(32), jpeg, 'RAW data'], 'photo.dng');
      const result = await embeddedPreview(raw);
      const b = await createImageBitmap(result);
      return [result.name, b.width, b.height, await embeddedPreview(new File(['no picture'], 'x.dng'))];
    });
    assert.deepEqual(preview, ['photo-preview.jpg', 440, 290, null]);
    if (!process.argv[3]) return console.log('Embedded preview and missing preview passed.');
    p.setDefaultTimeout(80000);
    await p.evaluate(() => PS.go('image-adjust'));
    await p.locator('.ix-tool input[type=file]').first().setInputFiles(process.argv[3]);
    await p.waitForSelector('.raw-tiff');
    await p.getByText('가로·세로 절반 크기', { exact: false }).first().click();
    await p.getByRole('button', { name: '현상 설정 적용' }).click();
    await p.click('.raw-tiff');
    await p.click('.modal-box .btn-primary');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.result-item .btn-primary')]);
    if (process.argv[4]) await dl.saveAs(process.argv[4]);
    const b = await require('node:fs/promises').readFile(await dl.path());
    const tags = {};
    for (let i = 0; i < b.readUInt16LE(8); i++)
      tags[b.readUInt16LE(10 + i * 12)] = b.readUInt32LE(18 + i * 12);
    const samples = new Uint16Array(b.buffer, b.byteOffset + tags[273], tags[279] / 2);
    const unique = new Set();
    for (let i = 0; i < samples.length; i += 73) unique.add(samples[i]);
    assert.ok(unique.size > 256);
    assert.equal(tags[279], tags[256] * tags[257] * 6);
    assert.equal(b.readUInt16LE(tags[258]), 16);
    assert.equal(b.length, tags[279] + tags[273]);
    console.log(tags[256], tags[257], unique.size, 'distinct sample values', b.length);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
