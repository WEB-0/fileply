const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const base=process.argv[2]||'http://127.0.0.1:19743/';
(async()=>{
  const b=await chromium.launch({channel:'chrome'});
  try{
    for(const [lang,width] of [['ko',320],['en',1366]]){
      const p=await b.newPage({viewport:{width,height:840}});
      p.setDefaultTimeout(12000);
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      async function start(types){
        await p.goto(base+'?dev&lang='+lang);
        await p.waitForFunction(()=>window.PS);
        if(types) await p.evaluate(async types=>{
          const dt=new DataTransfer();
          for(const kind of types) dt.items.add(kind==='p' ? await PS.sample.pdf(1) : await PS.sample.image());
          document.querySelector('.studio-hero').dispatchEvent(new DragEvent('drop',{dataTransfer:dt}));
        },types);
      }
      const search=p.locator('.search-inp');
      const field=p.locator('.work-options input[type=number]:visible');
      const fit=async()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await start();
      await search.fill(lang==='ko'?'사진 357KB':'photo 357 KB');
      await search.press('Enter');
      await p.locator('.dropzone:visible').first().waitFor();
      await p.locator('.dropzone input[type=file]').first().setInputFiles({
        name:'sample.jpg',mimeType:'image/jpeg',buffer:Buffer.from(await p.evaluate(async()=>Array.from(new Uint8Array(await (await PS.sample.image()).arrayBuffer()))))});
      assert.equal(await field.inputValue(),'357');
      await start('pi');
      await search.fill(lang==='ko'?'하나로 합치기':'merge two files');
      assert.equal(await p.locator('.choice-links a').first().getAttribute('href'),'#/merge');
      await search.fill(lang==='ko'?'2.5MB 이하':'under 2.5 MB');
      assert.equal(await p.locator('.goal-subsets button').count(),2);
      if(process.env.SEARCH_SHOTS) await p.screenshot({path:process.env.SEARCH_SHOTS+lang+'.png'});
      await fit();
      await search.press('Enter');
      assert.equal(await field.inputValue(),'2.5');
      assert.deepEqual(await p.locator('.fi-name').allTextContents(),['sample.pdf','sample.jpg']);
      await start('pp');
      await search.fill('5MB');
      assert.equal(await p.locator('.choice-links a').count(),2);
      await p.locator('.choice-links [href="#/compress"]').click();
      assert.equal(await field.inputValue(),'5');
      assert.equal(await p.locator('.fileitem').count(),2);
      await start('pi');
      await search.fill(lang==='ko'?'사진 500KB':'image 500 KB');
      await search.press('Enter');
      assert.equal(await p.locator('.start-row').count(),2);
      await p.click('.goal-subsets button');
      assert.equal(await field.inputValue(),'500');
      assert.deepEqual(await p.locator('.fi-name').allTextContents(),['sample.jpg']);
      assert.deepEqual(errors,[]);
      console.log(lang,width,'search first, mixed, per-file, explicit subsets passed');
      await p.close();
    }
  }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
