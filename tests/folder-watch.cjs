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
    await p.check('.folder-run input[type=checkbox]');
    await p.getByText('현재 설정으로 폴더 변환', { exact: true }).click();
    const saved = (n) =>
      p.waitForFunction(
        (n) => document.querySelector('.watch-status [role=status]')?.innerText.includes('저장 ' + n + '개'),
        n,
      );
    await saved(1);
    await p.evaluate(() => (location.hash = '#/tools'));
    await p.waitForSelector('.folder-run', { state: 'detached' });
    await p.evaluate(async () => {
      const input = await (await navigator.storage.getDirectory()).getDirectoryHandle('read');
      const f = await PS.sample.image(80, 60, { name: 'b.jpg' });
      const w = await (await input.getFileHandle(f.name, { create: true })).createWritable();
      await w.write(f);
      await w.close();
    });
    await p.getByText('지금 확인', { exact: true }).click();
    await saved(2);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.evaluate(async () => PS.go('batch-convert', [await PS.sample.image(100, 90)]));
    await p.click('.folder-run summary');
    assert.ok(await p.locator('.folder-run input[type=checkbox]').isDisabled());
    await p.locator('.watch-status button').last().click();
    await p.waitForSelector('.watch-status', { state: 'detached' });
    assert.ok(await p.locator('.folder-run input[type=checkbox]').isEnabled());
    console.log('Watched across tools, handled only the new file, stopped and released controls');
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
