const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const site=process.argv[2]||'http://127.0.0.1:19743/';
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const [lang,width] of [['ko',320],['en',1366]]){
      const p=await browser.newPage({viewport:{width,height:840}});
      p.setDefaultTimeout(20000);
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      const start=async id=>{
        await p.goto(site+'?dev&lang='+lang);
        await p.waitForFunction(()=>window.PS);
        await p.evaluate(async id=>{
          const files=[];
          for(let i=0;i<10;i++) files.push(i===4 ? new File(['bad'],'broken.jpg',{type:'image/jpeg'})
            : await PS.sample.image(120,90,{name:i+'.jpg'}));
          PS.go(id,files);
        },id);
      };
      const replace=async selector=>p.evaluate(async selector=>{
        const input=document.querySelector(selector),dt=new DataTransfer();
        dt.items.add(await PS.sample.image(300,200,{name:'new.jpg'}));
        input.files=dt.files;
        input.dispatchEvent(new Event('change'));
      },selector);
      const keep=()=>p.evaluate(async()=>{
        const {shelf}=await import('./js/core/shelf.js');
        window.firstPass=shelf.selection;
        return firstPass.length;
      });
      const verify=async()=>{
        await p.locator('.result-item').nth(9).waitFor();
        assert.match(await p.locator('.name-inp').nth(4).inputValue(),/^new/);
        const counts=await p.evaluate(async()=>{
          const {shelf}=await import('./js/core/shelf.js');
          return [shelf.rows.filter(r=>r.result).length,firstPass.filter(f=>shelf.selection.includes(f)).length];
        });
        assert.deepEqual(counts,[10,9]);
      };
      await start('batch-convert');
      await p.selectOption('.bc-all','png');
      await p.click('.bc-run');
      await p.waitForSelector('.bc-replace:visible');
      await p.click('.bc-output');
      await p.waitForSelector('.result-item');
      assert.equal(await keep(),9);
      await p.locator('.result-foot button').first().click();
      await replace('.bc-row[data-state=error] .bc-replacement');
      assert.equal(await p.locator('.bc-format').nth(4).inputValue(),'png');
      await p.click('.bc-run');
      await verify();
      await start('image-compress');
      await p.click('.work-run .btn-primary');
      await p.waitForSelector('.retry-item');
      assert.equal(await p.locator('.retry-item').count(),1);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await p.click('.retry-results');
      assert.equal(await keep(),9);
      await p.locator('.result-foot button').first().click();
      await replace('.retry-item input');
      await p.click('.retry-run');
      await verify();
      assert.deepEqual(errors,[]);
      console.log(lang,'mixed and image batch: 9/10, replace #5, only #5 processed, 10 results');
      await p.close();
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
