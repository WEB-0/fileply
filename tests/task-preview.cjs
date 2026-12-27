const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
const base = process.argv[2] || 'http://127.0.0.1:19743/';

(async()=>{
  const b = await chromium.launch({channel:'chrome'});
  try {
    for (const [width,lang] of [[320,'en'],[390,'ko'],[1440,'ko']]) {
      const p = await b.newPage({viewport:{width,height:830},isMobile:width<600,hasTouch:width<600});
      p.setDefaultTimeout(16000);
      const errors = [];
      p.on('pageerror',e=>errors.push(e.message));
      await p.goto(base+'?dev&lang='+lang);
      await p.waitForFunction(()=>window.PS);
      await p.evaluate(async()=>{
        window.pdf = await PS.sample.pdf(3,{name:'test.pdf'});
        window.img = await PS.sample.image(1200,800,{name:'photo.jpg'});
        PS.go('compress',[pdf]);
      });
      const original = p.locator('.original');
      await original.waitFor();
      assert.equal(await original.evaluate(el=>el.open),width>860);
      if (width<600) await p.click('.original summary');
      await p.waitForSelector('.original-stage canvas');
      assert.ok(await p.locator('.fi-thumb canvas').count());
      assert.ok(await p.locator('.original-stage canvas').evaluate(c=>c.width*c.height<=852000));
      await p.evaluate(()=>PS.go('compress',[pdf, new File([pdf],'second.pdf',{type:'application/pdf'})]));
      await p.waitForSelector('.input-size');
      assert.equal(await original.count(),0);
      assert.equal(await p.innerText('.file-total'),'2');
      await p.locator('.fileitem > .icon-btn').last().click();
      if (width<600) await p.click('.original summary');
      await p.waitForSelector('.original-stage canvas');
      await p.evaluate(()=>PS.go('merge',[pdf]));
      await p.waitForSelector('.input-hint');
      assert.match(await p.innerText('.input-hint'),lang==='en' ? /at least 2/ : /2개 이상/);
      await p.evaluate(()=>PS.go('image-resize',[img]));
      const caption = p.locator('.resize-sample span');
      await caption.waitFor();
      assert.match(await caption.innerText(), /1200 × 800 → 1200 × 800/);
      await p.locator('.work-options .form select').first().selectOption('profile');
      await p.waitForFunction(()=>document.querySelector('.resize-sample span')?.textContent.includes('400 × 400'));
      assert.deepEqual(await p.locator('.resize-sample canvas').evaluate(c=>[c.width,c.height]),[400,400]);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await p.click('.work-run .btn-primary');
      await p.waitForSelector('.result-item canvas');
      const size = await p.evaluate(async()=>{
        const {shelf}=await import('./js/core/shelf.js');
        const bitmap=await createImageBitmap(shelf.selection[0]);
        const size=[bitmap.width,bitmap.height];
        bitmap.close();
        return size;
      });
      assert.deepEqual(size,[400,400]);
      await p.click('.result-foot button');
      await p.waitForSelector('.resize-sample canvas');
      assert.match(await caption.innerText(),/400 × 400/);
      assert.deepEqual(errors,[]);
      console.log(lang,width,'source preview, list changes, live size, saved dimensions and back');
      await p.close();
    }
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
