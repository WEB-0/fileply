// Local end-to-end test. Use synthetic PDFs and collect each download in memory.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4198/';

(async () => {
  const browser = await chromium.launch({ channel:'chrome' });
  try {
    const page = await browser.newPage({ viewport:{ width:1360, height:850 }, serviceWorkers:'block' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(18000);
    await page.goto(base + '?dev&lang=ko', { waitUntil:'domcontentloaded' });
    await page.waitForFunction(() => window.PS);
    await page.evaluate(async () => {
      const doc = await PS.pdf.loadPdf(await PS.sample.pdf(2));
      const form = doc.getForm();
      const person = form.createTextField('이름');
      person.setText('Sample');
      const { PDFName, PDFHexString } = PDFLib;
      person.acroField.dict.set(PDFName.of('DV'), PDFHexString.fromText('Original default'));
      for (const [i, sheet] of doc.getPages().entries()) {
        person.addToPage(sheet, { x:90, y:640-i*40, width:150, height:24 });
      }
      person.setFontSize(12);
      const check = form.createCheckBox('확인');
      check.addToPage(doc.getPage(0), { x:270, y:640, width:24, height:24 });
      check.uncheck();
      check.acroField.dict.set(PDFName.of('DV'), PDFName.of('Yes'));
      const fixed = form.createTextField('Fixed');
      fixed.addToPage(doc.getPage(1), { x:90, y:540, width:150, height:24 });
      fixed.setText('Keep');
      fixed.enableReadOnly();

      window.initialBytes = await PS.pdf.savePdf(doc);
      // Include detached appearance streams that a PDF viewer won't display.
      const marker = form.getDefaultFont().encodeText('Sample').toString();
      window.hasOriginalText = pdf => pdf.context.enumerateIndirectObjects().some(([, obj]) =>
        obj instanceof PDFLib.PDFRawStream && obj.dict.get(PDFName.of('Subtype')) === PDFName.of('Form') &&
        new TextDecoder().decode(PDFLib.decodePDFRawStream(obj).decode()).includes(marker));
      if (!hasOriginalText(await PDFLib.PDFDocument.load(initialBytes))) throw Error('Missing template appearance');
      window.inputPDF = new File([initialBytes], '기존 양식.pdf', { type:'application/pdf' });
      window.downloads = [];
      document.addEventListener('click', event => {
        const link = event.target.closest?.('a[download]');
        if (!link) return;
        event.preventDefault();
        downloads.push({ name:link.download, data:fetch(link.href).then(response => response.arrayBuffer()) });
      }, true);
      PS.go('edit', [inputPDF]);
    });

    const input = page.locator('input.ed-native[type=text]');
    const checkbox = page.locator('input.ed-native[type=checkbox]');
    const result = page.locator('.result-item');
    const resume = () => page.locator('.result-foot button').first().click();
    const inspect = async (index, person, approved, roster = false) => {
      await result.nth(index).locator('.result-buttons button').first().click();
      await page.waitForFunction(() => downloads.length > 0);
      const copy = await page.evaluate(async () => {
        const { name, data } = downloads.shift();
        const bytes = new Uint8Array(await data);
        const pdf = await PDFLib.PDFDocument.load(bytes);
        const form = pdf.getForm();
        const who = form.getTextField('이름');
        const check = form.getCheckBox('확인');
        const dv = PDFLib.PDFName.of('DV');
        const reader = await PS.pdf.openDoc(bytes);
        try {
          const names = [];
          for (let n = 1; n <= reader.numPages; n++) {
            const sheet = await reader.getPage(n);
            const widgets = await sheet.getAnnotations({ intent:'display' });
            names.push(widgets.filter(a => a.fieldName === '이름').map(a => a.fieldValue));
          }
          return {
            name, names, count:form.getFields().length, person:who.getText(),
            widgets:who.acroField.getWidgets().length, approved:check.isChecked(),
            resetName:who.acroField.dict.lookup(dv)?.decodeText() ?? null,
            resetCheck:check.acroField.dict.lookup(dv)?.decodeText() ?? null,
            oldAppearance:hasOriginalText(pdf),
            fixed:form.getTextField('Fixed').getText(), readOnly:form.getTextField('Fixed').isReadOnly(),
          };
        } finally { await reader.destroy(); }
      });
      assert.equal(copy.count, 3, 'No duplicate fields or missing read-only field');
      assert.equal(copy.widgets, 2, 'Both pages retain the shared text field');
      assert.equal(copy.person, person);
      assert.deepEqual(copy.names, [[person],[person]]);
      assert.equal(copy.approved, approved);
      assert.equal(copy.resetName, roster ? null : 'Original default');
      assert.equal(copy.resetCheck, roster ? null : 'Yes');
      if (roster) assert.equal(copy.oldAppearance, false, 'No old template text in detached PDF streams');
      assert.equal(copy.fixed, 'Keep');
      assert.equal(copy.readOnly, true);
      return copy.name;
    };

    // No extra mode switch or manual recognition step should be needed.
    await input.waitFor();
    assert.equal(await input.inputValue(), 'Sample');
    assert.equal(await checkbox.isChecked(), false);
    await input.fill('김한결');
    await checkbox.check();
    await page.click('.ed-th[data-n="2"]');
    await checkbox.waitFor({ state:'hidden' });
    await input.waitFor();
    assert.equal(await input.inputValue(), '김한결');
    await page.click('.ed-th[data-n="1"]');
    await checkbox.waitFor();
    assert.equal(await checkbox.isChecked(), true);
    await page.click('.ed-save');
    await result.first().waitFor();
    await inspect(0, '김한결', true);

    await resume();
    await page.click('button.ed-roster');
    await page.locator('.ed-roster-dialog input[type=file]').setInputFiles({
      name:'명단.json', mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify([{ 이름:'최하늘', 확인:false }, { 이름:'이서진', 확인:true }])),
    });
    await page.locator('.ed-roster-dialog tbody tr').nth(1).waitFor();
    await page.click('.ed-roster-create');
    await result.nth(1).waitFor();
    assert.equal(await result.count(), 2);
    assert.equal(await inspect(0, '최하늘', false, true), '001_최하늘.pdf');
    assert.equal(await inspect(1, '이서진', true, true), '002_이서진.pdf');

    // Generating a batch must not overwrite the editor's current input or the source file.
    await resume();
    await input.waitFor();
    assert.equal(await input.inputValue(), '김한결');
    assert.equal(await checkbox.isChecked(), true);
    assert.ok(await page.evaluate(async () => {
      const current = new Uint8Array(await inputPDF.arrayBuffer());
      return current.length === initialBytes.length && current.every((v,i) => v === initialBytes[i]);
    }));
    assert.deepEqual(errors, []);
    console.log('Native PDF input, shared widgets, checkbox, saved copy, roster and original preservation passed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
