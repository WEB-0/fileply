const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const base=process.argv[2]||'http://127.0.0.1:19743/';
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const [lang,width] of [['ko',320],['en',1366]]){
      const p=await browser.newPage({viewport:{width,height:820}});
      p.setDefaultTimeout(18000);
      await p.goto(base+'?dev&lang='+lang);
      await p.waitForFunction(()=>window.PS);
      await p.evaluate(async()=>{
        const files=[];
        for(let i=0;i<4;i++) files.push(await PS.sample.image(1200,900,{name:'동일.jpg'}));
        PS.go('batch-convert',files);
      });
      await p.selectOption('.bc-all','jpg');
      await p.click('.bc-budgets summary');
      const states=p.locator('.bc-state');
      const originals=await states.allTextContents();
      assert.equal(originals.length,4);
      await p.fill('.bc-limit','0.3');
      assert.deepEqual(await states.allTextContents(),originals);
      await p.fill('.bc-limit','0.02');
      const pending=Array(4).fill(lang==='ko'?'압축 예정':'Will compress');
      assert.deepEqual(await states.allTextContents(),pending);
      await p.fill('.bc-limit','');
      assert.deepEqual(await states.allTextContents(),originals);
      await p.fill('.bc-limit','0.02');
      assert.deepEqual(await states.allTextContents(),pending);
      await p.fill('.bc-zip','0.023');
      await p.click('.bc-run');
      await p.waitForSelector('.result-item');
      assert.equal(await p.inputValue('.zip-limit'),'0.023');
      assert.ok(await p.evaluate(async()=>{
        const {shelf}=await import('./js/core/shelf.js');
        return shelf.selection.length===4 && shelf.selection.every(file=>file.size<=20000);
      }));
      await p.click('.result-all > button');
      await p.waitForSelector('.zip-parts button');
      assert.equal(await p.locator('.zip-parts button').count(),4);
      await p.locator('.name-inp').first().fill('changed');
      assert.equal(await p.locator('.zip-parts button').count(),0);
      await p.click('.result-all > button');
      await p.waitForSelector('.zip-parts button');
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      const items=await p.evaluate(async()=>{
        const JSZip=await PS.lib.jszip();
        const {splitArchives}=await import('./js/core/zip-controls.js');
        const {shelf}=await import('./js/core/shelf.js');
        const items=shelf.selection.map(file=>({blob:file,name:file.name}));
        const groups=await splitArchives(items,23000);
        const names=[];
        for(const part of groups){
          if(part.blob.size>23000)throw Error('too large');
          const zip=await JSZip.loadAsync(await part.blob.arrayBuffer(),{checkCRC32:true});
          names.push(...Object.keys(zip.files));
        }
        return [names,items.map(item=>item.name)];
      });
      assert.deepEqual(items[0],items[1]);
      assert.equal(items[0][0],'changed.jpg');
      await p.fill('.zip-limit','0.001');
      await p.click('.result-all > button');
      await p.waitForSelector('.zip-parts .warn');
      assert.equal(await p.locator('.zip-parts .warn').count(),4);
      assert.equal(await p.locator('.zip-parts button').count(),0);
      console.log(lang,'file targets, 4 ZIPs reopened, unique names, rename reset, oversized items passed');
      await p.close();
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
