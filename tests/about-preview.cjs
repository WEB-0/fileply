const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:19743/';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const [lang,width] of [['ko',1280],['en',320]]) {
      const p = await browser.newPage({
        viewport: { width, height: 800 }, hasTouch: width === 320, reducedMotion: 'reduce',
      });
      const errors = [], assets = [];
      p.setDefaultTimeout(16000);
      p.on('pageerror', e => errors.push(e.message));
      p.on('request', r => assets.push(r.url()));
      await p.goto(base + 'about/' + (lang === 'ko' ? 'ko.html' : ''));
      await p.waitForSelector('.art.ready');
      for (const id of ['photo','av','convert','doc']) {
        const target = p.locator('[data-pick=' + id + ']');
        if (width === 320) await target.tap();
        else await target.press('Enter');
        assert.ok(await p.locator('#' + id).isChecked());
        assert.ok(await p.locator('.' + id + ' .preview').isVisible());
        assert.ok(await p.evaluate(() => document.activeElement.matches('.switcher input:checked')));
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        assert.equal(await p.evaluate(() => document.getAnimations().length), 0);
        if (id === 'convert') {
          await p.locator('.formats select').first().selectOption('DOCX');
          assert.equal(await p.locator('.formats small').first().innerText(), 'Notes.docx');
        } else if (id !== 'doc') {
          const range = p.locator('#' + id + '-range');
          await range.press('End');
          assert.equal(await range.getAttribute('aria-valuetext'), id === 'photo' ? '1920 × 1200 px' : '0:00 – 0:10');
          await range.press('ArrowLeft');
          assert.equal(await range.getAttribute('aria-valuetext'), id === 'photo' ? '1760 × 1100 px' : '0:00 – 0:09');
        }
      }
      // The guide shares the year of the copyright, the platform and shortcut labels, never the editing tools.
      const allowed = ['js/copyright.js','js/folder.js','js/platform.js'].map(path => new URL(path, base).pathname);
      const paths = assets.map(url => new URL(url).pathname);
      assert.deepEqual(paths.filter(path => /\/js\/|\/vendor\/|\.wasm|\.mp4/.test(path)).sort(), allowed);
      assert.deepEqual(paths.filter(path => path.includes('/assets/folder/')), [new URL('assets/folder/still.webp', base).pathname]);
      await p.click('.swap');
      assert.match(await p.locator('.merge').getAttribute('href'), /sampleOrder=reverse/);
      await p.click('.swap');
      assert.doesNotMatch(await p.locator('.merge').getAttribute('href'), /sampleOrder=/);
      await p.click('.swap');
      await p.click('.merge');
      await p.locator('.fileitem').nth(1).waitFor();
      assert.doesNotMatch(p.url(), /demo=|sampleOrder=/);
      assert.deepEqual(await p.locator('.fi-name').allTextContents(), ['Notes.pdf','Orbits.pdf']);
      await p.click('.work-run .btn-primary');
      await p.waitForSelector('.result-item');
      const pages = await p.evaluate(async () => {
        const { shelf } = await import('./js/core/shelf.js');
        const { openDoc } = await import('./js/core/pdf.js');
        const doc = await openDoc(shelf.selection[0]);
        try {
          const result = [];
          for (let i=1; i<=doc.numPages; i++) {
            const page = await doc.getPage(i);
            result.push((await page.getTextContent()).items.map(item => item.str).join(' '));
          }
          return result;
        } finally { await doc.destroy(); }
      });
      assert.equal(pages.length, 2);
      assert.match(pages[0], /Observation log/);
      assert.match(pages[1], /A world in orbit/);
      assert.deepEqual(errors, []);
      await p.close();
      console.log(lang, 'folder shortcuts, previews, reduced motion and merged sample page order passed');
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
