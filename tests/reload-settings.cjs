const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const site=process.argv[2]||'http://127.0.0.1:19743/';
(async()=>{
  const b=await chromium.launch({channel:'chrome'});
  try{
    for(const [lang,width] of [['ko',320],['en',1366]]) {
      const p=await b.newPage({viewport:{width,height:800}});
      p.setDefaultTimeout(14000);
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      const open=async id=>{
        await p.goto(site+'?dev&lang='+lang+'#/'+id);
        await p.waitForSelector('.dropzone');
        await p.waitForFunction(()=>window.PS);
      };
      const drop=async()=>p.evaluate(async()=>{
        const dt=new DataTransfer();
        dt.items.add(await PS.sample.pdf(3,{name:'private-source.pdf'}));
        document.querySelector('.dropzone').dispatchEvent(new DragEvent('drop',{dataTransfer:dt}));
      });
      const reload=async()=>{
        await p.reload();
        await p.waitForSelector('.recovery-banner');
        await p.waitForFunction(()=>window.PS);
        assert.equal(await p.locator('.fileitem,.bc-row').count(),0);
        assert.equal(await p.evaluate(async()=>(await import('./js/core/shelf.js')).shelf.size),0);
        assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      };
      await open('compress');
      await drop();
      await p.locator('.work-options .seg-b').nth(1).click();
      const field = p.locator('.work-options input[type=number]:visible');
      await field.fill('2.175');
      await reload();
      await drop();
      assert.equal(await field.inputValue(),'2.175');
      await reload();
      await p.click('.recovery-banner button');
      await drop();
      assert.equal(await field.count(),0);
      await open('batch-convert');
      await drop();
      await p.selectOption('.bc-format','png');
      await p.fill('.bc-range','1-2');
      await p.selectOption('.bc-dpi','200');
      await p.click('.bc-budgets summary');
      await p.fill('.bc-limit','1.2');
      await p.fill('.bc-zip','2.5');
      const snapshot=await p.evaluate(()=>{
        window.dispatchEvent(new PageTransitionEvent('pagehide'));
        return sessionStorage.getItem('fileply:reload:1');
      });
      assert.ok(snapshot && !/private|1-2|fileName|pages/.test(snapshot));
      await reload();
      await drop();
      for(const [selector,value] of Object.entries({'.bc-format':'png','.bc-range':'','.bc-dpi':'200','.bc-limit':'1.2','.bc-zip':'2.5'}))
        assert.equal(await p.inputValue(selector),value);
      assert.deepEqual(errors,[]);
      console.log(lang,'reload with reselect, reset to defaults and safe batch settings passed');
      await p.close();
    }
  }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
