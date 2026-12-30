// Exercise the real tool UI in a new Chrome context. All writes stay in OPFS.
const { chromium } = require('playwright-core');
const { readFile } = require('node:fs/promises');
const assert = require('node:assert/strict');
const base = new URL(process.argv[2] || 'http://127.0.0.1:4173/');
if (base.hostname !== '127.0.0.1') throw new Error('This test requires a loopback server.');
(async()=>{
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage({serviceWorkers:'block',viewport:{width:1366,height:900}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(8000);
    await page.addInitScript(()=>{
      const now=Date.now;
      Date.now=()=>now()+50*86400000;
      window.showDirectoryPicker=async opts=>{
        if (opts.mode!=='read') throw new Error('Expected a read-only scan');
        return (await navigator.storage.getDirectory()).getDirectoryHandle('연습',{create:true});
      };
    });
    const get=s=>page.locator(s), click=s=>get(s).click();
    const wait=s=>get(s).first().waitFor();
    async function download(selector){
      const [item]=await Promise.all([page.waitForEvent('download'),click(selector)]);
      return (await readFile(await item.path())).toString('utf8');
    }
    const exists=async name=>page.evaluate(async name=>{
      const dir=await window.showDirectoryPicker({mode:'read'});
      try { return await (await (await dir.getFileHandle(name)).getFile()).text(); }
      catch(e){ if(e.name==='NotFoundError') return null; throw e; }
    },name);
    await page.goto(new URL('?lang=ko#/cleaner',base).href,{waitUntil:'domcontentloaded'});
    await wait('.cl-choose');
    await page.evaluate(async()=>{
      const dir=await window.showDirectoryPicker({mode:'read'});
      for (const name of ['a.tmp','b.cache','c.temp','readme.txt','credentials.tmp','report.log']) {
        const w=await (await dir.getFileHandle(name,{create:true})).createWritable();
        await w.write(name);
        await w.close();
      }
    });
    await click('.cl-choose');
    await wait('.cl-row');
    assert.equal(await get('.cl-row').count(),4);
    assert.ok(await get('.cl-hold').isDisabled());
    await get('.cl-search').fill('log');
    assert.equal(await get('.cl-row').count(),1);
    assert.ok(await get('.cl-quick').isDisabled());
    const csv=await download('.cl-report');
    assert.match(csv,/report\.log/);
    assert.doesNotMatch(csv,/a\.tmp/);
    await get('.cl-search').fill('');
    await click('.cl-quick');
    assert.equal(await get('.cl-row input:checked').count(),3);
    await click('.cl-hold');
    await click('.modal-foot button:first-child');
    assert.equal(await exists('a.tmp'),'a.tmp');
    await click('.cl-hold');
    await click('.cl-accept');
    await wait('.cl-restore');
    assert.equal(await exists('a.tmp'),null);
    assert.equal(await exists('report.log'),'report.log');
    assert.equal(await exists('credentials.tmp'),'credentials.tmp');
    const select=name=>get('.cl-row').filter({hasText:name}).locator('input').check();
    await select('a.tmp');
    await click('.cl-restore');
    await click('.cl-accept');
    await wait('.cl-group[data-kind=held]');
    assert.equal(await exists('a.tmp'),'a.tmp');
    await click('.cl-group[data-kind=held]');
    await select('b.cache');
    await click('.cl-purge');
    assert.ok(await get('.cl-accept').isDisabled());
    await get('.cl-confirm-word').fill('삭제해');
    assert.ok(await get('.cl-accept').isDisabled());
    await get('.cl-confirm-word').fill('삭제');
    await click('.cl-accept');
    await wait('.cl-group[data-kind=held]');
    await page.reload({waitUntil:'domcontentloaded'});
    await click('.cl-choose');
    await click('.cl-group[data-kind=held]');
    assert.equal(await get('.cl-row').count(),1);
    await select('c.temp');
    assert.ok(await get('.cl-purge').isDisabled());
    await click('.cl-restore');
    await click('.cl-accept');
    await wait('.cl-quick');
    assert.equal(await exists('c.temp'),'c.temp');
    // A duplicate must not be removed if its advertised keeper disappears.
    await page.evaluate(async()=>{
      const dir=await window.showDirectoryPicker({mode:'read'});
      for (const name of ['class.txt','class (1).txt']) {
        const w=await (await dir.getFileHandle(name,{create:true})).createWritable();
        await w.write('identical contents');
        await w.close();
      }
    });
    await click('.cl-refresh');
    await click('.cl-group[data-kind=duplicate]');
    await select('class (1).txt');
    await page.evaluate(async()=>{
      const dir=await window.showDirectoryPicker({mode:'read'});
      await dir.removeEntry('class.txt');
    });
    await click('.cl-hold');
    await click('.cl-accept');
    await wait('.cl-result details');
    assert.match(await get('.cl-result details').textContent(),/남길 파일/);
    assert.equal(await exists('class (1).txt'),'identical contents');
    // Declining write permission offers a kept-files ZIP, without changing files.
    await page.evaluate(()=>{
      window.originalPermission=FileSystemHandle.prototype.requestPermission;
      FileSystemHandle.prototype.requestPermission=async()=> 'denied';
    });
    await click('.cl-quick');
    await click('.cl-hold');
    await click('.cl-accept');
    await wait('.cl-zip');
    assert.equal(await exists('a.tmp'),'a.tmp');
    await page.evaluate(()=>FileSystemHandle.prototype.requestPermission=window.originalPermission);
    await click('.cl-reset');
    await page.evaluate(()=>{
      const input=document.querySelector('.cl-room ~ input[webkitdirectory]');
      const dt=new DataTransfer();
      for (const path of ['test/notes.tmp','test/sub/keep.txt','test/work.bak','test/repo/.git/config','test/repo/private.tmp']) {
        const file=new File([path],path.split('/').pop(),{lastModified:123456});
        Object.defineProperty(file,'webkitRelativePath',{value:path});
        dt.items.add(file);
      }
      input.files=dt.files;
      input.dispatchEvent(new Event('change'));
    });
    await click('.cl-quick');
    assert.equal(await get('.cl-hold').count(),0);
    await click('.cl-zip');
    const zip=await download('.modal-foot .btn-primary');
    assert.ok(zip.startsWith('PK'));
    assert.match(zip,/sub\/keep.txt/);
    assert.doesNotMatch(zip,/notes.tmp|work.bak|private.tmp/);
    await click('.cl-reset');
    await click('.cl-options');
    for (const check of await get('.cl-choices input').all()) await check.uncheck();
    assert.ok(await get('.modal-foot .btn-primary').isDisabled());
    await get('.cl-choices input[value=temp]').check();
    await click('.modal-foot .btn-primary');
    await click('.cl-demo');
    await wait('.cl-row');
    assert.equal(await get('.cl-row').count(),2);
    assert.equal(await get('.cl-group[data-kind=cache]').count(),0);
    for (const lang of ['ko','en']) {
      await page.goto(new URL('?lang='+lang+'&mobile=1#/cleaner',base).href);
      await wait('.cl-choose');
      const [title,badge] = lang==='ko' ? ['저장 공간 정리','베타'] : ['Storage cleanup','Beta'];
      const heading = get('.tool-head h1');
      assert.ok((await heading.textContent()).startsWith(title));
      assert.equal(await heading.locator('.tool-badge').textContent(),badge);
      assert.equal(await page.title(),title+' ('+badge+') — Fileply');
      assert.match(await get('.cl-front-copy p').textContent(),lang==='ko' ? /30일 이상/ : /30 days/);
      for (const width of [390,320]) {
        await page.setViewportSize({width,height:820});
        const fits=async()=>{
          await wait('.cl-room');
          assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),lang+' overflow '+width);
        };
        await fits();
        assert.ok(await heading.locator('.tool-badge').isVisible(),lang+' badge '+width);
        await click('.cl-demo');
        await wait('.cl-row');
        await fits();
        assert.doesNotMatch(await get('.cl-room').innerText(),/\[object Object\]|undefined|NaN/);
        await click('.cl-options');
        await get('.cl-settings select').first().selectOption('180');
        await click('.modal-foot .btn-primary');
        await wait('.cl-empty');
        await click('.cl-options');
        await get('.cl-settings select').first().selectOption('30');
        await click('.modal-foot .btn-primary');
        await wait('.cl-row');
        await click('.cl-quick');
        await fits();
        await click('.cl-reset');
      }
    }
    assert.deepEqual(errors,[]);
    console.log('Cleaner UI passed: OPFS move, cancel, restore, typed purge, reload, ZIP, CSV, scan rules and mobile layouts.');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
