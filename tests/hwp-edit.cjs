// Open, edit and save synthetic Hangul documents in the bundled rhwp editor,
// then read the copies back with the engine the other Hangul tools use.
// The editor loads its engine from jsDelivr, so this test needs a connection.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');

const url = process.argv[2] || 'http://127.0.0.1:4173/';
(async () => {
  const browser = await chromium.launch({ channel: process.argv[3] || 'chrome' });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true, serviceWorkers: 'block' });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    const errors = [], hosts = new Set(), remote = new Set(), failed = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => {
      if (!/^http/.test(r.url())) return;
      hosts.add(new URL(r.url()).host);
      if (r.frame().url().includes('/hwp-editor/') && !r.url().startsWith(url)) remote.add(r.url());
    });
    page.on('response', r => { if (r.status() >= 400) failed.push(r.url()); });
    await page.goto(url + '?dev&lang=ko');
    await page.waitForFunction(() => window.PS);
    const make = (kind, text) => page.evaluate(async ([kind, text]) => {
      const { HwpDocument } = await PS.lib.rhwp();
      const doc = HwpDocument.createEmpty();
      doc.createBlankDocument();
      doc.insertText(0, 0, 0, text);
      return Array.from(kind === 'hwp' ? doc.exportHwp() : doc.exportHwpx());
    }, [kind, text]).then(Buffer.from);
    const read = bytes => page.evaluate(async bytes => {
      const { HwpDocument } = await PS.lib.rhwp();
      const doc = new HwpDocument(new Uint8Array(bytes));
      const count = doc.getParagraphCount(0);
      return Array.from({ length: count }, (_, i) => doc.getTextRange(0, i, 0, doc.getParagraphLength(0, i))).join('\n');
    }, Array.from(bytes));
    const stored = () => page.evaluate(async () => {
      const found = [];
      for (const { name } of await indexedDB.databases()) if (/^rhwp/i.test(name)) {
        const db = await new Promise((ok, no) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); r.onerror = no; });
        for (const store of db.objectStoreNames) {
          const n = await new Promise(ok => { db.transaction(store).objectStore(store).count().onsuccess = e => ok(e.target.result); });
          if (n) found.push(name + '/' + store);
        }
        db.close();
      }
      return found;
    });
    const open = () => page.evaluate(() => { location.hash = '#/hwp-edit'; }).then(() => page.locator('.he .dropzone').waitFor());
    const ready = () => page.waitForFunction(() => document.querySelector('.he-room .btn-primary')?.disabled === false);
    const type = async text => {
      const frame = page.frameLocator('.he-frame iframe');
      await frame.locator('#scroll-container canvas').first().click({ position: { x: 300, y: 160 } });
      await page.keyboard.press('Control+Home');
      await page.keyboard.insertText(text);
      await page.locator('.he-state.dirty').waitFor();
    };
    const save = async action => {
      const [download] = await Promise.all([page.waitForEvent('download'), action()]);
      await page.waitForFunction(() => !document.querySelector('.he-state.dirty'));
      return { name: download.suggestedFilename(), bytes: await readFile(await download.path()) };
    };

    await open();
    assert.match(await page.locator('.he-credit').innerText(), /rhwp 0\.9\.3 \(Edward Kim, MIT\)/);
    for (const kind of ['hwp', 'hwpx']) {
      const text = 'Fileply 원본 ' + kind;
      await page.locator('.he input[type=file]').setInputFiles({ name: 'sample.' + kind, mimeType: 'application/octet-stream', buffer: await make(kind, text) });
      await ready();
      assert.equal(await page.locator('.he-bar .btn-primary').innerText(), kind.toUpperCase() + '로 저장');
      assert.equal(await page.locator('.he-state').innerText(), '원본');
      await type('고친 글자 ');
      // The shortcut works while the caret is inside the embedded page.
      const same = await save(() => page.keyboard.press('Control+s'));
      assert.equal(await read(same.bytes), '고친 글자 ' + text);
      const other = await save(() => page.locator('.he-bar .btn', { hasText: kind === 'hwp' ? 'HWPX로 저장' : 'HWP로 저장' }).click());
      assert.equal(await read(other.bytes), '고친 글자 ' + text);
      await page.locator('.he-close').click();
      await page.locator('.he .dropzone').waitFor();
    }

    // A blank document, then the guard against losing it. Going back right after the first letter asks as well, though the
    // editor has not told of it yet.
    await page.locator('.he-new button').click();
    await ready();
    await page.frameLocator('.he-frame iframe').locator('#scroll-container canvas').first().click({ position: { x: 300, y: 160 } });
    await page.keyboard.insertText('첫 글자 ');
    await page.evaluate(() => history.back());
    await page.locator('.modal-back', { hasText: '편집을 끝낼까요?' }).getByRole('button', { name: '취소' }).click();
    assert.equal(await page.locator('.he-room').count(), 1);
    await type('새 문서 시험');
    await page.locator('.he-close').click();
    await page.locator('.modal-back', { hasText: '편집을 끝낼까요?' }).getByRole('button', { name: '취소' }).click();
    assert.equal(await page.locator('.he-room').count(), 1);
    // The browser's Back button asks too, and closes only after confirmation.
    await page.goBack();
    await page.locator('.modal-back', { hasText: '편집을 끝낼까요?' }).getByRole('button', { name: '취소' }).click();
    assert.equal(await page.locator('.he-room').count(), 1);
    assert.match(page.url(), /#\/hwp-edit$/);
    const blank = await save(() => page.locator('.he-bar .btn-primary').click());
    assert.equal(await read(blank.bytes), '새 문서 시험첫 글자 ');
    const frame = page.frameLocator('.he-frame iframe');
    for (const id of ['file:open', 'file:save', 'file:save-as-hwp', 'edit:compare-documents', 'edit:document-history'])
      assert.equal(await frame.locator(`[data-cmd="${id}"]`).count(), 0, id);
    // Autosave would run 10 seconds after an edit by default.
    await type('두 번째 ');
    await page.waitForTimeout(12000);
    assert.deepEqual(await stored(), []);
    assert.equal(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), 0);

    // Leaving the tool removes the editor. Work files keep the saved copies.
    await page.locator('.he-close').click();
    await page.locator('.modal-back').getByRole('button', { name: '편집 끝내기' }).click();
    await page.locator('.he .dropzone').waitFor();
    assert.equal(await page.locator('iframe').count(), 0);
    assert.match(page.url(), /#\/hwp-edit$/);
    assert.deepEqual([...remote], ['https://cdn.jsdelivr.net/npm/@rhwp/core@0.9.3/rhwp_bg.wasm']);
    assert.deepEqual([...hosts].filter(host => host !== new URL(url).host && host !== 'cdn.jsdelivr.net'), []);
    assert.deepEqual(failed, []);
    assert.deepEqual(errors, []);

    const app = await browser.newPage();
    await app.addInitScript(() => { window.fileplyDesktop = true; });
    await app.goto(url + '?lang=ko#/hwp-edit');
    assert.equal(await app.locator('.he a.btn').getAttribute('href'), 'https://fileply.kr/?lang=ko#/hwp-edit');
    assert.equal(await app.locator('.he .dropzone').count(), 0);
    console.log('Hangul editor opened, edited and saved HWP and HWPX without leaving drafts behind.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
