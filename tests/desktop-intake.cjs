const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:19743/';

(async()=>{
  const b = await chromium.launch({channel:'chrome'});
  try {
    for (const lang of ['ko','en']) {
      const p = await b.newPage({viewport:{width:1280,height:720},reducedMotion:'no-preference'});
      p.setDefaultTimeout(18000);
      const errors = [];
      p.on('pageerror',e=>errors.push(e.message));
      await p.goto(base+'?lang='+lang+'&dev');
      await p.waitForFunction(()=>window.PS);
      const folder = p.locator('.file-stack');
      await folder.evaluate(img=>img.decode());
      await p.waitForSelector('.folder-model.layered .folder-cover');
      assert.equal(await p.locator('.folder-model .part').count(), 5);
      assert.ok(await folder.evaluate(img=>img.currentSrc.endsWith('assets/folder/still.webp')));
      await p.emulateMedia({reducedMotion:'reduce'});
      await folder.waitFor({state:'visible'});
      assert.equal(await p.locator('.folder-model .part:visible').count(), 0);
      await p.hover('.folder-pick');
      assert.equal(await folder.evaluate(img=>getComputedStyle(img).transform),'none');
      const event = p.waitForEvent('filechooser');
      await p.click('.folder-pick');
      const chooser = await event;
      assert.ok(chooser.isMultiple());
      await chooser.setFiles({name:'sample.pdf',mimeType:'application/pdf',buffer:Buffer.from('sample')});
      await p.waitForSelector('.desk-tasks [data-tool=edit]');
      // Start with an empty tray. Deselecting would keep sample.pdf in Work files.
      await p.emulateMedia({reducedMotion:'no-preference'});
      await p.reload();
      await p.waitForFunction(()=>window.PS);
      const send = (selector,kind,name) => p.evaluate(async({selector,kind,name})=>{
        const dt = new DataTransfer();
        if (name) dt.items.add(await PS.sample.image(500,320,{name,type:'image/png'}));
        else dt.setData('text/plain','plain text');
        const flags = {bubbles:true,cancelable:true};
        const e = kind==='paste' ? new ClipboardEvent(kind,{...flags,clipboardData:dt})
          : new DragEvent(kind,{...flags,dataTransfer:dt});
        document.querySelector(selector).dispatchEvent(e);
        return e.defaultPrevented;
      },{selector,kind,name});
      // One file is the title of the page. Several are listed below it.
      const files = ()=>p.evaluate(()=>{
        const list = [...document.querySelectorAll('.desk-open')];
        return (list.length ? list : [document.querySelector('.desk h1')]).map(el=>el.textContent);
      });
      assert.equal(await send('body','paste'),false);
      assert.equal(await send('.search-inp','paste','ignored.png'),false);
      await p.fill('.search-inp','image');
      await send('.tool-link','dragover','x.png');
      assert.ok(await p.locator('.home-drop').isVisible());
      await send('body','dragleave');
      assert.ok(await p.locator('.home-drop').isHidden());
      await send('.tool-link','dragover','x.png');
      await send('.tool-link','drop','x.png');
      assert.deepEqual(await files(),['x.png']);
      assert.equal(await p.inputValue('.search-inp'),'image');
      await p.press('.search-inp','Escape');
      assert.equal(await send('body','paste','y.png'),true);
      await send('.studio-hero','drop','z.png');
      assert.deepEqual(await files(),['x.png','y.png','z.png']);
      await p.click('#work-files');
      assert.equal(await send('.file-tray','paste','ignored.png'),false);
      await send('.file-tray','drop','in-tray.png');
      assert.equal(await p.locator('.tray-list li').count(),4);
      await p.keyboard.press('Escape');
      await p.click('.desk-tasks [data-tool=image-compress]');
      await p.locator('.fileitem').nth(3).waitFor();
      assert.equal(await p.locator('.home-drop').count(),0);
      await send('.tool-body','drop','editor.png');
      assert.equal(await p.locator('.fileitem').count(),5);
      await p.click('#brand');
      await p.waitForSelector('.hero-cta');
      await send('body','paste','fresh.png');
      assert.deepEqual(await files(),['fresh.png']);
      assert.deepEqual(errors,[]);
      console.log(lang,'drop, cancel, paste, dialog, editor and fresh selection passed');
      await p.close();
    }
  } finally {await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
