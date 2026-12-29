// Chrome + playwright-core: node tests/video-gif.cjs http://127.0.0.1:4179/
const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const base = new URL(process.argv[2] || 'http://127.0.0.1:4179/');
const output = process.env.VIEWER_OUTPUT;
const desktop = process.env.FILEPLY_DESKTOP === '1';

async function movie(page) {
  // Canvas-only recording. MediaRecorder WebM can report an infinite duration
  // until the last frame has been found, unlike a pre-indexed video file.
  const bytes = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const ctx = canvas.getContext('2d');
    const stream = canvas.captureStream(30);
    const recorder = new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8'});
    const chunks = [];
    recorder.ondataavailable = e => chunks.push(e.data);
    const done = new Promise((resolve,reject) => {
      recorder.onstop = resolve;
      recorder.onerror = e => reject(e.error);
    });
    recorder.start();
    const start = performance.now();
    for (let ms = 0; ms < 3100; ms = performance.now()-start) {
      ctx.fillStyle = ms < 1000 ? '#ed1010' : ms < 2000 ? '#10ed10' : '#1010ed';
      ctx.fillRect(0,0,640,360);
      ctx.fillStyle = 'white';
      ctx.fillRect(Math.round(ms*.19),32,32,32);
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
    recorder.stop();
    await done;
    stream.getTracks().forEach(track => track.stop());
    return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));
  });
  return {name:'colors.webm',mimeType:'video/webm',buffer:Buffer.from(bytes)};
}

async function checkGif(page,bytes) {
  assert.equal(bytes.toString('ascii',0,6),'GIF89a');
  assert.equal(bytes.at(-1),0x3b);
  const {frames,loops} = await page.evaluate(async encoded => {
    const decoder = new ImageDecoder({type:'image/gif',data:Uint8Array.from(atob(encoded),c => c.charCodeAt(0))});
    try {
      await decoder.tracks.ready;
      const {frameCount,repetitionCount} = decoder.tracks.selectedTrack;
      const ctx = new OffscreenCanvas(320,180).getContext('2d',{willReadFrequently:true});
      const frames = [];
      for (let frameIndex = 0; frameIndex < frameCount; frameIndex++) {
        const {image} = await decoder.decode({frameIndex});
        ctx.drawImage(image,0,0);
        const [r,g,b] = ctx.getImageData(160,90,1,1).data;
        const stripe = ctx.getImageData(0,24,320,1).data;
        const x = stripe.findIndex((v,i) => i%4 === 0 && v > 200)/4;
        frames.push({width:image.displayWidth,height:image.displayHeight,us:image.duration,r,g,b,x});
        image.close();
      }
      return {frames,loops:repetitionCount === Infinity};
    } finally { decoder.close(); }
  },bytes.toString('base64'));
  assert.ok(loops);
  assert.equal(frames.length,12);
  assert.ok(frames.every(f => f.width === 320 && f.height === 180 && f.us === 100000));
  assert.equal(frames.reduce((sum,f) => sum+f.us,0),1200000);
  assert.ok(frames.every(f => f.r < 60),'red opening must be trimmed');
  assert.ok(frames.slice(0,3).every(f => f.g > 200 && f.b < 60),'clip must begin in green');
  assert.ok(frames.slice(-3).every(f => f.b > 200 && f.g < 60),'clip must end in blue');
  assert.ok(frames.every(f => f.x >= 0) && frames.at(-1).x-frames[0].x > 70,'white marker must travel');
}

