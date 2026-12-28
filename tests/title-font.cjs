const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
const base = process.argv[2] || 'http://127.0.0.1:19743/';

(async()=>{
  const browser = await chromium.launch({channel:'chrome'});
  try {
    for (const lang of ['ko','en']) {
      const p = await browser.newPage();
      const cdp = await p.context().newCDPSession(p);
      await cdp.send('DOM.enable');
      await cdp.send('CSS.enable');
      await p.goto(base+'?lang='+lang);
      await p.waitForSelector('.hero-intro h1');
      assert.equal(await p.innerText('.hero-intro h1'),lang === 'ko' ? '파일을 여기에 놓으세요' : 'Drop your files here');
      assert.ok(await p.locator('.drop-hint').isVisible());
      await p.evaluate(()=>document.fonts.ready);
      const {root} = await cdp.send('DOM.getDocument');
      for (const width of [320,390,660,661,780,1024,1110,1366,1920]) {
        await p.setViewportSize({width,height:768});
        await p.evaluate(()=>new Promise(requestAnimationFrame));
        const fit = await p.evaluate(()=>{
          const title = document.querySelector('.hero-intro h1');
          const rect = title.getBoundingClientRect();
          const description = document.querySelector('.hero-intro p').getBoundingClientRect();
          const actions = document.querySelector('.hero-actions').getBoundingClientRect();
          const art = document.querySelector('.file-stack').getBoundingClientRect();
          return document.documentElement.scrollWidth <= innerWidth &&
            rect.height <= parseFloat(getComputedStyle(title).lineHeight)+1 &&
            (rect.right <= art.left || rect.top >= art.bottom - 10) &&
            (description.right <= art.left || description.top >= art.bottom) &&
            (actions.right <= art.left || actions.top >= art.bottom);
        });
        assert.ok(fit, lang+' '+width+' title, examples and file controls fit');
        if (process.env.TITLE_SHOTS && [390,1024,1366].includes(width)) {
          await p.screenshot({path:process.env.TITLE_SHOTS+lang+width+'.png'});
        }
        if (width !== 390 && width !== 1366) continue;
        const brand = width === 390 ? '.compact-brand' : '.brand';
        for (const selector of [brand,'.hero-intro h1','.hero-intro p']) {
          const {nodeId} = await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector});
          const {fonts} = await cdp.send('CSS.getPlatformFontsForNode',{nodeId});
          assert.ok(fonts.length,selector+' rendered at '+width);
          if (selector === brand) {
            assert.equal(fonts.length,1);
            assert.equal(fonts[0].familyName,'Fileply Pleat');
            assert.ok(fonts[0].isCustomFont);
          } else {
            assert.ok(!fonts.some(f=>f.familyName==='Fileply Pleat'));
            assert.ok(await p.locator(selector).evaluate(el=>
              getComputedStyle(el).fontFamily === getComputedStyle(document.body).fontFamily
            ),selector+' uses the body font');
          }
        }
      }
      console.log(lang,'Pleat wordmark, default heading and body fonts, 320–1920px fit');
      await p.close();
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
