const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const base=process.argv[2]||'http://127.0.0.1:19743/';
(async()=>{
  const b=await chromium.launch({channel:'chrome'});
  try{
    for(const [id,lang,width] of [['image-convert','ko',320],['compress','en',1366]]){
      const p=await b.newPage({viewport:{width,height:770}});
      p.setDefaultTimeout(20000);
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      await p.goto(base+'?dev&lang='+lang);
      await p.waitForFunction(()=>window.PS);
      await p.evaluate(async id=>{
        const files=await Promise.all(Array.from({length:6},(_,i)=>id==='compress'?
          PS.sample.pdf(2,{name:i+'.pdf'}):PS.sample.image(500,300,{name:i+'.jpg'})));
        PS.go(id,files);
      },id);
      await p.waitForSelector('.work-run .btn-primary');
      if(id==='image-convert')await p.locator('.work-options .form select').first().selectOption('png');
      await p.evaluate(()=>{
        const observer=new MutationObserver(()=>{
          const msg=document.querySelector('.progress-msg');
          if(!msg?.textContent.startsWith('2 / 6'))return;
          observer.disconnect();
          document.querySelector('.stop-task').click();
        });
        observer.observe(document.querySelector('.simple'),{subtree:true,childList:true});
      });
      await p.click('.work-run .btn-primary');
      await p.click('.pending-files summary');
      assert.equal(await p.locator('.pending-files li').count(),4);
      assert.equal(await p.locator('.retry-item').count(),0);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await p.click('.retry-results');
      await p.locator('.result-item').nth(1).waitFor();
      await p.evaluate(async()=>{window.first=(await import('./js/core/shelf.js')).shelf.selection;});
      await p.click('.result-foot button:first-child');
      await p.click('.retry-run');
      await p.locator('.result-item').nth(5).waitFor();
      const details=await p.evaluate(async()=>{
        const {shelf}=await import('./js/core/shelf.js');
        return [shelf.rows.filter(r=>r.result).length,first.filter((file,i)=>shelf.selection[i]===file).length,
          shelf.selection.map(file=>file.name.slice(0,1)+'.'+file.name.split('.').pop())];
      });
      assert.deepEqual(details,[6,2,Array.from({length:6},(_,i)=>i+(id==='compress'?'.pdf':'.png'))]);
      assert.deepEqual(errors,[]);
      console.log(lang,id,'paused at 2/6, previewed results, resumed in order and reused both completed files');
      await p.close();
    }
  }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
