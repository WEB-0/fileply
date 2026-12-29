// node tests/viewer-tools.cjs http://127.0.0.1:4173/  (playwright-core + local Chrome)
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
const output = process.env.VIEWER_OUTPUT;
const box = [
  'v 0 0 0','v 40 0 0','v 40 30 0','v 0 30 0',
  'v 0 0 20','v 40 0 20','v 40 30 20','v 0 30 20',
  'f 1 4 3 2','f 5 6 7 8','f 1 2 6 5','f 2 3 7 6','f 3 4 8 7','f 4 1 5 8','',
].join('\n');

(async () => {
  const browser = await chromium.launch({channel:process.argv[3] || 'chrome',args:['--enable-unsafe-swiftshader']});
  try {
    const p = await browser.newPage({viewport:{width:1280,height:810},serviceWorkers:'block'});
    p.setDefaultTimeout(120000);
    const errors = [];
    p.on('pageerror',e => errors.push(e.message));
    p.on('console',m => { if (/WebGL: INVALID|VALIDATE_STATUS|Shader Error/.test(m.text())) errors.push(m.text()); });
    await p.route(/^https?:\/\/(?!127\.0\.0\.1:|localhost:)/,r => r.abort());
    p.on('requestfailed',r => {
      if (r.url().startsWith(base)) console.warn('Local asset failed',r.url(),r.failure());
    });
    await p.goto(base + '?lang=ko#/model-viewer');
    const btn = title => p.locator('.mv button[title="' + title + '"]');
    const app = id => p.locator('[data-app="' + id + '"]');
    const close = () => p.locator('dialog .mv-head button').click();
    const save = p.locator('dialog .mv-accent');
    const snap = async name => {
      if (output) {
        await p.waitForTimeout(160);
        await p.screenshot({path:path.join(output,name+'.png')});
      }
    };
    async function get(button, extension) {
      const [event] = await Promise.all([p.waitForEvent('download'),button.click()]);
      const filename = event.suggestedFilename();
      assert.ok(filename.endsWith('.' + extension),filename);
      if (output) await event.saveAs(path.join(output,filename));
      const bytes = await fs.readFile(await event.path());
      assert.ok(bytes.length > 60);
      return bytes;
    }
    const pick = (name,buffer) => p.locator('.mv input[type=file]').setInputFiles({name,buffer,mimeType:'application/octet-stream'});
    await btn('단면 보기').click();
    await snap('section');
    await btn('단면 내보내기').click();
    await snap('cad');
    await close();
    await btn('와이어프레임').click();
    const sheet = await get(btn('3면도 PDF'),'pdf');
    assert.ok(sheet.toString('ascii',0,5) === '%PDF-');
    assert.equal(await btn('단면 보기').getAttribute('aria-pressed'),'true');
    await btn('프로그램별 내보내기').click();
    await snap('blender');
    const glb = await get(save,'glb');
    const gltf = JSON.parse(glb.toString('utf8',20,20 + glb.readUInt32LE(12)));
    assert.ok(gltf.materials.length > 4 && gltf.images.length > 0);
    assert.ok(gltf.images.every(i => !i.uri && i.bufferView !== undefined));
    await pick('box.obj',Buffer.from(box));
    await p.locator('.mv-name strong',{hasText:'box.obj'}).waitFor();
    assert.ok(await p.locator('.mv-section').isHidden());
    await btn('거리 측정').click();
    await btn('정면').click();
    const canvas = p.locator('.mv-canvas');
    const {width,height} = await canvas.boundingBox();
    // Viewer's front-fit vertical margin, at this width, leaves a 94% usable span.
    const halfY = (height-18-75)*.47;
    for (const direction of [-1,1]) {
      await canvas.click({position:{x:width/2 + direction*(halfY*4/3-4),y:height/2-28.5-halfY+4}});
    }
    const reading = p.locator('.mv-readout');
    assert.match(await reading.innerText(),/40 mm/);
    await snap('distance');
    await btn('확대').click();
    await btn('측면').click();
    assert.match(await reading.innerText(),/40 mm/);
    await p.locator('.mv-settings select').first().selectOption('10');
    assert.match(await reading.innerText(),/400 mm/);
    await btn('다시 측정').click();
    assert.ok(await p.locator('.mv-annotation').isHidden());
    await p.locator('.mv-settings select').first().selectOption('1');
    await btn('처음 시점으로').click();
    await btn('단면 보기').click();
    await btn('Z').click();
    await p.locator('.mv-section input[type=number]').fill('6');
    await p.locator('.mv-section input[type=number]').press('Enter');
    assert.equal(await p.locator('.mv-section input[type=range]').inputValue(),'300');
    await btn('절단 방향 반전').click();
    await snap('section-box');
    await btn('단면 내보내기').click();
    assert.match(await p.innerText('.mv-report'),/닫힘 1 · 열림 0/);
    const dxf = await get(save,'dxf');
    assert.ok(dxf.includes('LWPOLYLINE'));
    await btn('프로그램별 내보내기').click();
    await app('laser').click();
    const svg = await get(save,'svg');
    assert.match(svg.toString(),/width="40mm" height="30mm"/);
    await btn('프로그램별 내보내기').click();
    await app('printer').click();
    assert.match(await p.innerText('.mv-report'),/검사 통과/);
    const mf = await get(save,'3mf');
    assert.ok(mf.includes('3D/3dmodel.model'));
    await btn('프로그램별 내보내기').click();
    await app('freecad').click();
    const step = await get(save,'step');
    assert.ok(step.includes('FACETED_BREP('));
    await btn('프로그램별 내보내기').click();
    await app('onshape').click();
    await p.locator('.mv-types button[title="STL"]').click();
    const stl = await get(save,'stl');
    assert.equal(stl.readUInt32LE(80),12);
    await pick('printed.stl',stl);
    await p.locator('.mv-name strong',{hasText:'printed.stl'}).waitFor();
    assert.match(await p.innerText('.mv-metrics'),/40 × 20 × 30 mm/);
    await pick('tall.obj',Buffer.from(box.replaceAll(' 30 ', ' 258 ')));
    await p.locator('.mv-name strong',{hasText:'tall.obj'}).waitFor();
    await btn('프로그램별 내보내기').click();
    await app('printer').click();
    const caption = p.locator('.mv-caption');
    assert.match(await caption.innerText(),/P2S · 크기 초과 \(Z\)/);
    await snap('p2s');
    await btn('P3C').click();
    assert.match(await caption.innerText(),/P3C · 크기 범위 안/);
    assert.ok(await p.locator('.mv-volume input').isHidden());
    await btn('P2S').click();
    await p.locator('.mv-volume input').check();
    assert.match(await p.innerText('.mv-volume'),/255 mm/);
    await p.locator('.mv-types button[title="STL"]').click();
    await pickAfterExport(await get(save,'stl'));
    async function pickAfterExport(bytes) {
      await pick('fit.stl',bytes);
      await p.locator('.mv-name strong',{hasText:'fit.stl'}).waitFor();
      assert.match(await p.innerText('.mv-metrics'),/× 255 mm/);
    }
    await btn('거리 측정').click();
    for (const width of [390,320,720,1024]) {
      await p.setViewportSize({width,height:844});
      await snap('measure-'+width);
      await btn('단면 보기').click();
      await snap('section-'+width);
      await btn('프로그램별 내보내기').click();
      await app('freecad').click();
      await app('printer').click();
      await snap('dialog-'+width);
      const overflow = await p.evaluate(() => [...document.querySelectorAll('.mv-bar,.mv-dock,.mv-footer,.mv-section,.mv-export')]
        .filter(el => el.scrollWidth > el.clientWidth+1).map(el => [el.className,el.clientWidth,el.scrollWidth]));
      assert.deepEqual(overflow,[]);
      await close();
      await btn('거리 측정').click();
    }
    assert.deepEqual(errors,[]);
    console.log('Distance, source units, XYZ section, 3-view PDF, app exports and mobile layout passed.');
  } finally { await browser.close(); }
})().catch(e => {console.error(e);process.exitCode=1});
