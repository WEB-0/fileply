// Run against Fileply's local server. Exercise original-text editing and the
// preview/export boundary with a rotated, two-page synthetic PDF.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage({ viewport: { width: 1000, height: 740 } });
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    p.setDefaultTimeout(20000);
    await p.goto(base + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    await p.addStyleTag({ url: new URL('css/t-editor-source.css', base).href });
    await p.evaluate(async () => {
      const { sourceEditor } = await import('./js/tools/_ed-source.js');
      const file = await PS.sample.pdf(2, { rotate: 90 });
      const doc = await PS.pdf.openDoc(file);
      const source = sourceEditor(file, doc);
      const scroll = document.createElement('div');
      scroll.className = 'ed-scroll';
      scroll.style.cssText = 'position:fixed;inset:0;z-index:1000;padding:10px;overflow:auto';
      const stage = document.createElement('div');
      stage.className = 'ed-stage';
      stage.style.cssText = 'width:min(900px,100%);aspect-ratio:842/595;position:relative';
      scroll.append(stage);
      document.body.append(scroll);
      window.testSource = { source, stage, file, doc, changes: {}, history: [], pointerCount: 0 };
      const state = window.testSource;
      stage.addEventListener('pointerdown', () => state.pointerCount++);
      state.show = page => source.show({
        stage, page, changes: state.changes,
        onChange(next) { state.history.push(next); state.changes = next; },
      });
      await state.show(1);
    });
    const run = p.locator('.ed-src-hit').first(), input = p.locator('.ed-src-input');
    assert.equal(await run.getAttribute('aria-label'), 'Page 1');
    await run.click();
    await input.fill('Discard');
    assert.equal(await p.evaluate(() => testSource.source.dirty()), true);
    await input.press('Escape');
    assert.equal(await p.evaluate(() => testSource.history.length), 0);

    await run.click();
    await input.fill('First');
    await p.setViewportSize({ width: 320, height: 640 });
    await p.evaluate(() => testSource.show(1));
    assert.equal(await input.inputValue(), 'First');
    await p.waitForFunction(() => {
      const r = document.querySelector('.ed-src-pop').getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
    });
    await p.locator('.ed-src-pop input[type=checkbox]').check();
    await p.locator('.ed-src-apply').click();
    assert.equal(await run.getAttribute('aria-label'), 'First');
    await run.click();
    await p.locator('.ed-src-restore').click();
    assert.deepEqual(await p.evaluate(() => testSource.changes), {});
    assert.equal(await p.evaluate(async () => await testSource.source.exportFile({}) === testSource.file), true);
    // Oversize replacements cannot be verified. Allow correction in place
    // and ensure an invalid PDF cannot be saved.
    await run.click();
    await input.fill('W'.repeat(180));
    await input.press('Enter');
    const rejected = await p.evaluate(async () => {
      const { source, changes } = testSource;
      const results = await Promise.allSettled([
        source.render(1, changes, { width: 320 }), source.exportFile(changes),
      ]);
      return results.map(result => result.status);
    });
    assert.deepEqual(rejected, ['rejected', 'rejected']);
    assert.equal(await input.getAttribute('aria-invalid'), 'true');
    await p.locator('.ed-src-delete').click();
    assert.equal(await run.getAttribute('aria-label'), '삭제한 글자');
    await p.evaluate(() => testSource.show(2));
    await run.click();
    await input.fill('Second');
    // Commit a draft the way the host's save shortcut does, without blur.
    const outcome = await p.evaluate(async () => {
      const s = testSource;
      s.source.commit();
      const [a, b, file] = await Promise.all([
        s.source.render(2, s.changes, { width: 320 }),
        s.source.render(2, s.changes, { width: 480 }),
        s.source.exportFile(s.changes),
      ]);
      const verify = await PS.pdf.openDoc(file);
      try {
        return {
          widths: [a.width, b.width],
          text: await Promise.all([1, 2].map(n => PS.pdf.pageText(verify, n))),
          rotate: (await verify.getPage(1)).rotate, original: await PS.pdf.pageText(s.doc, 1),
          first: s.history[0][1][0], events: s.pointerCount,
        };
      } finally { s.source.destroy(); await verify.destroy(); await s.doc.destroy(); }
    });
    assert.equal(outcome.events, 0);
    assert.deepEqual(outcome.widths, [320, 480]);
    assert.equal(outcome.rotate, 90);
    assert.match(outcome.original, /Page 1/);
    assert.doesNotMatch(outcome.text[0], /Page 1/);
    assert.match(outcome.text[0], /quick brown fox/);
    assert.match(outcome.text[1], /Second/);
    assert.doesNotMatch(outcome.text[1], /Page 2/);
    assert.deepEqual(outcome.first, { text: 'First', color: '#000000', bold: true });

    // Keep the existing catalog, including a widget on the edited page and
    // another on an untouched page. A stream shared with page 3 must survive.
    const kept = await p.evaluate(async () => {
      const { sourceEditor } = await import('./js/tools/_ed-source.js');
      const raw = await PS.pdf.loadPdf(await PS.sample.pdf(3));
      const [first, second, third] = raw.getPages();
      for (const key of ['Contents', 'Resources']) {
        const name = PDFLib.PDFName.of(key);
        third.node.set(name, second.node.get(name));
      }
      const form = raw.getForm();
      const title = form.createTextField('Reference');
      title.setText('Prior data');
      title.addToPage(first, { x: 25, y: 30, width: 125, height: 22 });
      const approved = form.createCheckBox('Approved');
      approved.addToPage(third, { x: 30, y: 35, width: 18, height: 18 });
      approved.check();
      const attachment = new Uint8Array([0, 1, 2, 128, 254, 255]);
      await raw.attach(attachment, 'notes.dat', { mimeType: 'application/octet-stream' });
      const file = new File([await PS.pdf.savePdf(raw)], 'form.pdf', { type: 'application/pdf' });
      const doc = await PS.pdf.openDoc(file);
      const source = sourceEditor(file, doc);
      function containsOldTitle(pdf) {
        return pdf.context.enumerateIndirectObjects().some(([, obj]) => {
          if (!(obj instanceof PDFLib.PDFRawStream)) return false;
          const data = PDFLib.decodePDFRawStream(obj).decode();
          return /<506167652031>\s*Tj/i.test(new TextDecoder().decode(data));
        });
      }
      const changes = {
        1: { 0: { text: 'Revised', color: '#003377', bold: false } },
        2: { 0: { text: 'Updated', color: '#003377', bold: true } },
      };
      try {
        await source.render(1, changes, { width: 400 });
        const output = await source.exportFile(changes);
        const result = await PS.pdf.loadPdf(output);
        const fields = result.getForm();
        const verify = await PS.pdf.openDoc(output);
        try {
          const attached = await verify.getAttachments();
          return {
            originalHasTitle: containsOldTitle(await PS.pdf.loadPdf(file)),
            copyHasTitle: containsOldTitle(result),
            text: await Promise.all([1, 2, 3].map(n => PS.pdf.pageText(verify, n))),
            field: fields.getTextField('Reference').getText(),
            checked: fields.getCheckBox('Approved').isChecked(),
            notes: Array.from(attached['notes.dat'].content),
          };
        } finally { await verify.destroy(); }
      } finally { source.destroy(); await doc.destroy(); }
    });
    assert.equal(kept.originalHasTitle, true);
    assert.equal(kept.copyHasTitle, false);
    assert.match(kept.text[0], /Revised/);
    assert.match(kept.text[1], /Updated/);
    assert.match(kept.text[2], /Page 2/);
    assert.equal(kept.field, 'Prior data');
    assert.equal(kept.checked, true);
    assert.deepEqual(kept.notes, [0, 1, 2, 128, 254, 255]);
    assert.deepEqual(errors, []);
    console.log('Original text editor tests passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
