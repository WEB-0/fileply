const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage();
    await p.goto(base + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    await p.getByText('오프라인 준비됨', { exact: true }).waitFor();
    const keys = await p.evaluate(async () =>
      (
        await Promise.all(
          (await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)),
        )
      ).flat(),
    );
    assert.ok(keys.length > 30 && keys.every((u) => u.startsWith(new URL(base).href) && !u.includes('?dev')));
    const manifest = await p.evaluate(
      async () => await (await fetch(document.querySelector('[rel=manifest]').href)).json(),
    );
    assert.equal(manifest.display, 'standalone');
    await p.context().setOffline(true);
    await p.goto(base + '?dev&lang=en#/image-convert');
    await p.waitForFunction(() => window.PS);
    await p.getByText('Offline · basic photo tools', { exact: true }).waitFor();
    const data = await p.evaluate(async () => {
      const { default: convert } = await import('./js/tools/image-convert.js');
      const canvas = document.createElement('canvas');
      const file = new File([await new Promise((r) => canvas.toBlob(r))], 'sample.png', {
        type: 'image/png',
      });
      const [result] = await convert.run({
        files: [file],
        opts: { format: 'jpg', bg: '#fff', quality: 90 },
        progress() {},
      });
      const img = await createImageBitmap(result.blob);
      return [result.blob.type, img.width, img.height];
    });
    assert.deepEqual(data, ['image/jpeg', 300, 150]);
    console.log('Offline reload, language switch and PNG → JPG passed.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
