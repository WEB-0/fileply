const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
const base = process.argv[2] || 'http://127.0.0.1:19743/';
(async()=>{
  const b = await chromium.launch({channel:'chrome'});
  try {
    for (const [lang,width,height] of [['en',1024,640],['ko',1366,768]]) {
      const p = await b.newPage({viewport:{width,height}});
      const errors = [];
      p.on('pageerror',e=>errors.push(e.message));
      p.setDefaultTimeout(18000);
      await p.goto(base+'?lang='+lang+'&dev');
      await p.waitForFunction(()=>window.PS);
      await p.evaluate(async()=>PS.go('merge',await Promise.all(Array.from({length:12},(_,i)=>
        PS.sample.pdf(1,{name:(i+1)+'.pdf'})))));
      await p.click('.work-run .btn-primary');
      await p.fill('.result-item .name-inp','final');
      await p.click('#work-files');
      const rows = p.locator('.tray-list li');
      const selected = ()=>p.locator('.tray-list input:checked + span strong').allTextContents();
      const visible = async()=>assert.ok(await p.evaluate(()=>{
        const list = document.querySelector('.tray-list').getBoundingClientRect();
        const row = document.querySelector('.tray-list input:checked').closest('li').getBoundingClientRect();
        return row.top >= list.top && row.bottom <= list.bottom && row.bottom <= innerHeight;
      }));
      await visible();
      assert.deepEqual(await selected(),['final.pdf']);
      const groups = p.locator('.tray-groups button');
      await groups.first().click();
      assert.equal((await selected()).length,12);
      await visible();
      await rows.nth(7).locator('input').click();
      await rows.nth(2).locator('label').click({modifiers:['Shift']});
      assert.deepEqual(await selected(),['1.pdf','2.pdf','9.pdf','10.pdf','11.pdf','12.pdf']);
      await groups.last().click();
      await visible();
      await rows.nth(9).locator('input').click();
      await rows.last().locator('input').click({modifiers:['Shift']});
      assert.deepEqual(await selected(),['10.pdf','11.pdf','12.pdf','final.pdf']);
      await p.keyboard.press('Escape');
      await p.click('#work-files');
      await rows.nth(2).locator('input').click({modifiers:['Shift']});
      assert.equal((await selected()).length,5);
      await groups.last().click();
      const file = p.waitForEvent('download');
      await p.click('.file-tray .btn-primary');
      assert.equal((await file).suggestedFilename(),'final.pdf');
      await rows.last().locator('button').click();
      assert.equal(await groups.first().isVisible(),false);
      await p.locator('.tray-selection input').check();
      assert.equal((await selected()).length,12);
      assert.deepEqual(errors,[]);
      console.log(lang,'tray, visible result, group and range selection, deletion and save passed');
      await p.close();
    }
  } finally {await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
