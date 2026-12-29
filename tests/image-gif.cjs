// Chrome + playwright-core: node tests/image-gif.cjs http://127.0.0.1:4179/
const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const base = new URL(process.argv[2] || 'http://127.0.0.1:4179/');
const output = process.env.VIEWER_OUTPUT;
const desktop = process.env.FILEPLY_DESKTOP === '1';

async function sample(page,name,width,height,color) {
  const data = await page.evaluate(({width,height,color}) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = color;
    ctx.fillRect(0,0,width,height);
    // Detail away from the center makes the single-image motion observable.
    ctx.fillStyle = 'white';
    ctx.fillRect(width*.22,height*.18,width*.1,height*.64);
    ctx.fillStyle = 'black';
    ctx.fillRect(width*.72,height*.28,width*.1,height*.44);
    return canvas.toDataURL('image/png').split(',')[1];
  },{width,height,color});
  return {name,mimeType:'image/png',buffer:Buffer.from(data,'base64')};
}

async function decode(page,bytes) {
  assert.equal(bytes.toString('ascii',0,6),'GIF89a');
  assert.equal(bytes.at(-1),0x3b);
  return page.evaluate(async encoded => {
    const data = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    const decoder = new ImageDecoder({type:'image/gif',data});
    try {
      await decoder.tracks.ready;
      const {frameCount,repetitionCount} = decoder.tracks.selectedTrack;
      const ctx = new OffscreenCanvas(64,64).getContext('2d',{willReadFrequently:true});
      let first, changed = false;
      const frames = [];
      for (let frameIndex = 0; frameIndex < frameCount; frameIndex++) {
        const {image} = await decoder.decode({frameIndex});
        ctx.drawImage(image,0,0,64,64);
        const pixels = ctx.getImageData(0,0,64,64).data;
        first ??= pixels;
        if (pixels.some((v,i) => Math.abs(v-first[i]) > 32)) changed = true;
        const center = (32*64+32)*4;
        frames.push({width:image.displayWidth,height:image.displayHeight,us:image.duration,
          red:pixels[center],blue:pixels[center+2]});
        image.close();
      }
      return {frames,changed,loops:repetitionCount === Infinity};
    } finally { decoder.close(); }
  },bytes.toString('base64'));
}

(async () => {
  const browser = await chromium.launch({channel:process.argv[3] || 'chrome'});
  const p = await browser.newPage({viewport:{width:1280,height:860},serviceWorkers:'block'});
  p.setDefaultTimeout(16000);
  const errors = [], uploads = [];
  p.on('pageerror',e => errors.push(e.message));
  await p.route(/^https?:/,route => {
    const req = route.request();
    if (req.method() !== 'GET') uploads.push(req.url());
    return new URL(req.url()).origin === base.origin ? route.continue() : route.abort();
  });
  const app = p.locator('.ig');
  const input = app.locator('input[type=file]').first();
  const frames = app.locator('.ig-frame');
  const preview = app.locator('.ig-preview canvas');
  const choose = (key,value) => app.locator('select[name="'+key+'"]').selectOption(value);
  const act = (i,key) => frames.nth(i).locator('[data-act="'+key+'"]').click();
  const shot = async name => {
    if (output) await p.screenshot({path:path.join(output,'image-gif-'+name+'.png'),fullPage:true});
  };
  async function save(effect,width,height,seconds) {
    await choose('effect',effect);
    await choose('duration',String(seconds));
    await choose('size','320');
    await preview.waitFor({state:'visible'});
    await shot(effect);
    const [file] = await Promise.all([
      p.waitForEvent('download',{timeout:45000}),app.locator('.ig-save').click(),
    ]);
    assert.match(file.suggestedFilename(),/\.gif$/i);
    if (output) await file.saveAs(path.join(output,'image-'+effect+'.gif'));
    const result = await decode(p,await fs.readFile(await file.path()));
    assert.ok(result.loops && result.changed,effect+' should loop with moving frames');
    assert.ok(result.frames.every(f => f.width === width && f.height === height && f.us > 0));
    assert.equal(result.frames.reduce((sum,f) => sum+f.us,0),seconds*1e6*await frames.count());
    return result.frames;
  }
  try {
    if (desktop) await p.addInitScript(() => { window.fileplyDesktop = true; });
    await p.goto(new URL('?lang=ko#/image-gif',base).href);
    assert.equal(await p.evaluate(() => window.fileplyDesktop === true),desktop);
    await app.waitFor({state:'visible'});
    assert.equal(await app.locator('.ig-save:visible:enabled').count(),0);
    await input.setInputFiles({name:'invalid.txt',mimeType:'text/plain',buffer:Buffer.from('invalid')});
    await p.locator('.toast').first().waitFor({state:'visible'});
    assert.equal(await frames.count(),0);
    const red = await sample(p,'red.png',640,320,'#ee1717');
    const blue = await sample(p,'blue.png',320,640,'#1717ee');
    await input.setInputFiles([red,blue]);
    await frames.nth(1).waitFor({state:'visible'});
    await choose('ratio','square');
    await act(0,'right');
    const cut = await save('cut',320,320,.5);
    assert.ok(cut[0].blue > 200 && cut.at(-1).red > 200,'move right should place blue before red');
    assert.equal(cut.filter(f => f.blue > f.red).reduce((sum,f) => sum+f.us,0),500000);
    await act(1,'left');
    const fade = await save('fade',320,320,.5);
    assert.ok(fade[0].red > 200,'move left should restore the red first slide');
    assert.ok(fade.some(f => f.red > 60 && f.blue > 60),'fade must include a blended frame');
    await p.setViewportSize({width:320,height:760});
    await shot('mobile');
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1));
    await act(1,'remove');
    await frames.nth(1).waitFor({state:'detached'});
    assert.equal(await frames.count(),1);
    await choose('ratio','original');
    await save('zoom',320,160,2);
    await save('pan',320,160,2);
    assert.deepEqual(errors,[]);
    assert.deepEqual(uploads,[]);
    console.log('Single-image zoom and pan, reordered slide cuts and fades, GIF timing, looping and mobile layout passed.');
  } catch (error) {
    await shot('error');
    throw error;
  } finally { await browser.close(); }
})().catch(error => {console.error(error);process.exitCode = 1;});
