const { chromium } = require('playwright-core'),
  assert = require('node:assert/strict');
(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await b.newPage({ viewport: { width: 390, height: 844 } });
    p.setDefaultTimeout(12000);
    p.on('pageerror', (e) => console.log('error', e.message));
    await p.goto((process.argv[2] || 'http://127.0.0.1:4173/') + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    await p.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      window.showSaveFilePicker = () => root.getFileHandle('disk.zip', { create: true });
      window.showDirectoryPicker = (opts) => root.getDirectoryHandle(opts.mode, { create: true });
      const src = await root.getDirectoryHandle('read', { create: true });
      const f = await PS.sample.image(150, 90, { name: 'a.jpg' });
      const h = await src.getFileHandle(f.name, { create: true });
      const w = await h.createWritable();
      await w.write(f);
      await w.close();
      PS.go('batch-convert', [f]);
    });
    await p.click('.folder-run summary');
    await p.getByText('입력 폴더', { exact: true }).click();
    await p.getByText('저장 폴더', { exact: true }).click();
    await p.getByText('현재 설정으로 폴더 변환', { exact: true }).click();
    await p.waitForFunction(() =>
      document.querySelector('.folder-run [role=status]')?.innerText.includes('저장 1개'),
    );
    console.log((await p.locator('.folder-run [role=status]').innerText()).slice(0, 28));
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.evaluate(async () => PS.go('archive-create', [await PS.sample.pdf(2)]));
    await p.getByText('대용량 ZIP', { exact: true }).click();
    await p.locator('.work-side .btn-primary').last().click();
    await p.waitForFunction(async () => {
      try {
        const root = await navigator.storage.getDirectory();
        return (await (await root.getFileHandle('disk.zip')).getFile()).size > 100;
      } catch {
        return false;
      }
    });
    console.log('ZIP direct UI OK');
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
