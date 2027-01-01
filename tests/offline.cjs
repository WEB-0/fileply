const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage();
    await p.goto(base + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    await p.locator('#offline-state[data-ready="true"]').waitFor();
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
    // An explicit manifest ID resolves against the origin, unlike start_url.
    // Simulate Pages hosting even when this test runs at localhost's root.
    const path = new URL('/fileply/', base);
    const start = new URL(manifest.start_url, path);
    const id = manifest.id ? new URL(manifest.id, start.origin) : start;
    assert.equal(id.href, path.href);
    await p.context().setOffline(true);
    await p.goto(base + '?dev&lang=en#/image-convert');
    await p.waitForFunction(() => window.PS);
    await p.getByText('Offline tools', { exact: true }).waitFor();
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
    for (const tool of ['official-rename', 'batch-rename']) {
      await p.goto(base + '?lang=ko#/' + tool);
      const input = p.locator('.rn input[type=file]');
      await input.setInputFiles({
        name: '교육지원청_동아리 운영 계획(수정안) (여의도중-124 (본문)).hwp',
        mimeType: 'application/octet-stream', buffer: Buffer.from('offline copy'),
      });
      if (tool === 'batch-rename') {
        await p.getByRole('button', { name: '직접 설정', exact: true }).click();
        await p.getByLabel('앞부분 기준값').fill('_');
        await p.getByLabel('뒷부분 기준값').fill('(');
      }
      assert.deepEqual(await p.locator('.rn-entry bdi').allTextContents(), ['동아리 운영 계획(수정안).hwp']);
      const [download] = await Promise.all([p.waitForEvent('download'), p.locator('.rn-save').click()]);
      assert.equal(await download.failure(), null);
    }
    // The home page shows a photo and saves it in another format, too.
    await p.goto(base + '?lang=ko');
    await p.locator('#home-files').setInputFiles({ name: '바다.png', mimeType: 'image/png', buffer: Buffer.from(await p.evaluate(async () => {
      const canvas = document.createElement('canvas');
      return [...new Uint8Array(await (await new Promise((r) => canvas.toBlob(r))).arrayBuffer())];
    })) });
    await p.locator('.desk-page canvas').waitFor();
    const [photo] = await Promise.all([p.waitForEvent('download'), p.locator('[data-format=jpg]').click()]);
    assert.equal(await photo.failure(), null);
    await p.locator('[data-format=jpg].done').waitFor();
    console.log('Offline reload, language switch, PNG → JPG, the home page and both rename tools passed.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
