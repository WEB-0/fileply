const assert = require('node:assert/strict');
const {chromium, devices} = require('playwright-core');
const url = process.argv[2] || 'http://127.0.0.1:19743/';
(async()=>{
  const b = await chromium.launch({channel:'chrome'});
  try {
    for (const [width,lang] of [[320,'en'],[390,'ko']]) {
      const p = await b.newPage({...devices['Pixel 7'],viewport:{width,height:740},deviceScaleFactor:1});
      p.setDefaultTimeout(18000);
      const errors = [];
      p.on('pageerror',e=>errors.push(e.message));
      await p.addInitScript(()=>{
        window.calls = [];
        window.mode = 'success';
        Object.defineProperties(navigator,{
          canShare:{value:({files})=>mode !== 'unsupported' && files.length===1 && files[0].type==='application/pdf'},
          share:{value:async ({files})=>{
            const [f] = files;
            calls.push([files.length,f.name,f.type,f.size>0,navigator.userActivation.isActive]);
            if (mode !== 'success') throw new DOMException('test',mode);
          }},
        });
      });
      await p.goto(url+'?dev&lang='+lang);
      await p.waitForFunction(()=>window.PS);
      const merge = async()=>{
        await p.evaluate(async()=>PS.go('merge',[await PS.sample.pdf(1),await PS.sample.pdf(2)]));
        await p.tap('.work-side .btn-primary');
        await p.waitForSelector('.result-buttons .btn-primary');
      };
      await merge();
      const share = p.locator('.result-share');
      const download = p.locator('.result-buttons .btn-primary');
      const names = await p.locator('.name-inp').count();
      assert.equal(names,1);
      await p.fill('.name-inp','편집본.pdf');
      assert.deepEqual(await p.evaluate(()=>calls),[]);
      assert.equal((await share.boundingBox()).y,(await download.boundingBox()).y);
      await share.tap();
      assert.deepEqual(await p.evaluate(()=>calls),[[1,'편집본.pdf','application/pdf',true,true]]);
      await p.evaluate(()=>{mode='AbortError';});
      await share.tap();
      assert.ok(await share.isEnabled());
      assert.equal(await p.locator('.toast.warn').count(),0);
      await p.evaluate(()=>{mode='NotAllowedError';});
      await share.tap();
      await p.waitForSelector('.toast.warn');
      const saved = p.waitForEvent('download');
      await download.tap();
      assert.equal((await saved).suggestedFilename(),'편집본.pdf');
      await p.evaluate(()=>{mode='unsupported';});
      await merge();
      assert.equal(await share.count(),0);
      assert.equal(await p.evaluate(()=>calls.length),3);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
      assert.deepEqual(errors,[]);
      console.log(lang,width,'file sharing, rename, cancellation, failure, download and unsupported files passed');
      await p.close();
    }
  } finally {await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
