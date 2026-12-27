const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {chromium, devices} = require('playwright-core');
const url = process.argv[2] || 'http://127.0.0.1:19743/';

(async () => {
  const b = await chromium.launch({channel:'chrome'});
  try {
    for (const [width,lang] of [[320,'en'],[390,'ko']]) {
      const p = await b.newPage({...devices['Pixel 7'],viewport:{width,height:740},deviceScaleFactor:1});
      p.setDefaultTimeout(18000);
      const errors = [];
      p.on('pageerror',e=>errors.push(e.message));
      await p.goto(url + '?dev&lang=' + lang);
      await p.waitForFunction(()=>window.PS);
      const names = Array.from({length:9},(_,i)=>'회의자료_' + 'Fileply2026'.repeat(4) + (i+1) + '.pdf');
      await p.evaluate(async list=>PS.go('merge',await Promise.all(list.map((name,i)=>
        PS.sample.pdf(1,{name,size:[500+i,800]})))),names);
      const rows = p.locator('.fileitem');
      await rows.nth(8).waitFor();
      const order = () => p.locator('.fi-name').allTextContents();
      assert.deepEqual(await order(), names);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth <= innerWidth &&
        [...document.querySelectorAll('.fi-name')].every(n=>n.scrollWidth <= n.clientWidth && n.clientHeight >= 35) &&
        [...document.querySelectorAll('.fileitem button,.fi-position')].every(el=>el.clientHeight >= 42)));
      assert.equal(await p.locator('.fi-position option').count(),9);
      const picker = p.locator('.fi-position').first();
      await picker.focus();
      await picker.selectOption({value:'8'});
      assert.deepEqual(await order(), [...names.slice(1),names[0]]);
      assert.equal(await p.evaluate(()=>document.activeElement.dataset.i),'8');
      await rows.last().locator('.fi-move button').first().tap();
      assert.equal((await order())[7],names[0]);
      await rows.nth(7).locator('.fi-move button').last().tap();
      await rows.nth(7).locator(':scope > .icon-btn').tap();
      assert.deepEqual(await order(), [...names.slice(1,8),names[0]]);
      await p.tap('.work-side .btn-primary');
      const download = p.waitForEvent('download');
      await p.tap('.result-buttons .btn-primary');
      const bytes = await fs.readFile(await (await download).path());
      const widths = await p.evaluate(async data=>{
        const {PDFDocument} = await PS.lib.pdflib();
        const doc = await PDFDocument.load(Uint8Array.from(data));
        return doc.getPages().map(page=>page.getWidth());
      },Array.from(bytes));
      assert.deepEqual(widths,[501,502,503,504,505,506,507,500]);
      await p.setViewportSize({width:1250,height:900});
      await p.evaluate(async()=>PS.go('merge',[await PS.sample.pdf(1,{name:'b.pdf'}),await PS.sample.pdf(1,{name:'a.pdf'})]));
      await rows.nth(1).waitFor();
      assert.equal(await picker.isVisible(),false);
      await p.locator('.filelist-head .link').first().click();
      assert.deepEqual(await order(),['a.pdf','b.pdf']);
      await rows.first().dragTo(rows.last());
      assert.deepEqual(await order(),['b.pdf','a.pdf']);
      assert.deepEqual(errors,[]);
      console.log(lang,width,'long names, positions, arrows, removal, merged page order, desktop sort and drag passed');
      await p.close();
    }
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
