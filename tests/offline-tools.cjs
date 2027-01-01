const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
(async () => {
  // Chrome disables installation in private contexts. Use a disposable profile.
  const browser = await chromium.launchPersistentContext('', { headless: true, channel: 'chrome' });
  try {
    const p = await browser.newPage();
    await p.goto(base + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    p.setDefaultTimeout(55000);
    p.on('pageerror', (e) => console.error(e.message));
    const cdp = await p.context().newCDPSession(p);
    await p.waitForSelector('#offline-state');
    await p.locator('#offline-state[data-ready="true"]').waitFor();
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
    const { manifest } = await cdp.send('Page.getAppManifest');
    const expected = new URL('./', base).href;
    assert.equal(manifest.startUrl, expected);
    assert.equal(manifest.scope, expected);
    assert.equal(manifest.id, expected, 'The installation belongs to this deployment path');
    console.log('Install checks:', manifest.id, installabilityErrors);
    await p.click('#offline-state');
    for (const id of ['pdf', 'word', 'raw']) {
      const btn = p.locator('[data-pack="' + id + '"]');
      await btn.click();
      await p.waitForFunction((id) => {
        const b = document.querySelector('[data-pack="' + id + '"]');
        return b.dataset.ready === 'true' || b.parentElement.innerText.includes('못했어요');
      }, id);
      assert.equal(await btn.getAttribute('data-ready'), 'true', id);
      assert.equal(await btn.innerText(), '설치됨');
    }
    const inventory = await p.evaluate(async () =>
      Promise.all(
        (await caches.keys())
          .filter((k) => k.startsWith('fileply-pack@'))
          .map(async (k) => [k, (await (await caches.open(k)).keys()).length]),
      ),
    );
    console.log(inventory);
    assert.ok(inventory.length === 3 && inventory.every((r) => r[1] > 5));
    await p.context().setOffline(true);
    await p.reload();
    await p.waitForFunction(() => window.PS);
    const results = await p.evaluate(async () => {
      const doc = await PS.sample.pdf(2);
      const merged = await PS.run('merge', [doc, doc]);
      const split = await PS.run('split', [doc], { mode: 'each' });
      const slide = await PS.run('pdf-to-pptx', [doc], { mode: 'editable' });
      const excel = await PS.run('pdf-to-xlsx', [doc]);
      const { HwpDocument } = await PS.lib.rhwp();
      const d = HwpDocument.createEmpty();
      d.createBlankDocument();
      d.insertText(0, 0, 0, '오프라인 문서');
      const input = new File([d.exportHwpx()], 'test.hwpx');
      d.free();
      const [word] = await PS.run('hwp-batch', [input], { format: 'docx', output: 'docx' });
      const [out] = await PS.run('word-batch', [new File([word.blob], 'test.docx')], { format: 'hwpx' });
      // The Word pack must also load the updated EPUB converter offline.
      const Zip = await PS.lib.jszip(), docx = await Zip.loadAsync(word.blob);
      const path = 'word/document.xml';
      const xml = await docx.file(path).async('string');
      const hidden = '<w:r><w:rPr><w:vanish/></w:rPr><w:t>SECRET</w:t></w:r>';
      docx.file(path, xml.replace('</w:p>', hidden + '</w:p>'));
      if (!(await docx.file(path).async('string')).includes('SECRET')) throw Error('Missing test run');
      const file = new File([await docx.generateAsync({ type: 'uint8array' })], 'test.docx');
      const [book] = await PS.run('ebook-create', [file]);
      const epub = await Zip.loadAsync(book.blob);
      const text = (await Promise.all(epub.file(/\.xhtml$/).map(entry => entry.async('string')))).join('');
      if (!text.includes('오프라인') || text.includes('SECRET')) throw Error('Unexpected EPUB text');
      // The page for opened documents needs both packs. Three picture formats also need a
      // download that no pack holds, and have to say so.
      const { convertAll, formatsFor } = await import('./js/core/desk-convert.js');
      for (const format of Object.values(formatsFor([input])).flat()) {
        const { failed } = await convertAll([input], format, { pages: '', dpi: 96, searchable: false }, {});
        const reason = failed[0]?.message;
        if (['tiff', 'bmp', 'avif'].includes(format) ? !reason?.includes('인터넷 연결') : reason) throw Error(format + ': ' + reason);
      }
      const { openHwp } = await import('./js/tools/hwp-to-pdf.js');
      const reopened = await openHwp(new File([out.blob], 'out.hwpx'));
      try {
        return [
          merged.length,
          split.length,
          slide[0].name,
          excel[0].name,
          reopened.doc.getPageText(0).includes('오프라인'),
        ];
      } finally {
        reopened.doc.free();
      }
    });
    console.log(results);
    assert.deepEqual(results, [1, 2, 'sample.pptx', 'sample.xlsx', true]);
    if (process.argv[3]) {
      await p.evaluate(() => PS.go('image-adjust'));
      await p.locator('.ix-tool input[type=file]').first().setInputFiles(process.argv[3]);
      await p.waitForSelector('.raw-tiff');
      await p.locator('.ix-side .btn-primary').click();
      await p.waitForSelector('.result-item');
      console.log('RAW offline OK');
    }
    await p.click('#offline-state');
    await p.locator('.offline-options section').last().getByText('삭제').click();
    assert.equal(await p.locator('[data-pack=raw][data-ready=false]').innerText(), '설치');
    assert.deepEqual(installabilityErrors, []);
    console.log('Offline removal OK');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
