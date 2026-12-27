const assert = require('node:assert/strict');
const {chromium,devices} = require('playwright-core');
const url = process.argv[2] || 'http://127.0.0.1:19743/';
(async()=>{
  const b = await chromium.launch({channel:'chrome'});
  try {
    for (const [width,lang] of [[320,'en'],[390,'ko']]) {
      const p = await b.newPage({...devices['Pixel 7'],viewport:{width,height:740},deviceScaleFactor:1});
      p.setDefaultTimeout(18000);
      const errors = [];
      p.on('pageerror',e=>errors.push(e.message));
      const visible = async selector => {
        await p.waitForSelector(selector);
        assert.ok(await p.locator(selector).first().evaluate(el=>{
          const r = el.getBoundingClientRect();
          return r.top >= 56 && r.bottom <= innerHeight && r.right <= innerWidth &&
            el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
        }), selector + ' should be visible and unobstructed');
      };
      await p.goto(url + '?dev&lang=' + lang);
      await p.waitForFunction(()=>window.PS);
      await p.evaluate(async()=>PS.go('merge',await Promise.all(Array.from({length:9},(_,i)=>PS.sample.pdf(1,{name:i+'.pdf'})))));
      await p.locator('.fileitem').nth(8).waitFor();
      const action = '.work-run .btn-primary';
      const jump = '.jump-options';
      await visible(action);
      await visible(jump);
      assert.equal(await p.evaluate(()=>scrollY),0);
      await p.tap(jump);
      await visible('.work-options select');
      await p.waitForFunction(()=>/파일|Files/.test(document.querySelector('.jump-options').textContent));
      await p.tap(jump);
      await visible('.fi-position');
      await p.waitForFunction(()=>/옵션|Settings/.test(document.querySelector('.jump-options').textContent));
      await p.tap(jump);
      await visible(action);
      await p.tap(action);
      await visible('.result-head');
      await visible('.result-buttons .btn-primary');
      assert.equal(await p.locator('.work-run').count(),0);
      await p.evaluate(async()=>PS.go('image-compress',[await PS.sample.image(1200,900)]));
      await p.waitForSelector('.simple[data-tool=image-compress] .work-run');
      await visible(action);
      await p.tap(action);
      await visible('.result-head');
      assert.deepEqual(errors,[]);
      console.log(lang,width,'first-screen actions, round trip, merge, compression and results passed');
      await p.close();
    }
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
