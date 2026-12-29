// All writes here go to the test browser's private origin, never the host picker.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const url=new URL('?lang=ko&cleanup=disk#/cleaner',process.argv[2] || 'http://127.0.0.1:4173/');
assert.equal(url.hostname,'127.0.0.1');

(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try {
    const p=await browser.newPage({serviceWorkers:'block'});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.setDefaultTimeout(8000);
    const get=s=>p.locator(s), click=s=>get(s).click(), wait=s=>get(s).first().waitFor();
    const select=name=>get('.cl-row').filter({hasText:name}).locator('input').check();
    const enter=name=>get('button.cl-disk-row').filter({hasText:name}).click();
    const approve=async()=>{
      assert.ok(await get('.cl-accept').isDisabled());
      await get('.cl-closed').check();
      await click('.cl-accept');
    };
    await p.addInitScript(()=>{
      const now=Date.now;
      Date.now=()=>now()+65*86400000;
      window.writes=0;
      window.showDirectoryPicker=async({mode})=>{
        if(mode!=='read') throw Error('Expected read access');
        const root=await (await navigator.storage.getDirectory()).getDirectoryHandle('Caches',{create:true});
        root.requestPermission=async({mode})=>{
          if(mode!=='readwrite') throw Error('Expected a separate write request');
          ++window.writes;
          return window.deny?'denied':'granted';
        };
        return root;
      };
      window.fixture=async(path,data)=>{
        let dir=await window.showDirectoryPicker({mode:'read'});
        const parts=path.split('/'), name=parts.pop();
        try {
          for(const part of parts) dir=await dir.getDirectoryHandle(part,{create:!!data});
          const file=await dir.getFileHandle(name,{create:!!data});
          if(data) {
            const writer=await file.createWritable();
            await writer.write(data);
            await writer.close();
          }
          return await (await file.getFile()).text();
        } catch(e) {
          if(e.name==='NotFoundError' && !data) return null;
          throw e;
        }
      };
    });
    const read=path=>p.evaluate(path=>fixture(path),path);
    const write=(path,data)=>p.evaluate(([path,data])=>fixture(path,data),[path,data]);
    const base='Element/Cache/Cache_Data/';
    const cache=base+'f_333abc', changed=base+'f_222222';
    const partial='Downloads/Setup.dmg.part';
    await p.goto(url.href);
    for(const path of [cache,changed,partial,'Downloads/Setup.dmg','Downloads/Resume.pdf.part',
      'Temp/credentials.tmp','Temp/file.tmp','Documents/record.pdf',base+'index'])
      await write(path,path);
    await wait('.cl-choose');
    assert.ok(await p.evaluate(()=>document.querySelector('#fileply-web-font')?.disabled !== false));
    const outgoing=[];
    p.on('request',r=>{
      const u=new URL(r.url());
      if (/^https?:$/.test(u.protocol) && u.origin!==url.origin) outgoing.push(u.origin);
    });
    await click('.cl-choose');
    await wait('.cl-tree');
    assert.equal(await get('.cl-row,.cl-hold,.cl-purge').count(),0);
    assert.match(await get('.cl-usage-review strong').innerText(),/4개/);
    await enter('Element');
    assert.match(await get('.cl-usage-review strong').innerText(),/2개/);
    await write(changed,'external change');
    await write(base+'f_000000','new');
    await click('.cl-review-disk');
    await wait('.cl-row');
    assert.equal(await get('.cl-row').count(),1);
    assert.match(await get('.cl-list').innerText(),/f_333abc/);
    assert.equal(await get('.cl-quick,.cl-row input:checked').count(),0);
    await select('f_333abc');
    await click('.cl-hold');
    await click('.modal-foot button:first-child');
    assert.equal(await p.evaluate(()=>writes),0);
    assert.equal(await read(cache),cache);
    await click('.cl-hold');
    await approve();
    await wait('.cl-restore');
    assert.equal(await read(cache),null);
    assert.equal(await read(changed),'external change');
    assert.equal(await read(base+'f_000000'),'new');
    assert.equal(await read('Temp/file.tmp'),'Temp/file.tmp');
    await select('f_333abc');
    await click('.cl-restore');
    await approve();
    await wait('.cl-back-usage');
    assert.equal(await read(cache),cache);

    await click('.cl-back-usage');
    await enter('Downloads');
    await click('.cl-review-disk');
    await wait('.cl-row');
    assert.equal(await get('.cl-row').count(),1);
    await select('Setup.dmg.part');
    await click('.cl-hold');
    await approve();
    await wait('.cl-restore');
    await select('Setup.dmg.part');
    assert.ok(await get('.cl-purge').isDisabled());
    await click('.cl-back-usage');
    await enter('Downloads');
    assert.match(await get('.cl-review-disk').innerText(),/보관함/);
    await click('.cl-review-disk');
    await select('Setup.dmg.part');
    await click('.cl-restore');
    await approve();
    await wait('.cl-back-usage');
    assert.equal(await read(partial),partial);

    await click('.cl-back-usage');
    await enter('Temp');
    await click('.cl-review-disk');
    await select('file.tmp');
    await click('.cl-hold');
    await approve();
    await wait('.cl-restore');
    await select('file.tmp');
    await click('.cl-purge');
    await get('.cl-confirm-word').fill('확인');
    assert.ok(await get('.cl-accept').isDisabled());
    await get('.cl-confirm-word').fill('삭제');
    await click('.cl-accept');
    await wait('.cl-back-usage');
    assert.equal(await read('Temp/file.tmp'),null);
    assert.equal(await read('Temp/credentials.tmp'),'Temp/credentials.tmp');
    assert.equal(await read('Documents/record.pdf'),'Documents/record.pdf');
    assert.equal(await get('.cl-row').count(),0);
    await click('.cl-back-usage');
    await p.evaluate(()=>{window.deny=true;});
    await click('.cl-review-disk');
    await select('f_000000');
    await click('.cl-hold');
    await approve();
    await wait('.cl-back-usage');
    assert.equal(await get('.cl-hold').count(),0);
    assert.equal(await read(base+'f_000000'),'new');
    await p.setViewportSize({width:320,height:700});
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    // Fast selection is limited to one app's generated caches. It cannot
    // select downloads, diagnostics, or candidates in a different category.
    await p.evaluate(async()=>{
      for(let i=0;i<55;i++) await fixture('Slack/Cache/Cache_Data/f_'+String(i).padStart(6,'0'),'x'.repeat(i+1));
    });
    await click('.cl-back-usage');
    await click('.cl-review-disk');
    await click('.cl-group[data-kind=slack]');
    await click('.cl-quick');
    assert.match(await get('.cl-picked').innerText(),/50개/);
    assert.ok(await get('.cl-row').first().locator('input').isChecked());
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await click('.cl-group[data-kind=downloads]');
    assert.equal(await get('.cl-quick, .cl-row input:checked').count(),0);
    assert.deepEqual(errors,[]);
    assert.deepEqual(outgoing,[]);
    console.log('Folder usage to scoped cleanup passed, including late changes, holding, restore, purge and denied write access.');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
