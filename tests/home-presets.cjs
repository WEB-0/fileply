const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const site = process.argv[2] || 'http://127.0.0.1:19743/';
(async()=>{
  const browser = await chromium.launch({channel:'chrome'});
  try {
    for (const [lang,width] of [['ko',320],['en',1366]]) {
      const p = await browser.newPage({viewport:{width,height:800}});
      p.setDefaultTimeout(12000);
      const home = site+'?dev&lang='+lang;
      await p.goto(home);
      await p.waitForFunction(()=>window.PS);
      await p.evaluate(async()=>PS.go('image-compress',[await PS.sample.image(100,100,{name:'private.jpg'})]));
      await p.locator('.work-options .seg-b').nth(1).click();
      await p.fill('.work-options input[type=number]:visible','317');
      await p.click('.preset-save');
      await p.fill('.modal-box input','Photos 317');
      await p.click('.modal-foot .btn-primary');
      await p.waitForSelector('.preset-list');
      await p.evaluate(()=>{
        localStorage.setItem('ps:presets:1:batch-convert', JSON.stringify([{name:'Mixed',settings:{groups:{pdf:['png'],image:['webp']},dpi:200}}]));
        localStorage.setItem('ps:presets:1:compress','invalid');
      });
      await p.goto(home+'#/');
      await p.click('[data-section=favorites]');
      assert.equal(await p.locator('.saved-task').count(),2);
      await p.evaluate(async()=>{
        const dt=new DataTransfer();
        dt.items.add(await PS.sample.image(200,100));
        dt.items.add(await PS.sample.pdf());
        document.querySelector('.studio-hero').dispatchEvent(new DragEvent('drop',{dataTransfer:dt}));
      });
      assert.ok(await p.locator('.saved-task').first().isDisabled());
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await p.locator('.saved-task').last().click();
      await p.waitForSelector('.bc-format');
      assert.deepEqual(await p.locator('.bc-format').evaluateAll(nodes=>nodes.map(n=>n.value)),['webp','png']);
      assert.equal(await p.inputValue('.bc-dpi'),'200');
      await p.goto(home+'#/favorites');
      await p.locator('.saved-task').first().click();
      await p.waitForSelector('.dropzone');
      await p.evaluate(async()=>{
        const dt=new DataTransfer();
        dt.items.add(await PS.sample.image());
        document.querySelector('.dropzone').dispatchEvent(new DragEvent('drop',{dataTransfer:dt}));
      });
      assert.equal(await p.inputValue('input[type=number]:visible'),'317');
      assert.ok(!await p.evaluate(()=>JSON.stringify(localStorage).includes('private.jpg')));
      await p.click('.preset-delete');
      await p.click('.modal-foot .btn-danger');
      await p.goto(home+'#/favorites');
      await p.waitForSelector('.saved-task');
      assert.equal(await p.locator('.saved-task').count(),1);
      console.log(lang,'saved tasks with and without files, compatibility, deletion and privacy passed');
      await p.close();
    }
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
