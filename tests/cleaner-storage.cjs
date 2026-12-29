// Real browser handles in a disposable, non-persistent Chrome context.
// Uses origin-private storage only. Never requests a local directory.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
(async()=>{
  if (new URL(base).hostname !== '127.0.0.1') throw new Error('Run this test on loopback.');
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage({serviceWorkers:'block'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(base+'tests/browser.html',{waitUntil:'domcontentloaded'});
    const result = await page.evaluate(async()=>{
      const store = await import('/js/core/cleaner-storage.js');
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(
        'cleaner-'+crypto.randomUUID(), {create:true});
      const sub = await dir.getDirectoryHandle('시험',{create:true});
      async function write(parent,name,data) {
        const file = await parent.getFileHandle(name,{create:true});
        const writer = await file.createWritable();
        await writer.write(data);
        await writer.close();
      }
      await write(sub,'첫 번째.tmp','Fileply synthetic');
      await write(sub,'another.log','temporary test');
      await write(sub,'empty.tmp','');
      await write(dir,'safe.txt','Keep this');
      const {entries} = await store.scanDirectory(dir);
      const selected = entries.filter(o=>o.path.startsWith('시험/'));
      const first = await store.holdFiles(dir,selected);
      const scan = await store.scanDirectory(dir);
      const restored = scan.held.find(h=>h.path.endsWith('첫 번째.tmp'));
      if (!restored) return {errors:first.failed.map(f=>f.reason),scan};
      await write(sub,'첫 번째.tmp','');
      const conflict = await store.restoreFiles(dir,[restored]);
      const current = (await store.scanDirectory(dir)).held;
      const held = current.find(h=>h.path.endsWith('another.log'));
      const back = await store.restoreFiles(dir,[held]);
      const empty = current.find(h=>h.path.endsWith('empty.tmp'));
      const purged = await store.purgeHeld(dir,[empty]);
      const fresh = await import('/js/core/cleaner-storage.js?fresh-browser');
      const last = await fresh.scanDirectory(dir);
      const blocked = await fresh.purgeHeld(dir,last.held);
      return {
        moved:first.moved.length, verified:scan.held.filter(o=>o.canPurge).length,
        conflict:conflict.failed[0].reason, restored:back.moved.length, purged:purged.moved.length,
        held:last.held.map(o=>o.path), blocked:blocked.failed.length,
        text:await Promise.all(last.entries.sort((a,b)=>a.path.localeCompare(b.path,'en')).map(o=>o.file.text())),
      };
    });
    assert.deepEqual(result,{
      moved:3, verified:3, conflict:'exists', restored:1, purged:1, held:['시험/첫 번째.tmp'],
      blocked:1, text:['Keep this','temporary test',''],
    });
    assert.deepEqual(errors,[]);
    console.log('Cleaner OPFS hold, empty conflict, restore, receipt-only purge and fresh session checks passed.');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
