const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const url=process.argv[2]||'http://127.0.0.1:19743/';
(async()=>{
  const b=await chromium.launch({channel:'chrome'});
  try{
    for(const [width,lang] of [[390,'ko'],[1366,'en']]){
      const p=await b.newPage({viewport:{width,height:835}});
      p.setDefaultTimeout(25000);
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      await p.goto(url+'?dev&lang='+lang);
      await p.waitForFunction(()=>window.PS);
      await p.evaluate(async()=>{
        const {HwpDocument}=await PS.lib.rhwp();
        const hw=HwpDocument.createEmpty();
        hw.createBlankDocument();
        hw.insertText(0,0,0,'알림장');
        const doc=new File([hw.exportHwpx()],'notice.hwpx');
        hw.free();
        const dt=new DataTransfer();
        for(const f of [doc,await PS.sample.pdf(2),await PS.sample.image(1800,1000)]) dt.items.add(f);
        document.querySelector('.studio-hero').dispatchEvent(new DragEvent('drop',{dataTransfer:dt}));
      });
      await p.click('.start-grid [data-tool=workflow]');
      await p.locator('.fileitem').nth(2).waitFor();
      const field=p.locator('.work-options input[type=number]:visible');
      assert.equal(await field.inputValue(),'5');
      await field.fill('0.1');
      const search=p.locator('.work-options .field-check:visible');
      assert.equal(await search.count(),1);
      assert.equal(await search.locator('input').isChecked(),false);
      await p.locator('.fi-move button').nth(1).click();
      assert.deepEqual(await p.locator('.fi-name').allTextContents(),['sample.pdf','notice.hwpx','sample.jpg']);
      await p.click('.work-run .btn-primary');
      await p.waitForSelector('.result-item');
      const info=await p.innerText('.result .note');
      console.log(lang,info,await p.innerText('.o-note'));
      assert.match(info,/전체 4쪽 · 글자 감지 2쪽|4 pages · Text on 2 pages/);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await p.click('.result-compare');
      await p.locator('.vc-stage canvas').nth(1).waitFor();
      await p.keyboard.press('Escape');
      const report=await p.evaluate(async()=>{
        const {shelf}=await import('./js/core/shelf.js');
        const file=shelf.selection[0];
        const [out]=await PS.inspect([{blob:file,name:file.name}]);
        const [custom]=await PS.run('workflow',[await PS.sample.pdf(2),await PS.sample.image()],{per:2});
        const [legacy]=await PS.inspect([custom]);
        const bad=new File(['invalid'],'broken.pdf',{type:'application/pdf'});
        let issue='';
        try{await PS.run('workflow',[await PS.sample.pdf(),bad],{product:'bounded'});}
        catch(e){issue=e.message}
        return [out.text1,out.sizes,legacy.pages,issue];
      });
      assert.match(report[0],/Page 1/);
      assert.match(report[1],/842x595$/);
      assert.equal(report[2],2);
      assert.match(report[3],/broken.pdf/);
      assert.deepEqual(errors,[]);
      await p.close();
    }
  }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
