// Run with Chrome, playwright-core and jszip against the local web build.
const { chromium } = require('playwright-core');
const Zip = require('jszip');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises'), path = require('node:path');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
const output = process.env.VIEWER_OUTPUT;
const gltf = b => JSON.parse(b.toString('utf8',20,20+b.readUInt32LE(12)));
(async () => {
  const browser = await chromium.launch({channel:process.argv[3] || 'chrome',args:['--enable-unsafe-swiftshader']});
  const p = await browser.newPage({viewport:{width:1280,height:860},serviceWorkers:'block'});
  p.setDefaultTimeout(120000);
  const errors = [], requests = [];
  p.on('pageerror',e => {console.error(e); errors.push(e.message);});
  p.on('request',r=>requests.push(r.url()));
  p.on('console',m => {
    if (/WebGL: INVALID|Shader Error/.test(m.text())) errors.push(m.text());
  });
  await p.route(/^https:/,r=>r.abort());
  const btn = title => p.locator('.mv button[title="'+title+'"]');
  const input = name => p.locator('.ga [name="'+name+'"]');
  const open = () => p.locator('.mv-game-button').click();
  const ready = () => p.locator('.ga .mv-accent:enabled').waitFor();
  const shot = async name => {
    if (!output) return;
    await p.waitForTimeout(260);
    await p.screenshot({path:path.join(output,name+'.png')});
  };
  const close = () => p.locator('.ga .mv-head button').click();
  async function save(ext) {
    const [file] = await Promise.all([p.waitForEvent('download'),p.locator('.ga .mv-accent').click()]);
    if (output) await file.saveAs(path.join(output,file.suggestedFilename()));
    assert.ok(file.suggestedFilename().endsWith(ext),file.suggestedFilename());
    await p.locator('.ga').waitFor({state:'detached'});
    return fs.readFile(await file.path());
  }
  try {
    await p.goto(base+'?lang=ko#/model-viewer');
    await p.locator('.mv-game-button:enabled').waitFor();
    await shot('game-viewer');
    assert.ok(!requests.some(s=>s.endsWith('/js/studio/game.js')));
    await open();
    await ready();
    assert.ok(!requests.some(s=>s.endsWith('/meshopt.js')));
    await shot('game-editor');
    await input('ratio').selectOption('0.5');
    await input('collision').selectOption('hull');
    await ready();
    const preview = await p.innerText('.ga-stats');
    const reduction = await p.innerText('.ga-reduced');
    await btn('원본').click();
    await btn('결과').click();
    await input('lod').check();
    assert.equal(await input('ratio').getAttribute('aria-label'),'LOD 미리보기');
    await input('prefab').check();
    await shot('game-unity');
    const unity = await Zip.loadAsync(await save('.zip'));
    assert.ok(unity.file('Editor/FileplyPrefab.cs'));
    assert.ok(unity.file('Model/Collider.glb'));
    const manifest = JSON.parse(await unity.file('Model/Fileply.json').async('text'));
    assert.equal(manifest.models.length,4);
    const [original, half] = manifest.models.map(m => m.triangles);
    assert.ok(original <= 20000 && half > 0 && half < original);
    assert.ok(preview.includes(original.toLocaleString('ko')+' → '+half.toLocaleString('ko')));
    assert.equal(reduction,'−'+Math.round((1-half/original)*1000)/10+'%');
    for (const model of manifest.models) {
      const data = gltf(await unity.file('Model/'+model.file).async('nodebuffer'));
      assert.ok(data.images.length >= 5 && data.materials.length > 3);
      assert.ok(data.nodes.length < 100);
    }
    await btn('프로그램별 내보내기').click();
    await p.locator('.mv-targets [data-app=unreal]').click();
    await ready();
    assert.equal(await btn('Unreal Engine').getAttribute('aria-pressed'),'true');
    assert.match(await p.innerText('.ga-stats'),/Nanite 적용 전 확인 · 반투명 재질/);
    await input('lod').uncheck();
    await input('collision').selectOption('box');
    await ready();
    const unreal = await Zip.loadAsync(await save('.zip'));
    const model = gltf(await unreal.file('Model/Model_LOD0.glb').async('nodebuffer'));
    assert.deepEqual(model.meshes.map(n=>n.name),['SM_Fileply','UCX_SM_Fileply_00']);
    await open();
    await btn('Godot').click();
    await input('collision').selectOption('capsule');
    await input('pivot').selectOption('custom');
    await ready();
    const stage = p.locator('.ga-stage canvas');
    await stage.click();
    await ready();
    await shot('game-custom');
    const godot = gltf(await save('.glb'));
    assert.ok(godot.nodes.some(n=>n.name?.endsWith('-convcolonly')));
    await open();
    await btn('스프라이트·아이콘').click();
    await input('directions').selectOption('8');
    await shot('game-sheet');
    const sheet = await save('.png');
    assert.equal(sheet.readUInt32BE(16),1024);
    assert.equal(sheet.readUInt32BE(20),512);
    await open();
    await btn('스프라이트·아이콘').click();
    await btn('단일 아이콘').click();
    const icon = await save('.png');
    assert.equal(icon.readUInt32BE(16),icon.readUInt32BE(20));
    await p.locator('.mv input[type=file]').setInputFiles({name:'floor.obj',mimeType:'text/plain',
      buffer:Buffer.from('v 0 0 0\nv 0 0 500\nv 500 0 500\nv 500 0 0\nf 1 2 3 4\n')});
    await p.locator('.mv-name strong',{hasText:'floor.obj'}).waitFor();
    await open();
    await btn('Godot').click();
    await input('nav').check();
    await ready();
    const floor = gltf(await save('.glb'));
    assert.ok(floor.nodes.some(n=>n.name?.endsWith('-navmesh')));
    assert.equal(floor.nodes.filter(n=>n.mesh!==undefined).length,2);
    await p.locator('.mv input[type=file]').setInputFiles(path.join(__dirname,'animated.gltf'));
    await btn('애니메이션 재생').click();
    await p.waitForFunction(() => Number(document.querySelector('.mv-timeline').value) > .01);
    await btn('애니메이션 일시 정지').click();
    await p.locator('.mv-clip').selectOption('1');
    await p.locator('.mv-speed').selectOption('0.5');
    await shot('game-animation');
    await open();
    await ready();
    const clip = gltf(await save('.glb'));
    assert.equal(clip.animations.length,2);
    for (const width of [320,390,768,1000,1180,1280]) {
      await p.setViewportSize({width,height:820});
      await open();
      await ready();
      if (width < 400) await shot('game-'+width);
      const overflow = () => p.evaluate(() => [...document.querySelectorAll('.mv-bar,.mv-dock,.mv-footer,.ga,.ga-body,.ga-layout,.ga-fields,.ga-tabs,.mv-animation')]
        .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>[el.className,el.clientWidth,el.scrollWidth]));
      assert.deepEqual(await overflow(),[]);
      await btn('스프라이트·아이콘').click();
      await input('split').check();
      assert.deepEqual(await overflow(),[]);
      if (width===390) {
        const z = await Zip.loadAsync(await save('.zip'));
        assert.equal(z.file(/png$/).length,8);
      } else await close();
    }
    assert.deepEqual(errors,[]);
    console.log('Game previews, LODs, Unity, Unreal, Godot, PNG sprites, animation and layouts verified.');
  } catch(e) {
    console.error((await p.locator('.mv').allInnerTexts()).join(' ').slice(-800));
    await shot('game-error');
    throw e;
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
