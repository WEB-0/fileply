const assert = require('node:assert/strict');
const {chromium, devices} = require('playwright-core');
const url = process.argv[2] || 'http://127.0.0.1:19743/';

(async () => {
  const b = await chromium.launch({channel:'chrome'});
  try {
    for (const [width,lang] of [[320,'en'],[390,'ko']]) {
      const p = await b.newPage({...devices['Pixel 7'],viewport:{width,height:740},deviceScaleFactor:1});
      p.setDefaultTimeout(18000);
      const errors = [];
      p.on('pageerror',e => errors.push(e.message));
      const check = async selector => {
        await p.waitForSelector(selector);
        assert.ok(await p.locator(selector).first().evaluate(el =>
          parseFloat(getComputedStyle(el).fontSize) >= 16 && el.getBoundingClientRect().right <= innerWidth));
        assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
      };
      await p.goto(url + '?dev&lang=' + lang);
      await p.waitForFunction(()=>window.PS);
      assert.equal(await p.innerText('.hero-intro h1'),lang === 'ko' ? '작업할 파일을 고르세요' : 'Choose your files');
      assert.ok(await p.locator('.drop-hint').isHidden());
      assert.ok(await p.locator('.local-note').isVisible());
      const resting = await p.locator('.search-inp').boundingBox();
      await p.tap('.search-inp');
      await check('.search-inp');
      assert.ok((await p.locator('.search-inp').boundingBox()).width > resting.width + 30);
      await p.fill('.search-inp','merge');
      await p.press('.search-inp','Enter');
      await p.waitForSelector('.dropzone');
      await p.evaluate(async()=>PS.go('merge',[await PS.sample.pdf(1),await PS.sample.pdf(2)]));
      await check('.work-side select.inp');
      await p.tap('.work-side .btn-primary');
      await check('.name-inp');
      await p.tap('.name-inp');
      await p.fill('.name-inp','exported');
      const download = p.waitForEvent('download');
      await p.tap('.result-buttons .btn-primary');
      assert.equal((await download).suggestedFilename(),'exported.pdf');
      await p.goto(url + 'stamp/?lang=' + lang);
      await check('#fEng');
      assert.deepEqual(errors,[]);
      console.log(lang,width,'mobile input size, search, rename, download and stamp fields passed');
      await p.close();
    }
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
