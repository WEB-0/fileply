const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage();
    await p.goto(base + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    const results = await p.evaluate(async () => {
      const { default: tool, readPhotoInfo } = await import('./js/tools/image-exif.js');
      const c = document.createElement('canvas');
      const photo = new File([await new Promise((r) => c.toBlob(r, 'image/jpeg'))], 'real.jpg', {
        type: 'image/jpeg',
      });
      const run = (files, opts) => tool.run({ files, opts, progress() {} });
      const initial = await run([photo, photo], { operation: 'set', date: '2024-02-29 23:45:00' });
      const files = initial.map((r) => new File([r.blob], r.name));
      const data = new Uint8Array(await files[1].arrayBuffer());
      const start =
        data.findIndex(
          (n, i) => n === 69 && data[i + 1] === 120 && data[i + 2] === 105 && data[i + 3] === 102,
        ) + 6;
      function reverse(offset, n) {
        data.subarray(start + offset, start + offset + n).reverse();
      }
      data[start] = data[start + 1] = 73;
      for (const p of [2, 8, 38]) reverse(p, 2);
      reverse(4, 4);
      for (const p of [10, 22, 40, 52]) {
        reverse(p, 2);
        reverse(p + 2, 2);
        reverse(p + 4, 4);
        reverse(p + 8, 4);
      }
      files[1] = new File([data], 'little-endian.jpg');
      const moved = await run(files, { operation: 'shift', minutes: 30 });
      const check = async (o) => (await readPhotoInfo(o.blob)).date;
      const after = new Uint8Array(await moved[1].blob.arrayBuffer());
      const same = data.every((v, i) => v === after[i] || (i >= start + 68 && i < start + 128));
      const img = await createImageBitmap(moved[0].blob);
      let errors = 0;
      for (const opts of [
        { operation: 'set', date: '2023-02-29 10:00' },
        { operation: 'shift', minutes: -5 },
      ]) {
        try {
          await run([photo], opts);
        } catch {
          errors++;
        }
      }
      const partial = data.slice();
      // Simulate a little-endian EXIF block with no DateTimeOriginal.
      partial[start + 40] = 0x10;
      const [added] = await run([new File([partial], 'partial.jpg')], {
        operation: 'set',
        date: '2026-04-12 08:15',
      });
      if ((await check(added)) !== '2026:04:12 08:15:00') throw Error('missing timestamp was not added');
      const stripped = await run([files[0]], { operation: 'strip' });
      return [
        await check(initial[0]),
        await Promise.all(moved.map(check)),
        img.width,
        same,
        errors,
        !!(await check(stripped[0])),
      ];
    });
    assert.deepEqual(results, [
      '2024:02:29 23:45:00',
      Array(2).fill('2024:03:01 00:15:00'),
      300,
      true,
      2,
      false,
    ]);
    console.log(
      'JPEG timestamp insert, both byte orders, leap-day rollover, unchanged image data, errors and stripping passed.',
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
