const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const site=process.argv[2]||'http://127.0.0.1:19743/';
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try {
    for(const width of [1366,390]){
      const p=await browser.newPage({viewport:{width,height:820}});
      const errors=[];
      p.setDefaultTimeout(15000);
      p.on('pageerror',e=>errors.push(e.message));
      p.on('dialog',dialog=>dialog.accept());
      await p.goto(site+'?dev&lang=ko');
      await p.waitForFunction(()=>window.PS);
      const flip = async lang=>{
        if(!await p.locator('#language').isVisible()) await p.click('#toggle-rail');
        await p.selectOption('#language', lang);
        await p.waitForURL(url=>url.searchParams.get('lang')===lang);
        await p.waitForFunction(()=>window.PS);
        assert.equal(await p.evaluate(()=>document.documentElement.lang),lang);
      };
      await p.evaluate(async()=>{
        const dt=new DataTransfer();
        dt.items.add(await PS.sample.pdf(2,{name:'one.pdf'}));
        dt.items.add(await PS.sample.image(100,80,{name:'two.jpg'}));
        document.querySelector('.studio-hero').dispatchEvent(new DragEvent('drop',{dataTransfer:dt}));
      });
      await flip('en');
      await p.locator('.start-row').nth(1).waitFor();
      assert.deepEqual(await p.locator('.start-row span').allTextContents(),['one.pdf','two.jpg']);
      await p.click('.start-grid [data-tool=workflow]');
      const field=p.locator('.work-options input[type=number]:visible');
      await field.fill('1.275');
      await p.locator('.fi-move button').nth(1).click();
      await flip('ko');
      assert.equal(await field.inputValue(),'1.275');
      assert.deepEqual(await p.locator('.fi-name').allTextContents(),['two.jpg','one.pdf']);
      await p.click('.work-run .btn-primary');
      await p.waitForSelector('.result-item');
      await flip('en');
      await p.waitForSelector('.fileitem');
      const summary=await p.evaluate(async()=>{
        const {shelf}=await import('./js/core/shelf.js');
        const file=shelf.selection[0];
        const [report]=await PS.inspect([{blob:file,name:file.name}]);
        // Only the offline worker may control the page. The one-use file
        // transfer stays in its own empty scope and out of persistent caches.
        const registrations=await navigator.serviceWorker.getRegistrations();
        const language=registrations.find(r=>r.scope.endsWith('/js/core/_language/'));
        const cacheKeys=(await Promise.all((await caches.keys()).map(async k=>(await (await caches.open(k)).keys()).map(r=>r.url)))).flat();
        return [shelf.rows.map(r=>[r.file.name,r.selected,r.result]),report.pages,
          JSON.stringify(sessionStorage).includes('one.pdf'),navigator.serviceWorker.controller?.scriptURL,
          language?.active?.scriptURL,cacheKeys.some(url=>url.includes('one.pdf')|| url.includes('two.jpg'))];
      });
      assert.equal(summary[0].length,3);
      assert.deepEqual(summary[0].map(row=>row.slice(1)),[[false,false],[false,false],[true,true]]);
      assert.deepEqual(summary.slice(1),[3,false,new URL('sw.js',site).href,new URL('js/core/language-worker.js',site).href,false]);
      await p.reload();
      await p.waitForFunction(()=>window.PS);
      assert.equal(await p.evaluate(async()=>(await import('./js/core/shelf.js')).shelf.size),0);
      await p.goto(site+'?dev&lang=en#/');
      await p.waitForFunction(()=>window.PS);
      await p.evaluate(async()=>{
        Object.defineProperty(navigator,'serviceWorker',{value:undefined});
        const dt=new DataTransfer();
        dt.items.add(await PS.sample.pdf(1));
        document.querySelector('.studio-hero').dispatchEvent(new DragEvent('drop',{dataTransfer:dt}));
      });
      if(!await p.locator('#language').isVisible()) await p.click('#toggle-rail');
      await p.selectOption('#language', 'ko');
      await p.waitForSelector('.toast.warn');
      assert.equal(await p.locator('.start-row').count(),1);
      assert.equal(await p.evaluate(()=>document.documentElement.lang),'en');
      assert.equal(await p.inputValue('#language'),'en');
      assert.deepEqual(errors,[]);
      console.log(width,'KO → EN → KO → EN, order, options, selected results, bytes and reload passed');
      await p.close();
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
