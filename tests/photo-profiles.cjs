const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const url = process.argv[2] || 'http://127.0.0.1:19743/';
(async () => {
  const b = await chromium.launch({channel:'chrome'});
  try {
    const p = await b.newPage({viewport:{width:1280,height:900}});
    p.setDefaultTimeout(12000);
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(url + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    const output = await p.evaluate(async () => {
      const file = await PS.sample.image(1200,1100);
      const data = [];
      for (const destination of ['passport','license','qnet','kuksiwon','history','korcham']) {
        const [{blob}] = await PS.run('photo-form',[file],{ destination, limit: 50, name: 'hidden', date: 'hidden' });
        const bmp = await createImageBitmap(blob);
        const header = new DataView(await blob.slice(0,20).arrayBuffer());
        data.push([destination,bmp.width,bmp.height,blob.size,header.getUint8(13) === 1 ? header.getUint16(14) : 0]);
        bmp.close();
      }
      try {
        await PS.run('photo-form',[await PS.sample.image(120,120)],{destination:'qnet'});
        throw Error('upscaled');
      } catch (e) { if (!e.message.includes('원본이 작')) throw e; }
      PS.go('photo-form',[file]);
      return data;
    });
    const expected = [[413,531,500000,300],[413,531,500000,300],[300,400,200000,300],
      [276,354,50000,200],[120,160,50000],[400,500,50000]];
    for (const [i,[name,w,h,size,dpi]] of output.entries()) {
      const [width,height,max,res] = expected[i];
      assert.deepEqual([w,h],[width,height],name);
      assert.ok(size<=max,name);
      if (res) assert.equal(dpi,res,name);
    }
    const select = p.locator('.work-side select').first();
    await select.selectOption('qnet');
    await p.waitForSelector('.preview-stage canvas[width="300"]');
    assert.equal(await p.locator('.work-side input[type=text]:visible').count(),0);
    assert.equal(await p.locator('.work-side input[type=number]:visible').count(),0);
    assert.equal(await p.locator('.work-side a:visible').count(),1);
    if (process.env.PROFILE_SHOT) await p.screenshot({path:process.env.PROFILE_SHOT});
    for (const width of [320,390,1024,1280]) {
      await p.setViewportSize({width,height:800});
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    await p.click('.work-side .btn-primary');
    await p.waitForSelector('.result-compare');
    assert.match(await p.innerText('.result-item'),/300 DPI/);
    assert.deepEqual(errors,[]);
    console.log('Submission profiles, actual JPEG dimensions, byte limits and JFIF density passed',output);
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
