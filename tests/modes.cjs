const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const url = process.argv[2] || 'http://127.0.0.1:19743/';
(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const p = await browser.newPage({viewport:{width:390,height:820}});
    p.setDefaultTimeout(18000);
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(url + '?lang=ko&dev');
    await p.waitForFunction(() => window.PS);
    const change = async id => {
      await p.click('.tool-modes a[href="#/' + id + '"]');
      await p.waitForSelector('.tool-modes a[aria-current][href="#/' + id + '"]');
      await p.waitForSelector('.tool-body > :not(.tool-loading)');
    };
    await p.evaluate(async () => PS.go('pdf-to-image',[await PS.sample.pdf(3)]));
    const range = p.locator('.work-side input[type=text]').first();
    await range.fill('2');
    await p.locator('.work-side select:not(.preset-list)').first().selectOption('72');
    await p.getByRole('button',{name:'PNG',exact:true}).click();
    for (const id of ['pdf-to-docx','pdf-to-hwpx','pdf-to-xlsx','pdf-to-pptx','extract-images','pdf-to-image']) {
      await change(id);
      assert.equal(await range.inputValue(), '2');
      assert.equal(await p.innerText('.fi-name'), 'sample.pdf');
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    assert.equal(await p.locator('.work-side select:not(.preset-list)').first().inputValue(),'72');
    assert.equal(await p.locator('.seg-b.on').first().innerText(),'PNG');
    await change('pdf-to-text');
    await p.click('.work-side .btn-primary');
    const text = await p.inputValue('.text-preview');
    assert.match(text,/Page 2/);
    assert.doesNotMatch(text,/Page [13]/);
    await p.evaluate(async () => PS.go('pdf-to-docx', [await PS.sample.pdf(1),await PS.sample.pdf(2)]));
    await p.locator('.fileitem').nth(1).waitFor();
    await p.click('.tool-modes a[href="#/pdf-to-image"]');
    await p.waitForSelector('.toast.warn');
    assert.equal(new URL(p.url()).hash, '#/pdf-to-docx');
    assert.equal(await p.locator('.fileitem').count(),2);
    await p.evaluate(async () => PS.go('image-compress',[await PS.sample.image(300,200),await PS.sample.image(600,400)]));
    await p.locator('.work-side input[type=range]').first().fill('60');
    await change('image-convert');
    await change('image-resize');
    assert.equal(await p.locator('.fileitem').count(),2);
    await change('image-compress');
    assert.equal(await p.locator('.work-side input[type=range]').first().inputValue(),'60');
    await p.click('.work-side .btn-primary');
    await p.locator('.result-item').nth(1).waitFor();
    await p.evaluate(async () => {
      const {lib} = await import('./js/core/libs.js');
      const {HwpDocument} = await lib.rhwp();
      const doc = HwpDocument.createEmpty();
      try {
        doc.createBlankDocument();
        doc.insertText(0,0,0,'Fileply');
        PS.go('hwp-to-pdf',[new File([doc.exportHwpx()],'문서.hwpx')]);
      } finally { doc.free(); }
    });
    await p.waitForSelector('.cv-filebar-name');
    const hwpRange = p.locator('.work-side input[type=text]').first();
    await hwpRange.fill('1');
    await change('hwp-batch');
    assert.equal(await p.innerText('.fi-name'),'문서.hwpx');
    await change('hwp-to-pdf');
    assert.equal(await p.innerText('.cv-filebar-name'),'문서.hwpx');
    assert.equal(await hwpRange.inputValue(),'1');
    await p.evaluate(() => PS.go('dwg-convert'));
    await p.locator('[data-tool="dwg-convert"] .dropzone input').setInputFiles({
      name: 'lines.dxf', mimeType:'application/dxf',
      buffer:Buffer.from('0\nSECTION\n2\nENTITIES\n0\nLINE\n8\n0\n10\n1\n20\n2\n11\n5\n21\n8\n0\nENDSEC\n0\nEOF\n'),
    });
    await p.waitForSelector('.simple[data-tool="drawing-convert"] .fileitem');
    assert.equal(await p.innerText('.fi-name'),'lines.dxf');
    assert.deepEqual(errors,[]);
    console.log('PDF page range, output text, per-mode options, multi-file guard, HWPX and drawing routing passed');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
