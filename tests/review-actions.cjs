const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const url=process.argv[2] || 'http://127.0.0.1:19743/';
(async()=>{
  const b=await chromium.launch({channel:'chrome'});
  try {
    const p=await b.newPage();
    p.setDefaultTimeout(15000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    for(const [width,lang] of [[320,'ko'],[1366,'en']]) {
      await p.setViewportSize({width,height:840});
      const open=async()=>{
        await p.goto(url+'?dev&lang='+lang);
        await p.waitForFunction(()=>window.PS);
        await p.evaluate(async()=>{
          const doc=await PS.pdf.newPdf();
          for (const text of ['Front','room@example.test','','','010-0000-0000','Back']) {
            const page=doc.addPage([390,520]);
            if(text) page.drawText(text,{x:30,y:250,size:18});
          }
          PS.go('share-check',[new File([await PS.pdf.savePdf(doc)],'test.pdf',{type:'application/pdf'})]);
        });
        await p.click('.review-copy .btn-primary');
        await p.click('.review-inline summary');
        await p.click('.text-review button');
        await p.waitForSelector('.text-findings dd');
        await p.fill('.name-inp','edited');
      };
      const fits=async()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await open();
      await fits();
      await p.locator('.text-findings button').first().click();
      await p.waitForSelector('.review-pages button:enabled');
      const state=()=>p.locator('.ed-rd').evaluate(el=>{
        const {file,pageNo,boxes}=el._redact.st;
        return [file.name,pageNo,boxes.map(l=>l.length)];
      });
      assert.deepEqual(await state(),['edited.pdf',2,[0,0,0,0,0,0]]);
      await fits();
      await p.click('.review-pages button');
      await p.waitForSelector('.box-layer>*');
      assert.deepEqual(await state(),['edited.pdf',2,[0,1,0,0,0,0]]);
      await p.selectOption('.review-pages select','5');
      await p.click('.review-pages button:enabled');
      await p.waitForSelector('.box-layer>*');
      assert.deepEqual(await state(),['edited.pdf',5,[0,1,0,0,1,0]]);
      await p.click('.ed-rd .work-side .btn-primary');
      await p.waitForSelector('.result-item');
      const texts=await p.evaluate(async()=>{
        const {shelf}=await import('./js/core/shelf.js');
        const doc=await PS.pdf.openDoc(shelf.selection[0]);
        try {return await Promise.all([1,2,5,6].map(n=>PS.pdf.pageText(doc,n)));}
        finally {await doc.destroy();}
      });
      assert.deepEqual(texts,['Front','','','Back']);
      await open();
      await p.locator('.text-findings button').last().click();
      await p.waitForURL(u=>u.hash==='#/ocr');
      assert.equal(await p.inputValue('.work-options input[type=text]'),'3-4');
      assert.equal(await p.locator('.result-item').count(),0);
    }
    assert.deepEqual(errors,[]);
    console.log('Review hands off the renamed file, flagged pages and OCR ranges without auto-applying changes');
  } finally {await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
