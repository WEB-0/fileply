// node tests/combined-search.cjs http://127.0.0.1:19743/
const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
const url = process.argv[2] || 'http://127.0.0.1:19743/';
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try {
    for(const [lang,width] of [['ko',390],['en',1366]]){
      const p=await browser.newPage({viewport:{width,height:850}});
      p.setDefaultTimeout(20000);
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      await p.goto(url+'?dev&lang='+lang);
      await p.waitForFunction(()=>window.PS);
      const report=await p.evaluate(async()=>{
        const {samples,photo,makeFile}=await import('./tests/hwp-samples.js');
        const {HwpDocument}=await PS.lib.rhwp();
        const {openDoc,pageText}=await import('./js/core/pdf.js');
        const hw=(name,ext)=>makeFile(HwpDocument,samples.find(s=>s.name===name),ext);
        const files=[await PS.sample.pdf(1),hw('merged','hwp'),makeFile(HwpDocument,photo,'hwpx'),hw('foot','hwpx')];
        async function inspect(item){
          const doc=await openDoc(item.blob);
          try {
            const pages=[];
            for(let i=1;i<=doc.numPages;i++)pages.push((await pageText(doc,i)).replace(/\s/g,''));
            return [pages,item.imagePages];
          } finally { await doc.destroy(); }
        }
        const [duplex]=await PS.run('merge',files,{duplex:true,outline:true,searchable:true});
        const [bounded]=await PS.run('workflow',files,{product:'bounded',limitMB:0.05,searchable:true});
        const [plain]=await PS.run('merge',files.slice(0,2));
        PS.go('workflow',files.slice(0,2),new Map([['workflow',{product:'bounded'}]]));
        return [await inspect(duplex),await inspect(bounded),await inspect(plain)];
      });
      const table='위쪽아래왼쪽아래오른쪽', foot='본문한글참고문헌1)';
      assert.deepEqual(report[0][0].slice(1),['',table,'','','',foot]);
      assert.match(report[0][0][0],/Page1/);
      assert.deepEqual(report[0][1],[5]);
      assert.deepEqual(report[1][0].slice(1),[table,'',foot]);
      assert.deepEqual(report[1][1],[3]);
      assert.equal(report[2][0][1],'');
      const toggle=p.locator('.work-options .field-check:visible');
      await toggle.click();
      await p.click('.work-run .btn-primary');
      await p.waitForSelector('.result-item');
      assert.match(await p.locator('.result .note').first().innerText(),/글자 감지 2쪽|Text on 2 pages/);
      await p.click('.result-foot button:first-child');
      assert.equal(await toggle.locator('input').isChecked(),true);
      await p.locator('.fileitem').last().locator(':scope > button').last().click();
      assert.equal(await toggle.count(),0);
      assert.deepEqual(errors,[]);
      console.log(lang,'HWP + HWPX, duplex offsets, image fallback, compression and opt-in passed');
      await p.close();
    }
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
