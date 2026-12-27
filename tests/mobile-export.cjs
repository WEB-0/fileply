const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const url=process.argv[2] || 'http://127.0.0.1:19743/';
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try {
    for (const [lang,width] of [['en',320],['ko',390]]) {
      const p=await browser.newPage({viewport:{width,height:740},hasTouch:true,isMobile:true});
      p.setDefaultTimeout(22000);
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      await p.goto(url+'?lang='+lang+'&dev');
      await p.waitForFunction(()=>window.PS);
      const visible=async selector=>{
        await p.waitForSelector(selector);
        assert.ok(await p.locator(selector).first().evaluate(el=>{
          const r=el.getBoundingClientRect();
          return document.documentElement.scrollWidth<=innerWidth && r.top>=56 && r.bottom<=innerHeight &&
            el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        }),selector);
      };
      await p.evaluate(async()=>{
        const {HwpDocument}=await PS.lib.rhwp();
        const hw=HwpDocument.createEmpty();
        hw.createBlankDocument();
        hw.insertText(0,0,0,'Fileply');
        window.hwpx=new File([hw.exportHwpx()],'abcdefghijklmnopqrstuvwxyz0123456789.hwpx');
        hw.free();
        PS.go('hwp-to-pdf',[hwpx]);
      });
      await visible('.hw-command .btn-primary');
      await visible('.hw-jump');
      assert.ok((await p.locator('.hw-jump').boundingBox()).height<=48);
      await p.tap('.hw-jump');
      await visible('.hw-fields input[type=text]');
      await p.tap('.hw-other summary');
      await p.waitForSelector('.hw-other .cv-actions button');
      await p.tap('.hw-command .btn-primary');
      await visible('.result-head');
      await visible('.result-name');
      await p.evaluate(async()=>PS.go('batch-convert',[hwpx,await PS.sample.pdf(2),await PS.sample.image(512,320)]));
      await visible('.bc-run');
      assert.equal(await p.locator('.bc-target>span:visible').count(),3);
      assert.ok(await p.locator('.bc-pages label span:visible').count());
      await p.locator('.bc-format').last().selectOption('webp');
      await visible('.bc-run');
      await p.tap('.bc-run');
      await visible('.result-head');
      await visible('.result-all .btn-primary');
      assert.equal(await p.locator('.result-list .name-inp').count(),4);
      assert.deepEqual(errors,[]);
      console.log(lang,width,'HWP actions and mixed-file export');
      await p.close();
    }
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
