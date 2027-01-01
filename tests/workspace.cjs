// node tests/workspace.cjs http://localhost:4173/
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const base = process.argv[2] || 'http://localhost:4173/';
  try {
    for (const lang of ['ko', 'en']) {
      const p = await browser.newPage({ viewport: { width: 1280, height: 850 } });
      p.setDefaultTimeout(12000);
      const errors = [], aiRequests = [];
      p.on('pageerror', error => errors.push(error.message));
      p.on('request', request => {
        if (/huggingface\.co|\.onnx|transformers|ort-wasm/.test(request.url())) aiRequests.push(request.url());
      });
      const home = base + '?lang=' + lang;
      await p.goto(home + '#/school');
      await p.waitForSelector('.hero-cta');
      assert.equal(new URL(p.url()).hash, '#/');
      assert.match(await p.title(), /^Fileply /);
      assert.doesNotMatch(await p.locator('body').innerText(), /학교 업무|School tasks/);
      assert.equal(await p.locator('.tool-link').count(), 8);
      await p.evaluate(() => localStorage.setItem('ps:fav', JSON.stringify(['split'])));
      await p.reload();
      await p.click('[data-section=favorites]');
      assert.deepEqual(await p.locator('.tool-link').evaluateAll(links => links.map(a => a.hash)), ['#/split']);
      await p.locator('.studio-hero input').setInputFiles({ name: 'demo.jpg', buffer: Buffer.from('demo'), mimeType: 'image/jpeg' });
      await p.fill('.search-inp', 'HWPX');
      assert.ok(await p.locator('.tool-link[href="#/hwp-to-pdf"]').count());
      assert.equal(await p.locator('.start-row').count(), 1);
      await p.fill('.search-inp', '');
      assert.equal(await p.locator('.tool-link').count(), 1);
      await p.locator('.desk-acts button').last().click();
      await p.click('.tool-link');
      await p.waitForSelector('.tool-head');
      await p.click('#brand');
      await p.waitForSelector('[data-section=favorites][aria-pressed=true]');
      await p.click('[data-section=recent]');
      assert.equal(await p.locator('.tool-link').first().getAttribute('href'), '#/split');
      await p.click('[data-section=quick]');
      for (const width of [320, 390, 661, 768, 1024, 1440]) {
        await p.setViewportSize({ width, height: 820 });
        assert.ok(await p.evaluate(async () => {
          await document.fonts.ready;
          await new Promise(requestAnimationFrame);
          return document.documentElement.scrollWidth <= innerWidth &&
            document.querySelector('.hero-actions').getBoundingClientRect().right <= innerWidth;
        }), lang + ' width ' + width);
      }
      await p.click('.browse-all');
      await p.waitForSelector('.catalog h1');
      // Merged tools for two kinds of files stand in both sections. The menu counts them once.
      assert.equal(await p.evaluate(async () => {
        const { groupFor } = await import('./js/groups.js');
        return new Set([...document.querySelectorAll('.catalog .tool-link')].map(a => a.getAttribute('href').slice(2)).map(id => groupFor(id)?.id ?? id)).size;
      }), Number(await p.locator('.top-nav a[href="#/tools"] small').textContent()));
      await p.goto(home + '#/pdf-ask');
      await p.waitForSelector('#search-mode');
      assert.equal(await p.isChecked('form input[type=checkbox]'), false);
      assert.doesNotMatch(await p.innerText('#search-mode'), /135/);
      await p.check('form input[type=checkbox]');
      assert.match(await p.innerText('#search-mode'), /135/);
      await p.goto(home + '#/subtitles');
      await p.waitForSelector('.dz-hint');
      assert.match(await p.innerText('.dz-hint'), /44/);
      assert.deepEqual(aiRequests, []);
      await p.click('#about');
      const sample = p.locator('.intro a[href*="demo=orbit"][href$="#/merge"]');
      await sample.waitFor();
      assert.equal(await p.locator('html').getAttribute('lang'), lang);
      await p.locator('.art img.still').evaluate(img => img.decode());
      await sample.click();
      await p.locator('.fileitem').nth(1).waitFor();
      assert.equal(new URL(p.url()).hash, '#/merge');
      assert.equal(await p.locator('html').getAttribute('lang'), lang);
      assert.equal(await p.locator('.fileitem').count(), 2);
      await p.goto(base + 'stamp/?lang=' + lang);
      assert.match(await p.title(), /Fileply/);
      assert.doesNotMatch(await p.locator('body').innerText(), /학교|교감|교장|School|Teacher/);
      assert.deepEqual(errors, []);
      await p.close();
      console.log(lang, 'workspace, shortcuts, AI opt-in, sample and stamp passed');
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
