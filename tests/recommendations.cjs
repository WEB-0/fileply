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
      const task = () => p.locator('.desk-tasks button').first().getAttribute('data-tool');
      const checkTasks = async () => {
        const cards = p.locator('.desk-tasks button');
        assert.ok(await cards.count());
        assert.ok(await cards.evaluateAll(items => items.every(el =>
          el.querySelector('.desk-copy strong')?.innerText.trim() &&
          el.querySelector('.desk-copy small')?.checkVisibility() &&
          el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth + 1
        )));
      };
      // The first suggestion in Work files follows the names of the files.
      const suggested = async () => {
        await p.click('#work-files');
        const tool = await p.locator('.tray-tools [data-tool]').first().getAttribute('data-tool');
        await p.keyboard.press('Escape');
        return tool;
      };
      // PDF files and photos have pages of their own, where every task keeps its place.
      await drop('report.pdf');
      assert.equal(await task(),'edit');
      await checkTasks();
      await drop('plan.pdf');
      assert.equal(await task(),'merge');
      await checkTasks();
      assert.match(await p.innerText('.desk-tasks [data-tool=merge] small'),/2/);
      assert.match(await p.innerText('.desk-tasks [data-tool=workflow] small'),/5\s?MB/);
      assert.equal(await suggested(),'merge');
      await p.locator('.desk-remove').first().click();
      assert.equal(await task(),'edit');
      await p.locator('.desk-acts button').last().click();
      await drop('Screenshot 1.png');
      assert.equal(await task(),'image-compress');
      await checkTasks();
      assert.equal(await suggested(),'image-ocr');
      await drop('photo.png');
      assert.equal(await task(),'image-to-pdf');
      await checkTasks();
      assert.equal(await suggested(),'image-to-pdf');
      await p.click('.desk-tasks [data-tool=image-merge]');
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
