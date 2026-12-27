const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const base=process.argv[2]||'http://127.0.0.1:19743/';
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try {
    for(const [width,lang] of [[320,'ko'],[390,'en'],[768,'ko'],[1366,'en']]){
      const p=await browser.newPage({viewport:{width,height:850}});
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      p.setDefaultTimeout(16000);
      await p.goto(base+'?dev&lang='+lang);
      await p.waitForFunction(()=>window.PS);
      await p.evaluate(async()=>{
        const pdf=await PS.sample.pdf(2);
        const a=await PS.sample.image(800,650,{name:'a.jpg'});
        const b=await PS.sample.image(600,800,{name:'b.jpg'});
        const files=[pdf,a,b,await PS.sample.pdf(1),a];
        PS.go('workflow',files,new Map([['workflow',{product:'bounded'}]]));
      });
      await p.click('.work-run .btn-primary');
      await p.click('.source-report summary');
      const rows=p.locator('.source-report li');
      assert.deepEqual(await rows.locator('span').allTextContents(),['sample.pdf','a.jpg','b.jpg','sample.pdf','a.jpg']);
      assert.match(await rows.first().innerText(),/1–2/);
      assert.match(await p.innerText('.source-report'),/3-4, 6/);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await rows.nth(2).locator('button').press('Enter');
      await p.waitForSelector('.vc-pages span');
      assert.equal(await p.innerText('.vc-pages span'),'4 / 6');
      await p.keyboard.press('Escape');
      await p.fill('.source-controls input','6');
      await p.press('.source-controls input','Enter');
      await p.waitForSelector('.vc-pages span');
      assert.equal(await p.innerText('.vc-pages span'),'6 / 6');
      await p.keyboard.press('Escape');
      await p.fill('.result-item .name-inp','report');
      await p.click('.source-ocr');
      await p.waitForSelector('.work-options input[type=text]');
      assert.equal(await p.inputValue('.work-options input[type=text]'),'3-4, 6');
      assert.equal(await p.innerText('.fi-name'),'report.pdf');
      assert.deepEqual(errors,[]);
      console.log(lang,width,'source order, keyboard comparison, rename and OCR ranges passed');
      await p.close();
    }
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
