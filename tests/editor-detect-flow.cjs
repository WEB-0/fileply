// End-to-end field review on a page containing a single raster image and no text layer.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4198/';

(async () => {
  const browser = await chromium.launch({ channel:'chrome' });
  try {
    const p = await browser.newPage({ viewport:{ width:1360, height:870 }, serviceWorkers:'block' });
    p.setDefaultTimeout(15000);
    const errors = [];
    p.on('pageerror', error => errors.push(error.message));
    await p.goto(base + '?dev&lang=ko', { waitUntil:'domcontentloaded' });
    await p.waitForFunction(() => window.PS);
    await p.evaluate(async () => {
      const doc = await PS.pdf.newPdf();
      const canvas = document.createElement('canvas');
      canvas.width = 840;
      canvas.height = 960;
      const c = canvas.getContext('2d');
      c.scale(2, 2);
      c.fillStyle = '#fff';
      c.fillRect(0, 0, 420, 480);
      c.fillStyle = c.strokeStyle = '#333';
      c.font = '12px sans-serif';
      c.fillText('Name', 38, 91);
      c.strokeRect(100, 75, 175, 22);
      c.fillText('Agree', 38, 136);
      c.strokeRect(100, 124, 14, 14);
      c.fillText('Note', 38, 179);
      c.fillRect(100, 180, 175, 1);
      const image = await PS.pdf.embedCanvas(doc, canvas, { format:'png' });
      doc.addPage([420, 480]).drawImage(image, { x:0, y:0, width:420, height:480 });
      const source = new File([await PS.pdf.savePdf(doc)], 'blank-scan.pdf', { type:'application/pdf' });
      PS.go('edit', [source]);
    });
    await p.waitForSelector('.ed-canvas');
    const fields = () => p.evaluate(() => document.querySelector('.ed')._editor.st.pages[0].filter(o => o.type === 'field'));
    assert.deepEqual(await fields(), []);
    await p.click('[data-ed-tool=detect]');
    const rows = p.locator('.ed-detect-row');
    await rows.first().waitFor();
    assert.equal(await rows.count(), 3);
    assert.deepEqual(await fields(), [], 'Suggestions must not change the page before Apply');
    for (let i = 0; i < 3; i++) {
      assert.equal(await rows.nth(i).locator('input[type=checkbox]').isChecked(), true);
      assert.equal(await rows.nth(i).locator('select').inputValue(), ['text', 'checkbox', 'text'][i]);
    }
    await rows.nth(0).locator('input[type=text]').fill('Name');
    await rows.nth(1).locator('input[type=text]').fill('Agree');
    await rows.nth(2).locator('input[type=checkbox]').uncheck();
    await p.click('.ed-detect-apply');
    await rows.first().waitFor({ state:'hidden' });
    const added = await fields();
    assert.deepEqual(added.map(o => [o.name, o.kind]), [['Name','text'], ['Agree','checkbox']]);
    assert(Math.abs(added[0].x - 100) < 2 && Math.abs(added[0].y - 75) < 2);
    await p.keyboard.press('Control+z');
    assert.deepEqual(await fields(), [], 'All approved fields undo together');
    await p.keyboard.press('Control+Shift+z');
    assert.deepEqual(await fields(), added);

    await p.click('[data-ed-tool=select]');
    await p.locator('.ed-stage').click({ position:{x:18,y:22} });
    const object = o => p.locator('.ed-svg > g[data-id="' + o.id + '"]');
    await object(added[0]).click();
    await p.locator('.ed-field input').last().fill('Alex');
    await object(added[1]).click();
    await p.locator('.ed-field input[type=checkbox]').check();
    await p.click('.ed-save');
    await p.waitForSelector('.result-item');
    const [download] = await Promise.all([
      p.waitForEvent('download'),
      p.locator('.result-item button').first().click(),
    ]);
    const bytes = await require('node:fs/promises').readFile(await download.path());
    const saved = await p.evaluate(async data => {
      const doc = await PDFLib.PDFDocument.load(Uint8Array.from(data));
      const form = doc.getForm();
      return {
        pages:doc.getPageCount(), count:form.getFields().length,
        text:form.getTextField('Name').getText(), agreed:form.getCheckBox('Agree').isChecked(),
      };
    }, Array.from(bytes));
    assert.deepEqual(saved, { pages:1, count:2, text:'Alex', agreed:true });
    assert.deepEqual(errors, []);
    console.log('PDF field detection, review, undo, redo and export passed');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
