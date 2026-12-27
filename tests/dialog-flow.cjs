const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:19743/';
(async () => {
  const b = await chromium.launch({channel:'chrome'});
  try {
    for (const [lang,width] of [['ko',320],['en',390]]) {
      const p = await b.newPage({viewport:{width,height:740}});
      p.setDefaultTimeout(15000);
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      await p.goto(base+'?dev&lang='+lang);
      await p.waitForFunction(()=>window.PS);
      await p.focus('.hero-cta');
      await p.evaluate(()=>{
        window.answer=PS.dom.promptBox({title:'Project',label:'Name',value:'Test'});
      });
      const input = p.getByRole('dialog',{name:'Project'}).getByRole('textbox',{name:'Name'});
      assert.ok(await input.evaluate(el=>el===document.activeElement));
      await input.evaluate(el=>{
        el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true}));
        el.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',isComposing:true,bubbles:true}));
      });
      assert.equal(await input.inputValue(),'Test');
      await p.evaluate(()=>{window.second=PS.dom.confirmBox('Discard','Discard changes?','Delete',true)});
      await p.waitForSelector('.modal-foot .btn-danger');
      assert.ok(await p.evaluate(()=>document.activeElement.matches('.modal-foot button:first-child')));
      await p.keyboard.press('Escape');
      assert.equal(await p.evaluate(()=>window.second),false);
      assert.ok(await input.evaluate(el=>el===document.activeElement));
      await input.press('Enter');
      assert.equal(await p.evaluate(()=>window.answer),'Test');
      assert.ok(await p.evaluate(()=>document.activeElement.matches('.hero-cta')));
      await p.evaluate(async()=>PS.go('sign',[await PS.sample.pdf(1)]));
      await p.waitForSelector('.ed-sign');
      await p.waitForTimeout(150);
      await p.click('.ed-sign-foot .btn-primary');
      await p.waitForSelector('.modal-back .toast');
      for(const button of await p.locator('.ed-sign > .seg .seg-b').all()){
        await button.click();
        assert.equal(await button.getAttribute('aria-pressed'),'true');
        assert.ok(await p.locator('.modal-body').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      }
      await p.goBack();
      await p.waitForSelector('.studio-hero');
      assert.equal(await p.locator('.modal-back').count(),0);
      assert.deepEqual(errors,[]);
      console.log(lang,width,'nested dialogs, focus, IME, signature tabs and Back passed');
      await p.close();
    }
  } finally {await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
