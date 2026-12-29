const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const base=process.argv[2]||'http://127.0.0.1:19743/';
(async()=>{
  const b=await chromium.launch({channel:process.argv[3] || 'chrome'});
  try {
    for(const [lang,width] of [['ko',320],['en',1366]]){
      const p=await b.newPage({viewport:{width,height:800}});
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      p.setDefaultTimeout(20000);
      await p.goto(base+'?dev&lang='+lang);
      await p.waitForFunction(()=>window.PS);
      await p.evaluate(async()=>{
        PS.go('image-convert',await Promise.all(['010-0000-0000.jpg','old.jpg','img.jpg'].map(name=>PS.sample.image(160,180,{name}))));
      });
      await p.locator('.work-options .form select').first().selectOption('png');
      await p.click('.work-run .btn-primary');
      await p.waitForSelector('.zip-names');
      assert.doesNotMatch(await p.innerText('.zip-names summary'),/010/);
      const first=p.locator('.name-inp').first();
      await first.fill('manual.png');
      await p.click('.zip-names summary');
      await p.fill('.zip-name','reader@example.test');
      assert.ok(await p.innerText('.zip-name-warning'));
      await p.fill('.zip-name','서울/2026.zip');
      await p.click('.number-names');
      assert.equal(await first.inputValue(),'서울_2026-01');
      await p.click('.undo-names');
      assert.equal(await first.inputValue(),'manual.png');
      await p.click('.number-names');
      const expected=['서울_2026-01.png','서울_2026-02.png','서울_2026-03.png'];
      assert.deepEqual(await p.evaluate(async()=> (await import('./js/core/shelf.js')).shelf.selection.map(f=>f.name)),expected);
      assert.deepEqual(await p.locator('.next select option').allTextContents().then(o=>o.slice(1)),expected);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      const event=p.waitForEvent('download');
      await p.click('.result-all > button');
      const file=await event;
      assert.equal(file.suggestedFilename(),'서울_2026.zip');
      const bytes=await fs.readFile(await file.path());
      assert.deepEqual(await p.evaluate(async data=>{
        const zip=await (await PS.lib.jszip()).loadAsync(new Uint8Array(data),{checkCRC32:true});
        return Object.keys(zip.files);
      },[...bytes]),expected);
      assert.deepEqual(errors,[]);
      console.log(lang,width,'ZIP download, names, undo, work files and exact archive entries passed');
      await p.close();
    }
  }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
