const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage();
    await p.goto(base + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);

    const result = await p.evaluate(async () => {
      const { lib } = await import('./js/core/libs.js');
      const { streamZip } = await import('./js/core/disk-zip.js');
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle('out.zip', { create: true });
      let max = 0;
      const chunk = new Blob([new Uint8Array(1024 * 1024).fill(42)]);
      const body = new Blob(Array(100).fill(chunk));
      const blob = {
        size: body.size,
        slice(a, b) {
          max = Math.max(max, b - a);
          return body.slice(a, b);
        },
      };
      const rows = [
        { name: '한글.txt', blob: new Blob(['서울']) },
        { name: '한글.txt', blob: new Blob(['COPY']) },
        { name: 'large.bin', blob },
      ];
      let stopped = false;
      const abort = new AbortController();
      try {
        await streamZip(rows, handle, {
          signal: abort.signal,
          progress() {
            abort.abort();
          },
        });
      } catch (e) {
        stopped = e.name === 'AbortError';
      }
      const empty = (await handle.getFile()).size === 0;
      const size = await streamZip(rows, handle);
      let blocked = false;
      try {
        await streamZip(rows, handle);
      } catch {
        blocked = true;
      }
      const file = await handle.getFile();
      const z = await (await lib.jszip()).loadAsync(file, { checkCRC32: true });
      const names = Object.keys(z.files);
      const first = await z.file(names[0]).async('string');
      const copy = await z.file(names[1]).async('string');
      await root.removeEntry('out.zip');
      const compressed = await root.getFileHandle('deflate.zip', { create: true });
      const compressRows = [
        ...rows.slice(0, 2),
        { name: 'repeated', blob: body.slice(0, 4 * 1024 * 1024) },
        { name: 'empty', blob: new Blob([]) },
      ];
      const packed = await streamZip(compressRows, compressed, { compress: true });
      const z2 = await (await lib.jszip()).loadAsync(await compressed.getFile(), { checkCRC32: true });
      const decoded = await z2.file('repeated').async('uint8array');
      if (
        packed > 12000 ||
        decoded.length !== 4 * 1024 * 1024 ||
        !decoded.every((v) => v === 42) ||
        (await z2.file('empty').async('string')) !== ''
      )
        throw Error('DEFLATE round trip failed');
      await root.removeEntry('deflate.zip');
      return [
        stopped,
        empty,
        max <= 1048576,
        blocked,
        size === file.size,
        size > 100 * 1024 ** 2,
        first,
        copy,
        names.length,
      ];
    });
    console.log(result);
    assert.deepEqual(result, [true, true, true, true, true, true, '서울', 'COPY', 3]);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
