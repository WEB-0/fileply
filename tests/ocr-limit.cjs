// Uses the app's normal OCR engine and an in-memory scan, including first-run downloads.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const base=process.argv[2] || 'http://127.0.0.1:19743/';
(async()=>{
  const b=await chromium.launch({channel:'chrome'});
  try {
    for(const [width,lang,fit] of [[390,'ko',false],[1366,'en',true]]){
      const p=await b.newPage({viewport:{width,height:830}});
      p.setDefaultTimeout(45000);
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      await p.goto(base+'?dev&lang='+lang);
      await p.waitForFunction(()=>window.PS);
      const mb=await p.evaluate(async fit=>{
        const {newPdf,savePdf}=await import('./js/core/pdf.js');
        const pdf=await newPdf();
        const canvas=document.createElement('canvas');
        canvas.width=1160; canvas.height=360;
        const g=canvas.getContext('2d');
        g.fillStyle='white'; g.fillRect(0,0,1160,360);
        g.fillStyle='black'; g.font='bold 66px sans-serif';
        g.fillText('FILEPLY SCAN 2026',90,121);
        g.fillText('서울 한글 문서',90,246);
        const blob=await new Promise(r=>canvas.toBlob(r));
        const image=await pdf.embedPng(await blob.arrayBuffer());
        pdf.addPage([580,180]).drawImage(image,{x:0,y:0,width:580,height:180});
        const scan=new File([await savePdf(pdf)],'Scan.pdf',{type:'application/pdf'});
        const limitMB=fit?5:Math.ceil(scan.size/1000)/1000;
        PS.go('workflow',[scan],new Map([['workflow',{product:'bounded',limitMB}]]));
        return limitMB;
      },fit);
      await p.click('.work-run .btn-primary');
      await p.click('.source-report summary');
      assert.equal(await p.locator('.ok-mark').count(),1);
      await p.click('.source-ocr');
      await p.waitForSelector('.work-options input[type=text]');
      assert.ok((await p.innerText('.work-options')).includes(String(mb)));
      await p.click('.work-run .btn-primary');
      await p.waitForSelector('.result-item');
      const details=await p.evaluate(async()=>{
        const {shelf}=await import('./js/core/shelf.js');
        const file=shelf.selection[0];
        const {openDoc,pageText}=await import('./js/core/pdf.js');
        const doc=await openDoc(file);
        try {return [file.size,await pageText(doc,1)];}finally{await doc.destroy();}
      });
      assert.match(details[1],/한글/);
      assert.equal(details[0]<=mb*1000000,fit);
      assert.ok((await p.innerText('.o-note')).includes(mb+' MB'));
      assert.equal(await p.locator('.ok-mark').count(),fit?1:0);
      assert.equal(await p.locator('.fit-again').count(),fit?0:1);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(!fit){
        await p.click('.fit-again');
        await p.waitForURL(url=>url.hash==='#/compress');
        assert.equal(Number(await p.inputValue('.work-options input[type=number]:visible')),mb);
        await p.click('.work-run .btn-primary');
        await p.waitForSelector('.result-item');
        assert.match(await p.evaluate(async()=>{
          const {shelf}=await import('./js/core/shelf.js');
          const {openDoc,pageText}=await import('./js/core/pdf.js');
          const doc=await openDoc(shelf.selection[0]);
          try{return await pageText(doc,1);}finally{await doc.destroy();}
        }),/한글/);
      }
      assert.deepEqual(errors,[]);
      console.log(lang,'OCR output',details[0],'bytes, target',mb,'MB, fits',fit);
      await p.close();
    }
  } finally {await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
