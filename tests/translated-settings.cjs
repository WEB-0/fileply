const { chromium } = require('playwright-core'),
  assert = require('node:assert/strict');
(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  try {
    const expected = {
      ja: [
        '結合する',
        'ダウンロードの準備ができました',
        '認識解像度',
        'セルの罫線',
        'スライドの内容',
        '保存しながら圧縮',
      ],
      'zh-CN': ['合并文件', '可以下载了', '识别分辨率', '单元格边框', '幻灯片内容', '边写入边压缩'],
      'zh-TW': ['合併檔案', '可以下載了', '辨識解析度', '儲存格邊框', '投影片內容', '邊寫入邊壓縮'],
    };
    for (const [lang, labels] of Object.entries(expected)) {
      const p = await b.newPage({ viewport: { width: 390, height: 844 } });
      p.setDefaultTimeout(12000);
      const errors = [];
      p.on('pageerror', (e) => errors.push(e.message));
      await p.goto((process.argv[2] || 'http://127.0.0.1:4173/') + '?dev&lang=' + lang);
      await p.waitForFunction(() => window.PS);
      await p.evaluate(async () => PS.go('merge', [await PS.sample.pdf(2), await PS.sample.pdf(1)]));
      await p.locator('.work-run .btn-primary').filter({ hasText: labels[0] }).click();
      await p.getByText(labels[1]).waitFor();
      for (const [i, tool] of ['ocr', 'pdf-to-xlsx', 'pdf-to-pptx', 'archive-create'].entries()) {
        await p.evaluate(async (id) => PS.go(id, [await PS.sample.pdf(1)]), tool);
        if (tool === 'archive-create')
          await p
            .getByText(
              lang === 'ja' ? 'ディスクにZIP保存' : lang === 'zh-TW' ? '直接儲存 ZIP' : '直接保存 ZIP',
              { exact: true },
            )
            .click();
        await p
          .getByText(labels[i + 2])
          .first()
          .waitFor();
        assert.ok(
          await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
          lang + ' ' + tool,
        );
      }
      assert.deepEqual(errors, []);
      console.log(lang, 'merge, download, OCR, Excel, PowerPoint and ZIP');
      await p.close();
    }
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
