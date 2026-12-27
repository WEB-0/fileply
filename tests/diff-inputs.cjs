const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const base=process.argv[2]||'http://127.0.0.1:19743/';
(async()=>{
  const b=await chromium.launch({channel:'chrome'});
  try{
    for(const [lang,width] of [['ko',320],['en',1366]]){
      const p=await b.newPage({viewport:{width,height:810}});
      p.setDefaultTimeout(18000);
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      await p.goto(base+'?dev&lang='+lang);
      await p.waitForFunction(()=>window.PS);
      await p.evaluate(()=>PS.go('file-diff',['before','after'].map(s=>new File([s],s+'.txt',{type:'text/plain'}))));
      await p.waitForSelector('.diff-switch');
      const run=()=>p.locator('.tool-body .btn-primary').first().click();
      await run();
      await p.waitForSelector('.tool-body pre');
      const patch=()=>p.innerText('.tool-body pre');
      assert.match(await patch(),/after/);
      const second=p.locator('.diff-switch').last();
      await second.click();
      assert.equal(await p.locator('.tool-body pre').count(),0);
      const text=p.locator('.tool-body textarea').last();
      assert.ok(await text.evaluate(el=>el===document.activeElement));
      await text.fill('revised');
      await run();
      await p.waitForSelector('.tool-body pre');
      assert.match(await patch(),/revised/);
      assert.doesNotMatch(await patch(),/after/);
      await text.fill('another');
      assert.equal(await p.locator('.tool-body pre').count(),0);
      await second.click();
      await run();
      await p.waitForSelector('.tool-body pre');
      assert.match(await patch(),/after/);
      await second.click();
      assert.equal(await text.inputValue(),'another');
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.deepEqual(errors,[]);
      console.log(lang,'independent file and pasted text selection, stale report clearing and restoration passed');
      await p.close();
    }
  }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
