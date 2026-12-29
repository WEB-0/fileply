// Local browser regression. All inputs are synthetic and downloads stay in memory.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage({ viewport:{width:1360,height:850}, serviceWorkers:'block' });
    const errors = [];
    p.on('pageerror',e=>errors.push(e.message));
    p.setDefaultTimeout(18000);
    await p.goto(base + '?dev&lang=ko',{waitUntil:'domcontentloaded'});
    await p.waitForFunction(()=>window.PS);
    await p.evaluate(async()=>{
      const file = await PS.sample.pdf(2);
      window.originalBytes = await file.arrayBuffer();
      window.inputFile = file;
      PS.go('edit',[file]);
      window.copies = [];
      document.addEventListener('click',e=>{
        const link = e.target.closest?.('a[download]');
        if (!link) return;
        e.preventDefault();
        window.copies.push(fetch(link.href).then(r=>r.arrayBuffer()));
      },true);
    });
    await p.waitForSelector('.ed-canvas');
    const state = () => p.evaluate(()=>{
      const st = document.querySelector('.ed')._editor.st;
      return {selection:st.ids.size,pages:st.pages,page:st.pageNo,changes:st.changes};
    });
    const tool = id => p.click('[data-ed-tool="'+id+'"]');
    const place = (x,y) => p.locator('.ed-stage').click({position:{x,y}});
    const drag = async (x,y,toX,toY) => {
      const box = await p.locator('.ed-stage').boundingBox();
      await p.mouse.move(box.x+x,box.y+y);
      await p.mouse.down();
      await p.mouse.move(box.x+toX,box.y+toY,{steps:8});
      await p.mouse.up();
    };
    const inspect = async i => {
      await p.locator('.result-item').nth(i).locator('button').first().click();
      await p.waitForFunction(()=>window.copies.length>0);
      return p.evaluate(async()=>{
        const bytes = await window.copies.shift();
        const doc = await window.pdfjsLib.getDocument({data:bytes}).promise;
        const texts = [];
        for(let i=1;i<=doc.numPages;i++) {
          const page=await doc.getPage(i);
          texts.push((await page.getTextContent()).items.map(it=>it.str).join(''));
        }
        const values=await doc.getFieldObjects();
        const fields=Object.fromEntries(Object.entries(values||{}).map(([name,f])=>[name,f.find(item=>item.page>=0)?.value]));
        await doc.destroy();
        return {texts,fields};
      });
    };
    await tool('source');
    await p.locator('.ed-src-hit').first().click();
    await p.fill('.ed-src-input','수료증');
    await p.click('.ed-src-apply');
    await p.waitForSelector('.ed-src-hit.changed');
    await tool('text');
    await place(130,250);
    await p.fill('.ed-ta','과학 탐구\n첫 번째');
    await p.keyboard.press('Escape');
    await p.getByRole('button',{name:'밑줄',exact:true}).click();
    await p.locator('.ed-props .seg-b').nth(1).click();
    await p.locator('.ed-opacity input').focus();
    await p.keyboard.press('ArrowLeft');
    await tool('rect');
    await drag(270,300,370,350);
    await tool('select');
    await drag(95,220,395,370);
    assert.equal((await state()).selection,2);
    await p.click('[data-align=left]');
    let data = (await state()).pages[0];
    assert.equal(data[0].x,data[1].x);
    await p.keyboard.press('Control+d');
    assert.equal((await state()).pages[0].length,4);
    await p.keyboard.press('Control+z');
    assert.equal((await state()).pages[0].length,2);
    await p.keyboard.press('Control+Shift+z');
    assert.equal((await state()).pages[0].length,4);
    await p.keyboard.press('Control+z');
    await p.click('.ed-layers-btn');
    await p.locator('.ed-layer .ed-lock').first().click();
    await p.keyboard.press('Control+a');
    assert.equal((await state()).selection,1);
    await p.locator('.ed-layer .ed-eye').first().click();
    assert.equal(await p.locator('.ed-svg > g').count(),1);
    await p.click('.ed-th[data-n="2"]');
    await p.waitForSelector('.ed-canvas');
    await tool('field');
    await place(140,280);
    await p.locator('.ed-field input').last().fill('가나다');
    await tool('checkbox');
    await place(350,280);
    await p.locator('.ed-field input[type=checkbox]').check();
    await p.click('.ed-save');
    await p.waitForSelector('.result-item');
    const first=await inspect(0);
    assert.equal(first.texts.length,2);
    assert.match(first.texts[0],/수료증/);
    assert.match(first.texts[0],/과학 탐구/);
    assert.doesNotMatch(first.texts[0],/Page 1/);
    assert.match(first.texts[1],/Page 2/);
    assert.equal(first.fields['이름'],'가나다');
    assert.ok(first.fields['확인'] && first.fields['확인']!=='Off');
    await p.locator('.result-foot button').first().click();
    await p.click('button.ed-roster');
    await p.locator('.ed-roster-dialog input[type=file]').setInputFiles({name:'data.json',mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify([{이름:'김봄',확인:true},{이름:'이별',확인:false}]))});
    await p.click('.ed-roster-create');
    await p.waitForSelector('.result-item:nth-child(2)');
    assert.equal(await p.locator('.result-item').count(),2);
    const a=await inspect(0), b=await inspect(1);
    assert.equal(a.fields['이름'],'김봄');
    assert.equal(b.fields['이름'],'이별');
    assert.notEqual(a.fields['확인'],b.fields['확인']);
    assert.match(b.texts[0],/수료증/);
    assert.ok(await p.evaluate(async()=>{
      const start=new Uint8Array(originalBytes), end=new Uint8Array(await inputFile.arrayBuffer());
      return start.length===end.length && start.every((v,i)=>v===end[i]);
    }));
    await p.locator('.result-foot button').first().click();
    await p.setViewportSize({width:390,height:844});
    await p.waitForTimeout(250);
    await tool('measure');
    await p.waitForSelector('.ed-measure-panel');
    await tool('select');
    for(const width of [320,390,768,1280]) {
      await p.setViewportSize({width,height:740});
      await p.waitForTimeout(180);
      assert.ok(await p.locator('.ed-room').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    }
    // Keyboard save must commit the current property even without first clicking outside it.
    await p.setViewportSize({width:1360,height:850});
    await p.click('.ed-exit');
    await p.click('.ed-blank');
    await p.waitForSelector('.ed-canvas');
    await tool('text');
    await place(100,140);
    await p.fill('.ed-ta','학습 활동');
    await p.getByRole('button',{name:'굵게',exact:true}).click({delay:120});
    await p.keyboard.press('Escape');
    assert.equal((await state()).pages[0][0].bold,true);
    await tool('field');
    await place(130,220);
    await p.locator('.ed-field input').first().fill('학번');
    await p.keyboard.press('Meta+s');
    await p.waitForSelector('.result-item');
    const blank = await inspect(0);
    assert.equal(blank.texts.length,1);
    assert.match(blank.texts[0],/학습 활동/);
    assert.ok(Object.hasOwn(blank.fields,'학번'));
    assert.deepEqual(errors,[]);
    console.log('Integrated editor: text, selection, layers, forms, roster, PDF readback, original bytes, responsive layout, blank A4 and save shortcut OK.');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
