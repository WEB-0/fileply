// 390px mobile emulation. CDP heap counters exclude GPU memory and device storage.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({channel:'chrome',args:['--enable-precise-memory-info']});
 try {
 const p=await b.newPage({viewport:{width:390,height:844},isMobile:true,deviceScaleFactor:2});
 p.setDefaultTimeout(20000);
 await p.goto((process.argv[2]||'http://127.0.0.1:19743/')+'?dev&lang=ko');
 await p.waitForFunction(()=>window.PS);
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 const client=await p.context().newCDPSession(p);
 await p.evaluate(async()=>{
   const {HwpDocument}=await PS.lib.rhwp();
   const doc=HwpDocument.createEmpty();
   doc.createBlankDocument();
   const line='한글 품질 점검 예시 문서 '.repeat(34);
   for(let i=0;i<24;i++){
     if(i)doc.insertPageBreak(0,i-1,line.length);
     doc.insertText(0,i,0,line);
   }
   const file=new File([doc.exportHwpx()],'미리보기.hwpx');
   doc.free();

   const urls=new Map(),create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);
   URL.createObjectURL=blob=>{const u=create(blob);if(blob.type==='image/svg+xml')urls.set(u,blob.size);return u};
   URL.revokeObjectURL=u=>{urls.delete(u);return revoke(u)};
   window.metrics=()=>({svgCount:urls.size,svgBytes:[...urls.values()].reduce((s,v)=>s+v,0),previews:document.querySelectorAll('.cv-page-in img,.cv-page-in canvas').length});
   window.start=performance.now();
   PS.go('hwp-to-pdf',[file]);
 });
 await p.waitForSelector('.cv-page-in img,.cv-page-in canvas');
 const n=await p.locator('.cv-page').count();
 console.log('pages',n, 'first ms', Math.round(await p.evaluate(()=>performance.now()-start)));
 assert.equal(n,24);
 for(let i=0;i<n;i++){
   await p.locator('.cv-page').nth(i).evaluate(cell=>cell.parentElement.scrollTop=cell.offsetTop-cell.parentElement.firstElementChild.offsetTop);
   await p.locator('.cv-page').nth(i).locator('img,canvas').first().waitFor();
   await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 }
 await p.waitForTimeout(200);
 const elapsed=await p.evaluate(()=>Math.round(performance.now()-start));
 await client.send('HeapProfiler.collectGarbage');
 console.log('elapsed ms',elapsed,await p.evaluate(()=>metrics()),await client.send('Runtime.getHeapUsage'));
 const metrics=await p.evaluate(()=>window.metrics());
 assert.ok(metrics.previews>0 && metrics.previews<=5);
 assert.equal(metrics.svgCount,0);
 await p.evaluate(()=>{
   window.lastPreview=document.querySelector('.cv-page:last-child canvas');
   document.querySelector('.cv-pages').scrollTop=0;
 });
 await p.waitForSelector('.cv-page:first-child canvas');
 assert.equal(await p.evaluate(()=>window.lastPreview.width),0);
 const range=p.locator('.work-side input[type=text]').first();
 await range.fill('1-12');
 await p.click('.work-side .btn-primary');
 await p.click('.stop-task');
 await p.waitForSelector('.cover',{state:'detached'});
 assert.equal(await p.locator('.result-item').count(),0);
 assert.equal(await range.inputValue(),'1-12');
 await range.fill('1-2');
 await p.click('.work-side .btn-primary');
 await p.waitForSelector('.result-item');
 assert.equal(await p.evaluate(async()=>{
   const {shelf}=await import('./js/core/shelf.js');
   const {openDoc}=await import('./js/core/pdf.js');
   const doc=await openDoc(shelf.selection[0]);
   try { return doc.numPages; } finally { await doc.destroy(); }
 }),2);
 await p.click('.result-foot button:first-child');
 await p.waitForSelector('.cv-page-in canvas');
 await p.evaluate(()=>{window.current=document.querySelector('.cv-page-in canvas')});
 await p.click('.cv-filebar button');
 await p.waitForSelector('.dropzone');
 assert.equal(await p.evaluate(()=>window.current.width),0);
 assert.deepEqual(errors,[]);
 console.log('Eviction, cancellation, two-page retry, back and release passed');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
