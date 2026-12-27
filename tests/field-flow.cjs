const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const base=process.argv[2] || 'http://127.0.0.1:19743/';
(async()=>{
  const b=await chromium.launch({channel:'chrome'});
  try {
    for(const [lang,width] of [['ko',320],['en',1366]]) {
      const p=await b.newPage({viewport:{width,height:770}});
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      p.setDefaultTimeout(15000);
      await p.goto(base+'?dev&lang='+lang);
      await p.waitForFunction(()=>window.PS);
      await p.evaluate(async()=>PS.go('page-numbers',[await PS.sample.pdf(2)]));
      await p.waitForSelector('.posgrid');
      await p.locator('.pos-b').first().click();
      assert.equal(await p.locator('.pos-b[aria-pressed=true]').count(),1);
      assert.ok(await p.locator('.work-options .form :is(input,select,textarea)').evaluateAll(fields=>
        fields.every(f=>!!f.labels?.length || f.hasAttribute('aria-label'))));
      const start=p.locator('.work-options input[type=number]').first();
      for(const value of ['','10000','1.5']) {
        await start.fill(value);
        await p.click('.work-run .btn-primary');
        await p.waitForSelector('.field-issue:visible');
        assert.ok(await start.evaluate(el=>el===document.activeElement && el.getAttribute('aria-invalid')==='true'));
        assert.equal(await p.locator('.result').count(),0);
      }
      await start.fill('20');
      assert.equal(await p.locator('.field-issue:visible').count(),0);
      await p.click('.work-run .btn-primary');
      await p.waitForSelector('.result-item');
      await p.evaluate(async()=>PS.go('compress',[await PS.sample.pdf(1)]));
      await p.locator('.work-options .seg').first().locator('button').last().click();
      const limit=p.locator('.work-options input[type=number]:visible');
      await limit.fill('0.0001');
      await p.click('.preset-save');
      await p.waitForSelector('.field-issue:visible');
      assert.equal(await p.locator('.modal-box').count(),0);
      await p.locator('.work-options .seg').first().locator('button').first().click();
      assert.equal(await p.locator('.field-issue:visible').count(),0);
      await p.click('.work-run .btn-primary');
      await p.waitForSelector('.result-item');
      await p.evaluate(()=>PS.go('qr'));
      await p.fill('.vw-stage textarea:visible','https://example.org/');
      await p.waitForSelector('.vw-qr-stage canvas');
      const size=p.locator('.vw-stage input[type=number]:visible');
      assert.ok(await size.evaluate(el=>{
        el.value=''; el.dispatchEvent(new Event('input',{bubbles:true}));
        return document.querySelector('.vw-qr-btns .btn-primary').disabled;
      }));
      await p.waitForSelector('.vw-qr-empty');
      await size.fill('512');
      await p.waitForSelector('.vw-qr-stage canvas[width="512"]');
      assert.deepEqual(errors,[]);
      console.log(lang,width,'field labels, validation, correction, presets and hidden options passed');
      await p.close();
    }
  } finally {await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
