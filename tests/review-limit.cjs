const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const url=process.argv[2] || 'http://127.0.0.1:19743/';
(async()=>{
  const b=await chromium.launch({channel:'chrome'});
  try {
    const p=await b.newPage();
    p.setDefaultTimeout(20000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    for(const [width,lang,mb] of [[390,'ko',0.004],[1366,'en',5]]) {
      await p.setViewportSize({width,height:840});
      await p.goto(url+'?dev&lang='+lang);
      await p.waitForFunction(()=>window.PS);
      await p.evaluate(async limitMB=>{
        const doc=await PS.pdf.newPdf();
        doc.addPage([410,530]).drawText('Page one',{x:36,y:240});
        doc.addPage([410,530]).drawText('reader@example.test',{x:36,y:240});
        const source=new File([await PS.pdf.savePdf(doc)],'source.pdf',{type:'application/pdf'});
        PS.go('workflow',[source],new Map([['workflow',{product:'bounded',limitMB}]]));
      },mb);
      await p.click('.work-run .btn-primary');
      await p.waitForSelector('.source-report');
      assert.equal(await p.locator('.ok-mark').count(),1);
      await p.click('.review-inline:not(.source-report) summary');
      await p.click('.review-copy .btn-primary');
      await p.waitForSelector('.source-report',{state:'detached'});
      assert.ok((await p.innerText('.o-note')).includes(mb+' MB'));
      await p.click('.review-inline summary');
      await p.click('.text-review button');
      await p.click('.text-findings button');
      await p.click('.review-pages button:enabled');
      await p.waitForSelector('.box-layer>*');
      await p.click('.ed-rd .work-side .btn-primary');
      await p.waitForSelector('.result-item');
      const over=width===390;
      const size=await p.evaluate(async()=>(await import('./js/core/shelf.js')).shelf.selection[0].size);
      assert.equal(size>mb*1000000,over);
      assert.equal(await p.locator('.ok-mark').count(),over?0:1);
      assert.equal(await p.locator('.fit-again').count(),over?1:0);
      assert.ok((await p.innerText('.o-note')).includes(mb+' MB'));
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      console.log(width+'px · '+size+' bytes / '+mb+' MB');
      if(over) {
        await p.click('.fit-again');
        assert.equal(Number(await p.inputValue('.work-options input[type=number]:visible')),mb);
      }
      await p.evaluate(async()=>PS.go('share-check',[await PS.sample.pdf(3)]));
      await p.fill('.review-bar input','1');
      await p.click('.review-copy .btn-primary');
      await p.waitForSelector('.fit-again');
      assert.equal(await p.locator('.ok-mark').count(),0);
      assert.match(await p.innerText('.o-note'),/0\.001 MB/);
    }
    assert.deepEqual(errors,[]);
    console.log('Workflow, clean copy, redaction, compression and standalone review limits passed');
  } finally {await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
