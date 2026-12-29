// With playwright-core and Edge installed: node tests/media-regressions.cjs http://127.0.0.1:4173/ msedge
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const base = new URL(process.argv[2] || 'http://127.0.0.1:4173/');
const channel = process.argv[3] || (process.platform === 'win32' ? 'msedge' : 'chrome');

async function clip(page) {
  const data = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 90;
    const ctx = canvas.getContext('2d');
    const stream = canvas.captureStream(20);
    const movie = new MediaRecorder(stream, {mimeType:'video/webm;codecs=vp8'});
    const chunks = [];
    const done = new Promise((resolve,reject) => {
      movie.ondataavailable = event => chunks.push(event.data);
      movie.onstop = resolve;
      movie.onerror = event => reject(event.error);
    });
    try {
      movie.start();
      for (let i=0; i<20; i++) {
        ctx.fillStyle = i%2 ? 'red' : 'blue';
        ctx.fillRect(0,0,160,90);
        await new Promise(resolve => setTimeout(resolve,50));
      }
      movie.stop();
      await done;
      return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));
    } finally { stream.getTracks().forEach(track => track.stop()); }
  });
  return {name:'원본.webm',mimeType:'video/webm',buffer:Buffer.from(data)};
}

(async()=>{
  const browser = await chromium.launch({channel,args:['--enable-unsafe-swiftshader']});
  try {
    const p = await browser.newPage({serviceWorkers:'block'});
    p.setDefaultTimeout(30000);
    const errors = [], blocked = [];
    p.on('pageerror',e=>errors.push(e.message));
    await p.addInitScript(()=>{window.fileplyDesktop=true;});
    await p.route(/^https?:/,route=>{
      const url = new URL(route.request().url());
      if (url.origin === base.origin) return route.continue();
      blocked.push(url.pathname);
      return route.abort();
    });
    const go = id => p.goto(new URL('?dev&lang=ko#/'+id,base).href);
    await go('video-gif');
    await p.waitForFunction(()=>window.PS);
    const session = await p.context().newCDPSession(p);
    const {targetInfo} = await session.send('Target.getTargetInfo');
    const cdp = await browser.newBrowserCDPSession();
    await cdp.send('Browser.setDownloadBehavior',{
      behavior:'deny',eventsEnabled:true,browserContextId:targetInfo.browserContextId,
    });
    async function denied(button,status,filename) {
      const [download] = await Promise.all([p.waitForEvent('download'),p.locator(button).click()]);
      assert.match(download.suggestedFilename(),filename);
      assert.equal(await download.failure(),'canceled');
      assert.match(await p.locator(status).innerText(),/^다운로드를 요청했어요\./);
    }
    const pick = p.locator('.vg input[type=file]').first();
    const valid = await clip(p);
    await pick.setInputFiles(valid);
    await p.locator('.vg-save:enabled').waitFor();
    const start = p.locator('.vg input[name=start]'), end = p.locator('.vg input[name=end]');
    await start.fill('0.1');
    await end.fill('0.4');
    await p.locator('.vg select[name=fps]').selectOption('10');
    const original = await p.locator('.vg video').evaluate(v=>v.src);
    await pick.setInputFiles({name:'다른 영상.OGV',mimeType:'video/ogg',buffer:Buffer.from('invalid')});
    await p.locator('.vg-status').filter({hasText:/동영상·오디오 변환.*MP4/}).waitFor();
    assert.equal(await p.locator('.vg video').evaluate(v=>v.src),original);
    assert.equal(await start.inputValue(),'0.1');
    assert.equal(await end.inputValue(),'0.4');
    await denied('.vg-save','.vg-report',/^원본-0\.1s-0\.4s\.gif$/);
    await pick.setInputFiles({...valid,name:'교체.webm'});
    await p.locator('.vg-header strong').filter({hasText:'교체.webm'}).waitFor();
    assert.equal(await start.inputValue(),'0');
    assert.equal(await p.evaluate(url=>fetch(url).then(()=>false,()=>true),original),true);
    await go('image-gif');
    await p.locator('.ig .dropzone').waitFor();
    await p.evaluate(async()=>PS.drop([await PS.sample.image(160,90)]));
    await p.locator('.ig select[name=size]').selectOption('320');
    await p.locator('.ig select[name=duration]').selectOption('1');
    await denied('.ig-save','.ig-status',/\.gif$/);
    await go('model-viewer');
    await p.locator('.mv-ai-button:enabled').click();
    await p.locator('.mv-ai [data-mode=model]').click();
    await denied('.mv-ai .mv-accent','.ai-status',/\.glb$/);
    await p.keyboard.press('Escape');
    for (const id of ['ai-cutout','ai-enhance']) {
      await go(id);
      await p.locator('.tool-head h1').filter({hasText:id==='ai-cutout'?'AI 배경 제거':'AI 화질 개선'}).waitFor();
      await p.locator('[aria-controls=tool-help]').click();
      assert.match(await p.locator('#tool-help').innerText(),/원본과 비교/);
    }
    for (const id of ['media-convert','audio-edit']) {
      const message = await p.evaluate(async id=>{
        // One second of 8-bit mono PCM silence at 8 kHz.
        const header = Uint8Array.from(atob('UklGRmQfAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YUAfAAA='),c=>c.charCodeAt(0));
        const file = new File([header,new Uint8Array(8000).fill(128)],'소리.wav',{type:'audio/wav'});
        try { await PS.run(id,[file],{format:'mp3'}); }
        catch (error) { return error.message; }
      },id);
      assert.match(message,/미디어 변환 엔진.*인터넷 연결/);
    }
    assert.ok(blocked.some(path=>path.endsWith('/ffmpeg-core.js')));
    assert.deepEqual(errors,[]);
    console.log('Clip replacement, denied GIF and GLB downloads, AI help and offline media errors passed.');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
