const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:19743/';
(async()=>{
  const b = await chromium.launch({channel:'chrome'});
  try {
    for (const [lang,width] of [['ko',1366],['en',1024]]) {
      const p = await b.newPage({viewport:{width,height:680}});
      p.setDefaultTimeout(15000);
      const errors = [];
      p.on('pageerror',e=>errors.push(e.message));
      const key = k=>p.keyboard.press(k);
      const current = ()=>p.evaluate(()=>document.activeElement.hash);
      const links = p.locator('.catalog .tool-link');
      await p.goto(base+'?dev&lang='+lang);
      await p.locator('.search-inp').waitFor();
      await p.evaluate(() => document.activeElement.blur());
      for (const detail of [{isComposing:true},{altKey:true},{shiftKey:true}]) {
        await p.dispatchEvent('body','keydown',{key:'/',...detail});
        assert.equal(await p.locator('.search-inp:focus').count(),0);
      }
      await key('/');
      assert.equal(await p.locator('.search-inp:focus').count(),1);
      await p.waitForFunction(()=>window.PS);
      await key('/');
      assert.equal(await p.inputValue('.search-inp'),'/');
      await key('Backspace');
      await p.keyboard.type('pdf');
      const ids = await links.evaluateAll(nodes=>nodes.map(a=>a.hash));
      assert.ok(ids.length>=8);
      const columns = await p.locator('.tool-grid').first().evaluate(grid=>getComputedStyle(grid).gridTemplateColumns.split(' ').length);
      await p.dispatchEvent('.search-inp','keydown',{key:'Enter',isComposing:true});
      assert.ok(await p.locator('.search-inp:focus').count());
      await key('ArrowDown');
      assert.equal(await current(),ids[0]);
      await key('ArrowRight');
      assert.equal(await current(),ids[1]);
      await key('ArrowDown');
      assert.equal(await current(),ids[columns+1]);
      await key('End');
      assert.equal(await current(),ids.at(-1));
      assert.ok(await p.evaluate(()=>document.activeElement.getBoundingClientRect().bottom<=innerHeight));
      await key('Escape');
      assert.equal(await p.inputValue('.search-inp'),'pdf');
      await key('ArrowUp');
      assert.equal(await current(),ids.at(-1));
      await key('Home');
      await key('ArrowUp');
      await key('Escape');
      assert.equal(await p.inputValue('.search-inp'),'');
      await p.click('.layout-toggle [data-id=list]');
      await p.fill('.search-inp','pdf');
      await key('ArrowDown');
      await key('ArrowDown');
      assert.equal(await current(),ids[1]);
      await key('Enter');
      await p.waitForURL('**/'+ids[1].slice(2));
      await p.click('#brand');
      await p.waitForSelector('.studio-hero');
      await p.evaluate(async()=>{
        const dt = new DataTransfer();
        dt.items.add(await PS.sample.pdf(1,{name:'input.pdf'}));
        document.querySelector('.studio-hero').dispatchEvent(new DragEvent('drop',{dataTransfer:dt}));
      });
      await p.fill('.search-inp','pdf');
      const choices = p.locator('.choice-links .tool-link');
      const second = await choices.nth(1).getAttribute('href');
      await key('ArrowDown');
      await key('ArrowRight');
      assert.equal(await current(),second);
      await key('Escape');
      await p.fill('.search-inp','pdf-to-text');
      await key('ArrowDown');
      await key('Enter');
      await p.waitForURL('**/pdf-to-text');
      await p.getByText('input.pdf',{exact:true}).first().waitFor();
      assert.deepEqual(errors,[]);
      console.log(lang,'grid, list, keyboard navigation, IME and selected-file handoff passed');
      await p.close();
    }
  } finally {await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
