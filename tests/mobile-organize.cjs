const assert = require('node:assert/strict');
const {chromium,devices} = require('playwright-core');
const url = process.argv[2] || 'http://127.0.0.1:19743/';

(async()=>{
  const b = await chromium.launch({channel:'chrome'});
  try {
    for (const [width,lang] of [[320,'en'],[375,'ko'],[430,'en']]) {
      const p = await b.newPage({...devices['Pixel 7'],viewport:{width,height:740},deviceScaleFactor:1});
      p.setDefaultTimeout(18000);
      const errors = [];
      p.on('pageerror',e=>errors.push(e.message));
      await p.goto(url+'?dev&lang='+lang);
      await p.waitForFunction(()=>window.PS);
      const cells = p.locator('.og-cell');
      const open = async id=>{
        await p.evaluate(async tool=>PS.go(tool,[await PS.sample.pdf(8)]),id);
        await cells.nth(7).waitFor();
        assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth &&
          document.querySelector('.og-toolbar').clientHeight<=115 &&
          document.querySelector('.og-foot').clientHeight<=150));
      };
      await open('organize');
      const more = p.locator('.og-more');
      assert.equal(await more.getAttribute('aria-expanded'),'false');
      assert.ok(await p.evaluate(()=>{
        const rect = s=>document.querySelector(s).getBoundingClientRect();
        return rect('.og-foot').height < 74 && rect('.og-acts').top>=rect('.thumb-img').bottom &&
          rect('.og-acts').bottom<=rect('.og-foot').top && rect('.og-acts button').height>=40;
      }));
      await more.tap();
      assert.equal(await more.getAttribute('aria-expanded'),'true');
      assert.ok(await p.locator('.og-mobile-reset').isVisible());
      await p.locator('.og-toolbar .og-all').tap();
      assert.equal(await p.locator('.og-cell.sel').count(),8);
      await p.locator('.og-toolbar .btn:not(.og-more)').nth(1).tap();
      await more.tap();
      await cells.first().locator('.thumb-img').tap();
      const id = await cells.first().getAttribute('data-id');
      await p.locator('.og-selection').last().tap();
      assert.equal(await cells.nth(1).getAttribute('data-id'),id);
      await p.locator('.og-history').first().tap();
      assert.equal(await cells.first().getAttribute('data-id'),id);
      await cells.first().locator('[data-act=dup]').tap();
      assert.equal(await cells.count(),9);
      await cells.nth(1).locator('[data-act=del]').tap();
      assert.equal(await cells.count(),8);
      await p.tap('.og-foot .btn-primary');
      await p.waitForSelector('.result-item');
      for (const tool of ['rotate-pages','delete-pages','extract-pages']) {
        await open(tool);
        await cells.first().locator('.thumb-img').tap();
        await p.tap('.og-foot .btn-primary');
        await p.waitForSelector('.result-item');
      }
      await p.setViewportSize({width:1250,height:860});
      await p.evaluate(async()=>PS.go('organize',[await PS.sample.pdf(3)]));
      await cells.first().waitFor();
      assert.equal(await more.isVisible(),false);
      assert.ok(await p.locator('.og-foot .btn-ghost').isVisible());
      assert.deepEqual(errors,[]);
      console.log(lang,width,'page toolbar, selection, move, undo, copy, delete, export and desktop controls passed');
      await p.close();
    }
  } finally {await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
