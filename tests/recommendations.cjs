const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const url = process.argv[2] || 'http://127.0.0.1:19743/';
(async () => {
  const b = await chromium.launch({channel:'chrome'});
  try {
    for (const lang of ['ko','en']) {
      const p = await b.newPage({viewport:{width:375,height:814}});
      p.setDefaultTimeout(14000);
      const errors = [], outbound = [];
      p.on('pageerror', e => errors.push(e.message));
      p.on('request', r => { if (r.method() !== 'GET' || /huggingface|\.onnx|transformers/.test(r.url())) outbound.push(r.url()); });
      await p.goto(url + '?lang=' + lang + '&dev');
      await p.waitForFunction(() => window.PS);
      const drop = name => p.evaluate(async name => {
        const d = new DataTransfer();
        d.items.add(name.endsWith('.pdf') ? await PS.sample.pdf(2,{name}) : await PS.sample.image(240,160,{name}));
        document.querySelector('.studio-hero').dispatchEvent(new DragEvent('drop',{dataTransfer:d}));
      }, name);
      const first = () => p.locator('.start-grid button').first().getAttribute('data-tool');
      const checkTasks = async selector => {
        const cards = p.locator(selector);
        assert.ok(await cards.count());
        assert.ok(await cards.evaluateAll(items => items.every(el =>
          el.querySelector('.choice-copy strong')?.innerText.trim() &&
          el.querySelector('.choice-copy small')?.checkVisibility() &&
          el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth + 1
        )));
      };
      await drop('scan_1.pdf');
      assert.equal(await first(),'ocr');
      await drop('report.pdf');
      assert.equal(await first(),'merge');
      await checkTasks('.start-grid button:visible:not(.choices-more)');
      assert.match(await p.innerText('.start-grid [data-tool=merge] small'),/2/);
      assert.match(await p.innerText('.start-grid [data-tool=workflow] small'),/5\s?MB/);
      assert.match(await p.innerText('.start-grid [data-tool=batch-convert] small'),/파일마다|each file/);
      assert.equal(await p.locator('.start-grid [data-tool=ocr]').count(),0);
      await p.click('#work-files');
      assert.equal(await p.locator('.tray-tools [data-tool]').first().getAttribute('data-tool'),'merge');
      await p.keyboard.press('Escape');
      await p.locator('.start-row button').first().click();
      assert.equal(await first(),'edit');
      assert.match(await p.innerText('.start-grid [data-tool=share-check] small'),/문서 정보|metadata/);
      await p.click('[data-task=convert]');
      await checkTasks('.choice-links a');
      assert.match(await p.innerText('.choice-links a[href="#/pdf-to-image"] strong'),/JPG/);
      await p.click('.start-top button');
      await drop('Screenshot 1.png');
      assert.equal(await first(),'image-ocr');
      assert.match(await p.locator('.start-grid [data-tool=share-check] small').textContent(),/위치 정보|location data/);
      await drop('photo.png');
      assert.equal(await first(),'image-to-pdf');
      await p.click('.start-grid [data-tool=image-merge]');
      await p.locator('.fileitem').nth(1).waitFor();
      assert.deepEqual(await p.locator('.fi-name').allTextContents(),['Screenshot 1.png','photo.png']);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.deepEqual(errors, []);
      assert.deepEqual(outbound, []);
      console.log(lang,'PDF and image priorities, tray, removal and stitching handoff passed');
      await p.close();
    }
  } finally { await b.close(); }
})().catch(error => { console.error(error); process.exitCode=1; });
