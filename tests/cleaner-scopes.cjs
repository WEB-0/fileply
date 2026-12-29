// Never pass a host filesystem handle into this test.
const assert = require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {chromium}=require('playwright-core');
const base=new URL(process.argv[2] || 'http://127.0.0.1:4173/');
assert.equal(base.hostname,'127.0.0.1');

(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try {
    const page=await browser.newPage({serviceWorkers:'block'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(7500);
    const get=s=>page.locator(s), click=s=>get(s).click(), wait=s=>get(s).first().waitFor();
    const download=async selector=>{
      const [item]=await Promise.all([page.waitForEvent('download'),click(selector)]);
      return readFile(await item.path(),'utf8');
    };
    await page.addInitScript(()=>{
      const now=Date.now;
      Date.now=()=>now()+65*86400000;
      window.showDirectoryPicker=async({mode})=>{
        if(mode!=='read') throw Error('The picker must ask only for read access.');
        return (await navigator.storage.getDirectory()).getDirectoryHandle('Caches',{create:true});
      };
    });
    await page.goto(new URL('?lang=ko#/cleaner',base).href);
    await page.evaluate(async()=>{
      const root=await showDirectoryPicker({mode:'read'});
      for (const path of ['Google/Chrome/Profile 2/Code Cache/js/1234567890abcdef_0',
        'Google/Chrome/Profile 2/History','Slack/Cache/Cache_Data/f_987123','Slack/Cache/Cache_Data/index',
        'Slack/Cookies','내 도구/Cache/Cache_Data/f_ff2311','CrashDumps/viewer.dmp','Temp/draft.tmp','Work/special.pdf']) {
        const parts=path.split('/'),filename=parts.pop();
        let dir=root;
        for (const part of parts) dir=await dir.getDirectoryHandle(part,{create:true});
        const file=await dir.getFileHandle(filename,{create:true}), w=await file.createWritable();
        await w.write(path);
        await w.close();
      }
    });
    await click('[data-scope=apps]');
    await click('.cl-options');
    await get('.cl-catalog-list section > label input').first().uncheck();
    assert.equal(await get('.cl-rule input[value=temp]').isChecked(),false);
    await get('.cl-catalog-list section > label input').first().check();
    assert.equal(await get('.cl-rule input[value=temp]').isChecked(),true);
    await get('.cl-rule input[value=temp]').uncheck();
    await click('.cl-add-app summary');
    await get('.cl-add-app input').fill('내 도구');
    await click('.cl-add-rule');
    await wait('.cl-rule input[value=custom-0]');
    const rules=await download('.cl-export-rules');
    assert.deepEqual(JSON.parse(rules).custom,['내 도구']);
    await click('.cl-rule:has(input[value=custom-0]) summary');
    await click('.cl-remove-rule');
    assert.equal(await get('.cl-rule input[value=custom-0]').count(),0);
    await click('.cl-defaults');
    assert.equal(await get('.cl-rule input[value=custom-0]').count(),0);
    await get('.cl-catalog input[type=file]').setInputFiles({name:'preset.json',mimeType:'application/json',buffer:Buffer.from(rules)});
    await wait('.cl-rule input[value=custom-0]');
    await get('.cl-catalog-tools label input[type=checkbox]').check();
    await click('.modal-foot .btn-primary');
    await page.reload();
    await click('[data-scope=apps]');
    assert.match(await get('.cl-family-list').innerText(),/내 도구/);
    await click('.cl-choose');
    await wait('.cl-row');
    assert.equal(await get('.cl-row').count(),4);
    assert.doesNotMatch(await get('.cl-list').innerText(),/Cookies|History|index|draft\.tmp|special\.pdf/);
    assert.equal(await get('.cl-row input:checked').count(),0);
    await click('.cl-quick');
    assert.equal(await get('.cl-row input:checked').count(),3);
    await click('.cl-group[data-kind=slack]');
    assert.equal(await get('.cl-row input:checked').count(),0);
    assert.equal(await get('.cl-row').count(),1);
    await click('.cl-quick');
    await click('.cl-hold');
    assert.ok(await get('.cl-accept').isDisabled());
    await get('.cl-closed').check();
    await click('.cl-accept');
    await wait('.cl-restore');
    assert.equal(await get('.cl-row').count(),1);
    await get('.cl-row input').check();
    await click('.cl-restore');
    assert.ok(await get('.cl-accept').isDisabled());
    await get('.cl-closed').check();
    await click('.cl-accept');
    await wait('.cl-quick');
    await click('.cl-history');
    const log=await download('.cl-activity-save');
    assert.match(log,/원래 위치로 복원/);
    assert.match(log,/보관함으로 이동/);
    assert.doesNotMatch(log,/Slack|Caches|f_987123/);
    await click('.modal-foot .btn-primary');
    const result=await page.evaluate(async()=>{
      const root=await showDirectoryPicker({mode:'read'}),app=await root.getDirectoryHandle('Slack');
      const cache=await (await app.getDirectoryHandle('Cache')).getDirectoryHandle('Cache_Data');
      const text=async (folder,file)=>(await (await folder.getFileHandle(file)).getFile()).text();
      return Promise.all([text(cache,'f_987123'),text(cache,'index'),text(app,'Cookies')]);
    });
    assert.deepEqual(result,['Slack/Cache/Cache_Data/f_987123','Slack/Cache/Cache_Data/index','Slack/Cookies']);
    await click('.cl-reset');
    await click('[data-scope=disk]');
    assert.equal(await get('.cl-native').count(),0);
    await click('.cl-choose');
    await wait('.cl-tree');
    assert.equal(await get('.cl-hold, .cl-purge, .cl-row input').count(),0);
    await get('button.cl-disk-row').filter({hasText:'Work'}).click();
    assert.match(await download('.cl-report'),/Work\/special\.pdf/);
    await click('.cl-root-dir');
    assert.doesNotMatch(await get('.cl-tree').innerText(),/보관함/);
    for(const lang of ['ko','en']) {
      await page.goto(new URL('?small&lang='+lang+'#/cleaner',base).href);
      await page.setViewportSize({width:320,height:710});
      for(const scope of ['apps','disk']) {
        await click('[data-scope='+scope+']');
        const fits=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),lang+' '+scope+' overflow');
        await fits();
        await click('.cl-demo');
        await wait(scope==='apps'?'.cl-row':'.cl-tree');
        await fits();
        await click('.cl-reset');
      }
    }
    await page.goto(new URL('?lang=ko&cleanup=apps#/cleaner',base).href);
    await wait('.cl-family-list');
    assert.equal(await get('.cl-row').count(),0);
    assert.equal(await get('[data-scope=apps]').getAttribute('aria-pressed'),'true');
    assert.deepEqual(errors,[]);
    console.log('App rules, preference reload, custom profile import/export, OPFS cache move & restore, disk drill-down and mobile checks passed.');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
