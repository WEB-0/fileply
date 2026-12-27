const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
const base = process.argv[2] || 'http://127.0.0.1:19743/';
(async()=>{
  const browser = await chromium.launch({channel:'chrome'});
  try {
    for (const [width,lang] of [[1024,'en'],[1110,'ko'],[1366,'ko'],[1920,'en']]) {
      const p = await browser.newPage({viewport:{width,height:720}});
      p.setDefaultTimeout(16000);
      const errors = [];
      p.on('pageerror',e=>errors.push(e.message));
      await p.goto(base+'?dev&lang='+lang);
      await p.waitForFunction(()=>window.PS);
      const names = Array.from({length:12},(_,i)=>'2026 정산 보고서 '+ 'Project-2026'.repeat(4) + '_'+(i+1)+'.pdf');
      await p.evaluate(async names=>{
        const dt = new DataTransfer();
        const pdf = await PS.sample.pdf(1);
        for (const name of names) dt.items.add(new File([pdf],name,{type:pdf.type}));
        document.querySelector('.studio-hero').dispatchEvent(new DragEvent('drop',{dataTransfer:dt}));
      },names);
      const check = async selector=>{
        await p.locator(selector).nth(11).waitFor();
        assert.ok(await p.evaluate(sel=>document.documentElement.scrollWidth<=innerWidth &&
          [...document.querySelectorAll(sel)].every(n=>n.scrollWidth<=n.clientWidth+1 && n.scrollHeight<=n.clientHeight+1),selector));
      };
      await check('.start-row span');
      await p.click('.start-grid [data-tool=merge]');
      await check('.fi-name');
      const positions = p.locator('.fi-position');
      await positions.first().focus();
      await positions.first().selectOption({value:'11'});
      const focused = () => p.evaluate(()=>document.activeElement.closest('.fileitem')?.querySelector('.fi-name').textContent);
      assert.equal(await focused(), names[0]);
      assert.equal(await p.locator('.fi-name').last().textContent(), names[0]);
      await p.keyboard.press('Tab');
      await p.keyboard.press('Space');
      await p.keyboard.press('Space');
      assert.equal(await focused(),names[0]);
      assert.equal(await p.locator('.fi-name').nth(9).textContent(),names[0]);
      assert.deepEqual(errors,[]);
      console.log(lang,width,'file names, long jump and repeated keyboard moves passed');
      await p.close();
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
