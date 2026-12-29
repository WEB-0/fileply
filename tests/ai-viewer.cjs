// Chrome, playwright-core and jszip: node tests/ai-viewer.cjs http://127.0.0.1:4179/
const { chromium } = require('playwright-core');
const Zip = require('jszip');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const base = new URL(process.argv[2] || 'http://127.0.0.1:4179/');
const output = process.env.VIEWER_OUTPUT;

function gltf(bytes) {
  assert.equal(bytes.toString('ascii',0,4), 'glTF');
  assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  return JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));
}

function checkStatic(model) {
  assert.equal(model.meshes.length, 1);
  assert.equal(model.nodes.filter(n => n.mesh !== undefined).length, 1);
  assert.equal(model.animations?.length || 0, 0);
  assert.equal(model.skins?.length || 0, 0);
  assert.ok(model.nodes.every(n => n.skin === undefined && !n.weights?.length));
  assert.ok(model.meshes[0].primitives.length);
  for (const primitive of model.meshes[0].primitives) {
    assert.ok(model.accessors[primitive.attributes.POSITION].count >= 3);
    assert.ok(!primitive.targets?.length && !Object.keys(primitive.attributes).some(k => /^(JOINTS|WEIGHTS)_/.test(k)));
  }
}

(async () => {
  const browser = await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
  const p = await browser.newPage({viewport:{width:1280,height:860},serviceWorkers:'block'});
  p.setDefaultTimeout(16000);
  const errors = [], external = [];
  p.on('pageerror', e => errors.push(e.message));
  p.on('console', m => { if (/WebGL: INVALID|Shader Error/.test(m.text())) errors.push(m.text()); });
  await p.route(/^https?:/, route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin === base.origin) return route.continue();
    if (/tripo|meshy/i.test(url.hostname) || req.method() !== 'GET') external.push(req.url());
    return route.abort();
  });
  const dialog = p.locator('.mv-ai');
  const open = () => p.locator('.mv-ai-button:enabled').click();
  const mode = key => dialog.locator('[data-mode="'+key+'"]').click();
  const link = async () => new URL(await dialog.locator('.ai-visit').getAttribute('href'));
  const shot = async name => {
    if (output) await p.screenshot({path:path.join(output,'ai-'+name+'.png')});
  };
  async function save(ext) {
    const [file] = await Promise.all([p.waitForEvent('download'), dialog.locator('.mv-accent').click()]);
    assert.ok(file.suggestedFilename().endsWith(ext), file.suggestedFilename());
    if (output) await file.saveAs(path.join(output,file.suggestedFilename()));
    const data = await fs.readFile(await file.path());
    assert.ok(await dialog.isVisible());
    return data;
  }
  try {
    await p.goto(new URL('?lang=ko#/model-viewer',base).href);
    await open();
    assert.match((await link()).origin, /^https:\/\/(?:[\w-]+\.)*tripo(?:3d)?\.ai$/);
    await shot('model');
    checkStatic(gltf(await save('.glb')));
    await dialog.locator('[data-provider=meshy]').click();
    assert.match((await link()).origin, /^https:\/\/(?:[\w-]+\.)*meshy\.ai$/);
    await mode('views');
    await shot('views');
    const zip = await Zip.loadAsync(await save('.zip'));
    const images = zip.file(/\.png$/i);
    assert.equal(images.length, 4);
    const seen = new Set();
    for (const image of images) {
      const data = await image.async('base64');
      seen.add(data);
      const dims = await p.evaluate(async b64 => {
        const blob = await (await fetch('data:image/png;base64,'+b64)).blob();
        const bitmap = await createImageBitmap(blob);
        const ctx = new OffscreenCanvas(64,64).getContext('2d');
        ctx.drawImage(bitmap,0,0,64,64);
        const pixels = new Uint32Array(ctx.getImageData(0,0,64,64).data.buffer);
        return [bitmap.width, bitmap.height, new Set(pixels).size > 1];
      }, data);
      assert.deepEqual(dims,[1024,1024,true],image.name);
    }
    assert.equal(seen.size,4,'the four directions must differ');
    await mode('motion');
    const select = name => dialog.locator('select[name="'+name+'"]');
    for (const motion of ['spin','rock','float']) await select('motion').selectOption(motion);
    for (const seconds of ['2','4','8','6']) await select('seconds').selectOption(seconds);
    await shot('motion');
    const animation = await save('.glb');
    assert.equal(gltf(animation).animations.length,1);
    await dialog.locator('.mv-head button').click();
    await p.locator('.mv input[type=file]').setInputFiles({name:'float.glb',mimeType:'model/gltf-binary',buffer:animation});
    await p.locator('.mv-name strong',{hasText:'float.glb'}).waitFor();
    await p.locator('.mv-timeline').waitFor();
    assert.equal(await p.locator('.mv-clip option').count(), 1);
    assert.equal(Number(await p.locator('.mv-timeline').getAttribute('max')), 6);
    await p.setViewportSize({width:320,height:740});
    await open();
    for (const key of ['model','views','motion']) {
      await mode(key);
      await shot('320-'+key);
      const issues = await p.evaluate(() => [...document.querySelectorAll(
        '.mv-bar,.mv-footer,.mv-ai,.mv-ai button,.mv-ai select,.mv-ai .ai-visit'
      )].filter(el => {
        const rect = el.getBoundingClientRect();
        return rect.width && (rect.left < -1 || rect.right > innerWidth+1 || el.scrollWidth > el.clientWidth+1);
      }).map(el => [el.className,el.clientWidth,el.scrollWidth]));
      assert.deepEqual(issues,[],key);
    }
    await mode('model');
    checkStatic(gltf(await save('.glb'))); // Strip the clip on a fresh static export.
    assert.deepEqual(external,[]);
    assert.deepEqual(errors,[]);
    console.log('AI model, four views, local motion, provider isolation and mobile layout passed.');
  } catch (e) {
    await shot('error');
    throw e;
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