(async () => {
  const browser = await chromium.launch({channel:process.argv[3] || 'chrome'});
  const p = await browser.newPage({viewport:{width:1280,height:860},serviceWorkers:'block'});
  p.setDefaultTimeout(16000);
  const errors = [], uploads = [], downloads = [];
  p.on('pageerror',e => errors.push(e.message));
  p.on('download',d => downloads.push(d.suggestedFilename()));
  await p.route(/^https?:/,route => {
    const req = route.request();
    if (req.method() !== 'GET') uploads.push(req.url());
    return new URL(req.url()).origin === base.origin ? route.continue() : route.abort();
  });
  const app = p.locator('.vg');
  const video = app.locator('video:visible');
  const save = app.locator('.vg-save');
  const loop = app.locator('.vg-loop');
  const choose = (key,value) => app.locator('select[name="'+key+'"]').selectOption(value);
  const setTime = async (key,value) => {
    const field = app.locator('input[type=number][name="'+key+'"]');
    await field.fill(String(value));
    await field.blur();
    assert.equal(Number(await field.inputValue()),value);
  };
  const shot = async name => {
    if (output) await p.screenshot({path:path.join(output,'video-gif-'+name+'.png'),fullPage:true});
  };
  try {
    if (desktop) await p.addInitScript(() => { window.fileplyDesktop = true; });
    await p.goto(new URL('?lang=ko#/video-gif',base).href);
    assert.equal(await p.evaluate(() => window.fileplyDesktop === true),desktop);
    await app.waitFor({state:'visible'});
    assert.equal(await app.locator('.vg-save:visible:enabled').count(),0);
    const source = await movie(p);
    if (output) await fs.writeFile(path.join(output,source.name),source.buffer);
    const upload = app.locator('input[type=file]').first();
    await upload.setInputFiles({...source,buffer:Buffer.from('broken')});
    await app.locator('.vg-status').filter({hasText:/열 수 없/}).waitFor();
    assert.ok(!await save.isVisible());
    await upload.setInputFiles(source);
    await video.waitFor({state:'visible'});
    await app.locator('.vg-save:enabled').waitFor();
    const bounds = await app.locator('.vg-track canvas').boundingBox();
    const middle = bounds.y+bounds.height/2;
    await p.mouse.click(bounds.x+bounds.width/2,middle);
    await p.waitForFunction(()=>{
      const v = document.querySelector('.vg video');
      return !v.seeking && Math.abs(v.currentTime/v.duration-.5)<.02;
    });
    for (const [offset,distance,name] of [[-8,.2,'start'],[bounds.width+8,-.2,'end']]) {
      await p.mouse.move(bounds.x+offset,middle);
      await p.mouse.down();
      await p.mouse.move(bounds.x+offset+bounds.width*distance,middle,{steps:5});
      await p.mouse.up();
      const position = Number(await app.locator('input[name="'+name+'"]').inputValue());
      const duration = await video.evaluate(v => v.duration);
      assert.ok(Math.abs(position/duration-(distance>0?.2:.8))<.03,'drag '+name);
    }
    await setTime('start',2.2);
    await setTime('end',1.8);
    assert.ok(await save.isDisabled() && await loop.isDisabled());
    await app.getByRole('button',{name:'전체 구간'}).click();
    await choose('size','640');
    await choose('fps','24');
    await save.click();
    await app.locator('.vg-cancel').click();
    await app.locator('.vg-save:enabled').waitFor();
    assert.equal(downloads.length,0);

    await choose('size','320');
    await choose('fps','10');
    await setTime('end',2.6);
    await setTime('start',1.4);
    await loop.click();
    // Inspect the actual player time, including a wrap inside the chosen interval.
    const wrapped = await video.evaluate(async v => {
      const deadline = performance.now()+5000;
      let previous = 0;
      while (performance.now() < deadline) {
        await new Promise(resolve => requestAnimationFrame(resolve));
        if (v.paused || v.seeking) continue;
        if (previous > 2.25 && v.currentTime >= 1.35 && v.currentTime < 1.75) return true;
        previous = v.currentTime;
      }
      return false;
    });
    assert.ok(wrapped,'preview should repeat the trimmed segment');
    await loop.click();
    assert.ok(await video.evaluate(v => v.paused));
    await shot('clip');
    await p.setViewportSize({width:320,height:760});
    await shot('mobile');
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1));
    const [file] = await Promise.all([p.waitForEvent('download',{timeout:45000}),save.click()]);
    assert.match(file.suggestedFilename(),/\.gif$/i);
    if (output) await file.saveAs(path.join(output,'video-clip.gif'));
    await checkGif(p,await fs.readFile(await file.path()));
    assert.equal(downloads.length,1);
    await p.setViewportSize({width:1280,height:860});
    await p.goto(new URL('?lang=ko#/video-edit',base).href);
    await p.locator('.simple[data-tool="video-edit"] input[type=file]').first().setInputFiles(source);
    const transfer = p.getByRole('button',{name:'이 구간을 GIF로'});
    await transfer.waitFor();
    const caption = p.getByLabel('하단 문구 (선택)');
    await caption.fill('caption');
    await transfer.waitFor({state:'hidden'});
    await caption.fill('');
    await transfer.waitFor();
    await p.getByLabel('시작 (초)',{exact:true}).fill('0.75');
    await p.getByLabel('종료 (0은 끝까지)').fill('2.15');
    await transfer.click();
    await app.locator('.vg-save:enabled').waitFor();
    assert.equal(await app.locator('input[name=start]').inputValue(),'0.75');
    assert.equal(await app.locator('input[name=end]').inputValue(),'2.15');
    assert.deepEqual(errors,[]);
    assert.deepEqual(uploads,[]);
    console.log('Video clip preview, cancellation, GIF content, frame timing, looping and mobile layout passed.');
  } catch (error) {
    await shot('error');
    throw error;
  } finally { await browser.close(); }
})().catch(error => {console.error(error);process.exitCode = 1;});
