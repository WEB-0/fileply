const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:19743/';

(async () => {
  const browser = await chromium.launch({ channel:'chrome' });
  try {
    for (const lang of ['ko','en']) {
      const p = await browser.newPage({ viewport:{width:1280,height:800} });
      const errors = [], samples = [];
      p.setDefaultTimeout(18000);
      p.on('pageerror', e => errors.push(e.message));
      p.on('request', r => { if (r.url().includes('/js/sample.js')) samples.push(r.url()); });
      await p.goto(base + '?lang=' + lang);
      await p.waitForSelector('.folder-model .photo');
      const model = p.locator('.folder-model');
      const layers = model.locator('.part');
      assert.deepEqual(await layers.evaluateAll(imgs => imgs.map(i=>i.classList[1])),
        ['folder-back','paper','movie','photo','folder-cover']);
      assert.ok(await layers.evaluateAll(imgs => imgs.every(i=>i.naturalWidth &&
        getComputedStyle(i).backdropFilter==='none' && getComputedStyle(i).backgroundColor==='rgba(0, 0, 0, 0)')));
      const box = await p.locator('.folder-pick').boundingBox();
      for (const [x, name] of [[.3,'paper'],[.5,'photo'],[.7,'movie']]) {
        await p.mouse.move(box.x + box.width * x, box.y + box.height * .35);
        await p.waitForSelector('.folder-model[data-lift=' + name + ']');
        await p.waitForFunction(target => {
          const delta = part => new DOMMatrix(getComputedStyle(
            document.querySelector('.folder-model .' + part)).transform).m42;
          return ['paper','photo','movie'].every(part => part === target || delta(target) < delta(part) - 3);
        }, name);
      }
      await p.mouse.move(1,1);
      await p.waitForSelector('.folder-model:not([data-lift])');
      await p.evaluate(() => {
        const dt = new DataTransfer();
        dt.items.add(new File(['example'],'test.pdf'));
        document.body.dispatchEvent(new DragEvent('dragover',{dataTransfer:dt,bubbles:true}));
      });
      await p.waitForSelector('.hero-drop-message');
      await p.dispatchEvent('body','dragleave');
      assert.ok(await p.locator('.hero-drop-message').isHidden());
      await p.emulateMedia({reducedMotion:'reduce'});
      await p.hover('.folder-pick');
      assert.equal(await model.getAttribute('data-lift'), null);
      assert.equal(await model.evaluate(el => getComputedStyle(el).transform),'none');
      assert.ok(await p.locator('.folder-model .photo').isHidden());
      assert.equal(samples.length,0);
      if (lang === 'en') await p.setViewportSize({width:320,height:740});
      await p.click('.try-sample');
      await p.locator('.start-row').nth(1).waitFor();
      assert.deepEqual(await p.locator('.start-row span').allTextContents(),['Orbits.pdf','Notes.pdf']);
      await p.click('.start-grid [data-tool=merge]');
      await p.locator('.fileitem').nth(1).waitFor();
      await p.click('.work-side .btn-primary');
      await p.waitForSelector('.result-item');
      if (p.viewportSize().width <= 1020) await p.click('#toggle-rail');
      await p.click('#brand');
      await p.waitForSelector('.resume-files');
      assert.ok(await p.locator('.try-sample').isHidden());
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth),p.viewportSize().width);
      assert.deepEqual(errors,[]);
      await p.close();
      console.log(lang,'sheets, drag cancel, reduced motion, sample handoff, PDF merge and resume passed');
    }
    // A missing artwork layer must not remove the last usable file picker.
    const fallback = await browser.newPage({reducedMotion:'no-preference'});
    await fallback.route('**/assets/folder/photo.webp', r => r.abort());
    await fallback.goto(base+'?lang=ko');
    const still = fallback.locator('.folder-model .file-stack');
    await still.evaluate(img=>img.decode());
    await fallback.hover('.folder-pick');
    assert.equal(await still.evaluate(img=>getComputedStyle(img).opacity),'1');
    assert.equal(await fallback.locator('.folder-model.layered').count(),0);
    const picker = fallback.waitForEvent('filechooser');
    await fallback.click('.folder-pick');
    assert.ok((await picker).isMultiple());
    await fallback.close();
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
