const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const base=process.argv[2] || 'http://127.0.0.1:19743/';
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try {
    for (const [width,lang] of [[320,'ko'],[1366,'en']]) {
      const page=await browser.newPage({viewport:{width,height:810}});
      page.setDefaultTimeout(20000);
      await page.goto(base+'?dev&lang='+lang);
      await page.waitForFunction(()=>window.PS);
      const report=await page.evaluate(async()=>{
        const text=await PS.sample.pdf(2);
        const photo=await PS.sample.image(2400,1600);
        const [merged]=await PS.run('merge',[text,photo]);
        const doc=new File([merged.blob],'mixed.pdf',{type:'application/pdf'});
        const [out,untouched]=await PS.run('compress',[doc,text],{mode:'target',limitMB:0.06,method:'raster'});
        const [info]=await PS.inspect([out]);
        PS.go('compress',[doc]);
        return {before:doc.size,after:out.blob.size,fit:!out.overLimit,kept:untouched.blob===text,
          pages:info.pages,text:info.text1};
      });
      console.log(lang,report);
      assert.ok(report.before>60000 && report.after<=60000 && report.fit && report.kept);
      assert.equal(report.pages,3);
      assert.match(report.text,/Page 1/);
      await page.locator('.work-options .seg-b').nth(1).click();
      const field=page.locator('.work-options input[type=number]:visible');
      await field.fill('');
      await page.click('.work-run .btn-primary');
      assert.ok(await field.isVisible());
      await field.fill('0.001');
      await page.click('.work-run .btn-primary');
      await page.waitForSelector('.result-item');
      assert.match(await page.locator('.result-head').innerText(),/초과|Over the size limit/);
      assert.equal(await page.locator('.ok-mark').count(),0);
      assert.match(await page.locator('.o-note').innerText(),/초과|Over by/);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
