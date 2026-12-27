const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const base=process.argv[2] || 'http://127.0.0.1:19743/';
(async()=>{
  const b=await chromium.launch({channel:'chrome'});
  try {
    for(const [tool,lang,width] of [['merge','en',320],['workflow','ko',1366]]){
      const p=await b.newPage({viewport:{width,height:840}});
      p.setDefaultTimeout(18000);
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      await p.goto(base+'?dev&lang='+lang);
      await p.waitForFunction(()=>window.PS);
      const fix=await p.evaluate(async tool=>{
        const a=await PS.sample.pdf(1,{name:'same.pdf'});
        const bad=new File(['broken input'],tool==='merge'?'same.pdf':'broken.hwpx');
        const end=await PS.sample.pdf(1,{name:'end.pdf'});
        const replacement=await PS.sample.pdf(2);
        const {fileMeta}=await import('./js/core/ui.js');
        if(tool==='merge') await fileMeta(bad).ready;
        PS.go(tool,[a,bad,end],new Map([[tool,{product:'bounded',limitMB:2.75}]]));
        return [...new Uint8Array(await replacement.arrayBuffer())];
      },tool);
      const run=p.locator('.work-run .btn-primary');
      await run.click();
      await p.waitForSelector('.source-problem');
      assert.match(await p.innerText('.source-problem strong'),/^2 · /);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.equal(await p.locator('.result-item').count(),0);
      const [picker]=await Promise.all([p.waitForEvent('filechooser'),p.press('.replace-source','Enter')]);
      await picker.setFiles({name:'fixed.pdf',mimeType:'application/pdf',buffer:Buffer.from(fix)});
      const order=['same.pdf','fixed.pdf','end.pdf'];
      assert.deepEqual(await p.locator('.fi-name').allTextContents(),order);
      await p.evaluate(()=>{
        document.querySelector('.work-run .btn-primary').click();
        document.querySelector('.stop-task').click();
      });
      await run.waitFor();
      assert.equal(await p.locator('.result-item,.source-problem').count(),0);
      assert.deepEqual(await p.locator('.fi-name').allTextContents(),order);
      if(tool==='workflow')assert.equal(await p.inputValue('.work-options input[type=number]:visible'),'2.75');
      await run.click();
      await p.waitForSelector('.result-item');
      const pages=await p.evaluate(async()=>{
        const {shelf}=await import('./js/core/shelf.js');
        const doc=await PS.pdf.openDoc(shelf.selection[0]);
        try {
          const labels=[];
          for(let n=1;n<=doc.numPages;n++)labels.push((await PS.pdf.pageText(doc,n)).match(/Page (\d+)/)[1]);
          return labels;
        } finally { await doc.destroy(); }
      });
      assert.deepEqual(pages,['1','1','2','1']);
      assert.deepEqual(errors,[]);
      console.log(tool,lang,'replace in place, stop, retry with four pages in order passed');
      await p.close();
    }
  } finally {await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
