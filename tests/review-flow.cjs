// Verify the file that would actually be downloaded, including its final name.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const url = process.argv[2] || 'http://127.0.0.1:19743/';
(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await b.newPage({ viewport: { width: 360, height: 740 } });
    p.setDefaultTimeout(15000);
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    const save = async () => {
      const download = p.waitForEvent('download');
      await p.click('.result-buttons .btn-primary');
      const item = await download;
      return { name: item.suggestedFilename(), bytes: await fs.readFile(await item.path()) };
    };
    await p.goto(url + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    await p.evaluate(async () => {
      const file = await PS.sample.image(900, 750, { name: 'photo-010-1234-5678.jpg' });
      PS.go('photo-form', [file]);
    });
    await p.locator('.work-side select').first().selectOption('passport');
    await p.click('.work-side .btn-primary');
    await p.getByText(/GPS·EXIF·XMP 미검출/).waitFor();
    assert.match(await p.innerText('.name-check'), /전화번호/);
    const before = await save();
    await p.click('.name-check button');
    assert.equal(await p.inputValue('.name-inp'), 'file-1');
    const after = await save();
    assert.equal(after.name, 'file-1.jpg');
    assert.ok(before.bytes.equals(after.bytes));
    assert.equal(after.bytes.readUInt16BE(14), 300);
    await p.fill('.name-inp', 'me@example.com.jpg');
    assert.match(await p.innerText('.name-check'), /이메일/);
    await p.fill('.name-inp', 'portrait');
    assert.equal(await p.innerText('.name-check'), '');
    await p.click('.review-inline summary');
    assert.match(await p.innerText('.review-body'), /413 × 531/);
    assert.equal(await p.locator('.review-copy').count(), 0);
    await p.click('.result-foot button:first-child');
    assert.equal(await p.locator('.work-side select').first().inputValue(), 'passport');
    await p.goto(url + '?dev&lang=en');
    await p.waitForFunction(() => window.PS);
    const bytes = await p.evaluate(async () => {
      const file = await PS.sample.pdf(2, { name: 'contact-010-1234-5678.pdf' });
      PS.go('share-check', [file]);
      return Array.from(new Uint8Array(await file.arrayBuffer()));
    });
    await p.locator('.review-copy button').nth(1).waitFor();
    await p.getByText('Make a renamed copy').click();
    const renamed = await save();
    assert.ok(renamed.bytes.equals(Buffer.from(bytes)));
    assert.equal(renamed.name, 'file-1.pdf');
    await p.getByText('Back to review').click();
    await p.getByText('Make a copy without PDF metadata').click();
    const cleaned = await save();
    assert.equal(cleaned.name, 'document-1.pdf');
    await p.getByText('No matching PDF metadata detected').waitFor();
    const check = await p.evaluate(async bytes => {
      const { openDoc } = await import('./js/core/pdf.js');
      const doc = await openDoc(new Uint8Array(bytes));
      try {
        const { info, metadata } = await doc.getMetadata();
        const page = await doc.getPage(2);
        const { items } = await page.getTextContent();
        return [doc.numPages, Boolean(info.Producer || info.Creator || metadata),
          items.some(i => i.str === 'Page 2')];
      } finally { doc.destroy(); }
    }, Array.from(cleaned.bytes));
    assert.deepEqual(check, [2, false, true]);
    await p.getByText('Back to review').click();
    assert.equal(await p.locator('.review-head').count(), 1);
    await p.evaluate(async () => PS.go('merge', [await PS.sample.pdf(2), await PS.sample.pdf(1)]));
    await p.click('.work-side .btn-primary');
    await p.fill('.name-inp', 'edited');
    await p.click('.review-inline summary');
    await p.locator('.review-details').waitFor();
    await p.click('.review-copy .btn-primary');
    await p.getByText('Back to result').click();
    assert.equal(await p.inputValue('.name-inp'), 'edited');
    assert.equal(new URL(p.url()).hash, '#/merge');
    assert.deepEqual(errors, []);
    console.log('In-place review, unchanged JPEG and PDF bytes after rename, PDF cleanup, original options and download passed');
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
