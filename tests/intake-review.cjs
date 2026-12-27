const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const base=process.argv[2]||'http://127.0.0.1:19743/';
(async()=>{
  const b=await chromium.launch({channel:'chrome'});
  try{
    for(const [lang,width] of [['ko',320],['en',1366]]){
      const p=await b.newPage({viewport:{width,height:760}});
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      p.setDefaultTimeout(15000);
      await p.goto(base+'?lang='+lang+'&dev');
      await p.waitForFunction(()=>window.PS);
      await p.evaluate(async()=>{
        window.pair=await Promise.all(['b.pdf','a.pdf'].map(name=>PS.sample.pdf(2,{name})));
        PS.go('split',[await PS.sample.pdf(4,{name:'current.pdf'})]);
      });
      const send=(selector,paste=false)=>p.evaluate(({selector,paste})=>{
        const dt=new DataTransfer();
        for(const file of [...pair,new File(['skip'],'ignored.txt')]) dt.items.add(file);
        const flags={bubbles:true,cancelable:true};
        const event=paste?new ClipboardEvent('paste',{...flags,clipboardData:dt}):
          new DragEvent('drop',{...flags,dataTransfer:dt});
        document.querySelector(selector).dispatchEvent(event);
        return event.defaultPrevented;
      },{selector,paste});
      await p.waitForSelector('.fi-name');
      assert.ok(await send('.dropzone.compact'));
      assert.match(await p.innerText('.intake-review'),/ignored.txt/);
      await p.keyboard.press('Escape');
      assert.equal(await p.innerText('.fi-name'),'current.pdf');
      await send('.tool-body');
      await p.selectOption('.intake-review select','1');
      await p.click('.modal-foot .btn-primary');
      assert.equal(await p.innerText('.fi-name'),'a.pdf');
      await p.evaluate(()=>PS.go('compress'));
      await p.waitForSelector('.dropzone:not(.compact)');
      await send('.dropzone');
      await p.waitForSelector('.intake-review');
      assert.equal(await p.locator('.intake-review select').count(),0);
      await p.click('.modal-foot .btn-primary');
      assert.deepEqual(await p.locator('.fi-name').allTextContents(),['b.pdf','a.pdf']);
      assert.equal(await send('.preset-list',true),false);
      await p.click('#work-files');
      assert.equal(await send('.file-tray',true),false);
      await p.keyboard.press('Escape');
      await send('body',true);
      await p.waitForSelector('.intake-review');
      await p.click('.modal-foot button:first-child');
      assert.equal(await p.locator('.fi-name').count(),2);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.deepEqual(errors,[]);
      console.log(lang,'mixed drop, explicit pick, cancel and paste isolation passed');
      await p.close();
    }
  }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
