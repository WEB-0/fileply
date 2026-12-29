// Run against the static site with playwright-core and Chrome. No network assets needed.
// Set FILEPLY_DESKTOP=1 to run the full suite with the desktop workspace flag.
// For all decoders install jszip@3.10.1, occt-import-js@0.0.23 and rhino3dm@8.4.0
// and run FILEPLY_CAD=1 node tests/model-viewer.cjs http://127.0.0.1:4173/
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const fixtures = require('./viewer-fixtures.cjs');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
const desktop = process.env.FILEPLY_DESKTOP === '1';
const viewerScript = new URL('js/studio/model-viewer.js',base).href;
const triangle = 'v 0 0 0\nv 10 0 0\nv 0 8 2\nf 1 2 3\n';

async function checkCAD(page, pick) {
  const path = require('node:path');
  const Zip = require('jszip');
  const rhino = await require('rhino3dm')();
  const occtDir = path.dirname(require.resolve('occt-import-js'));
  const rhinoDir = path.dirname(require.resolve('rhino3dm'));
  // Intercept the same URLs the workers use in production. Only the pinned
  // decoder files are allowed and all file parsing happens in the browser.
  const assets = new Map([
    ['jszip@3.10.1/dist/jszip.min.js', require.resolve('jszip/dist/jszip.min.js')],
    ...['occt-import-js.js','occt-import-js.wasm'].map(f => ['occt-import-js@0.0.23/dist/' + f, path.join(occtDir, f)]),
    ...['rhino3dm.min.js','rhino3dm.wasm'].map(f => ['rhino3dm@8.4.0/' + f, path.join(rhinoDir, f)]),
  ]);
  for (const [asset, file] of assets) {
    await page.route('https://cdn.jsdelivr.net/npm/' + asset, r => r.fulfill({
      path:file, headers:{'access-control-allow-origin':'*'},
    }));
  }
  async function verify(name, data, size, triangles) {
    await pick(name, data);
    await page.locator('.mv-name strong', {hasText:name}).waitFor();
    const text = await page.innerText('.mv-metrics');
    assert.ok(text.includes(size) && text.includes('삼각형 ' + triangles), text);
  }
  const models = path.join(occtDir, '..', 'test', 'testfiles');
  async function exportCAD(app) {
    await page.locator('.mv-bar .mv-accent').click();
    await page.locator('.mv-targets [data-app=' + app + ']').click();
    const [event] = await Promise.all([
      page.waitForEvent('download'), page.locator('dialog .mv-accent').click(),
    ]);
    return fs.readFile(await event.path());
  }
  for (const file of ['cube-fcstd/cube.FCStd', 'cube-fcstd/cube.step', 'cube-10x10mm/Cube 10x10.stl']) {
    const data = await fs.readFile(path.join(models, file));
    await verify(path.basename(file), data, '10 × 10 × 10 mm', 12);
    if (file.endsWith('.FCStd')) assert.deepEqual(await exportCAD('freecad'), data);
    if (file.endsWith('.step')) assert.deepEqual(await exportCAD('onshape'), data);
    if (file.endsWith('.stl')) await verify('facets.step', await exportCAD('onshape'), '10 × 10 × 10 mm', 12);
  }
  const doc = new rhino.File3dm();
  doc.settings().modelUnitSystem = rhino.UnitSystem.Centimeters;
  const mesh = new rhino.Mesh();
  for (const point of [[0,0,0],[3,0,0],[0,2,1]]) mesh.vertices().add(...point);
  mesh.faces().addTriFace(0,1,2);
  doc.objects().addMesh(mesh, null);
  await verify('triangle.3dm', doc.toByteArray(), '30 × 20 × 10 mm', 1);
  const zip = new Zip();
  zip.file('3D/model.model', `<model unit="centimeter"><resources><object id="1"><mesh>
    <vertices><vertex x="0" y="0" z="0"/><vertex x="3" y="0" z="0"/><vertex x="0" y="2" z="1"/></vertices>
    <triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object></resources>
    <build><item objectid="1"/></build></model>`);
  await verify('triangle.3mf', await zip.generateAsync({type:'nodebuffer'}), '30 × 20 × 10 mm', 1);
  const project = new Zip();
  project.file('_rels/.rels','<Relationships><Relationship Target="/3D/3dmodel.model" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>');
  project.file('3D/3dmodel.model', `<model unit="millimeter" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06">
    <resources><object id="1"><components>
      <component p:path="/3D/Objects/object_1.model" objectid="1"/>
      <component p:path="Objects/object_2.model" objectid="1" transform="1 0 0 0 1 0 0 0 1 45 0 0"/>
    </components></object></resources>
    <build><item objectid="1" transform="1 0 0 0 1 0 0 0 1 128 128 0"/></build></model>`);
  for (const i of [1,2]) project.file('3D/Objects/object_' + i + '.model',await zip.file('3D/model.model').async('string'));
  project.file('Metadata/plate_1.gcode','unused');
  await verify('project.3mf',await project.generateAsync({type:'nodebuffer'}),'75 × 20 × 10 mm',2);
  assert.ok(await page.locator('.mv button[title="모델 변환"]').isHidden());
  const studioModel = await exportCAD('printer');
  const modelXML = await (await Zip.loadAsync(studioModel)).file('3D/3dmodel.model').async('string');
  assert.ok(modelXML.includes('<vertex x="90.5" y="118" z="0"/>'),modelXML);
  await verify('centered.3mf',studioModel,'75 × 20 × 10 mm',2);
}

(async () => {
  const browser = await chromium.launch({ channel:process.argv[3] || 'chrome', args:['--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ serviceWorkers:'block' });
    if (desktop) await p.addInitScript(() => { window.fileplyDesktop = true; });
    p.setDefaultTimeout(desktop ? 60000 : 9000);
    const errors = [], requests = [];
    p.on('pageerror', error => errors.push(error.message));
    p.on('console', msg => { if (/WebGL: INVALID/.test(msg.text())) errors.push(msg.text()); });
    p.on('request', r => requests.push(r.url()));
    await p.route(/^https?:/, r => r.request().url().startsWith(base) ? r.continue() : r.abort());
    await p.goto(base + '?lang=ko');
    const studioLoaded = () => requests.some(url => url.startsWith(base + 'js/studio/'));
    await p.locator('.studio-hero').waitFor();
    assert.equal(await p.evaluate(() => window.fileplyDesktop === true),desktop);
    assert.ok(!studioLoaded());
    const drop = (selector, name, contents) => p.evaluate(([selector, name, contents]) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([contents], name));
      document.querySelector(selector).dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles:true }));
    }, [selector, name, contents]);
    await drop('.studio-hero', 'shape.obj', triangle);
    const first = p.locator('.start-grid [data-tool]').first();
    assert.equal(await first.getAttribute('data-tool'), 'model-viewer');
    assert.ok(!studioLoaded());
    await first.click();
    await p.locator('.mv-name strong', { hasText:'shape.obj' }).waitFor();
    assert.ok(requests.some(url => url.startsWith(viewerScript)));
    assert.match(await p.innerText('.mv-metrics'), /10 × 8 × 2 mm 가정\s*삼각형 1/);
    const btn = title => p.locator('.mv button[title="' + title + '"]');
    const zoom = p.locator('.mv-zoom');
    await btn('확대').click();
    await p.locator('.mv-zoom', { hasText:'120%' }).waitFor();
    await btn('처음 시점으로').click();
    await p.locator('.mv-zoom', { hasText:'100%' }).waitFor();
    for (const label of ['정면','측면','위','처음 시점으로']) await btn(label).click();
    await p.locator('.mv-canvas').press('-');
    await p.locator('.mv-zoom', { hasText:'83%' }).waitFor();
    await btn('화면에 맞추기').click();
    for (const key of ['자동 회전','와이어프레임','격자']) {
      const before = await btn(key).getAttribute('aria-pressed');
      await btn(key).click();
      assert.notEqual(await btn(key).getAttribute('aria-pressed'), before);
      await btn(key).click();
    }
    assert.equal(await zoom.textContent(), '100%');
    const [download] = await Promise.all([p.waitForEvent('download'), btn('배경 없이 현재 모습 저장').click()]);
    assert.equal(download.suggestedFilename(), 'shape.png');
    const png = await fs.readFile(await download.path());
    const visible = await p.evaluate(async data => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      return rgba[3] === 0 && rgba.some((x,i) => i % 4 === 3 && x > 240);
    }, png.toString('base64'));
    assert.ok(visible, 'PNG includes the model and transparent pixels');
    await btn('전체 화면').click();
    await btn('전체 화면 종료').click();
    await btn('전체 화면').waitFor();
    const pick = (name, contents) => p.locator('.mv input[type=file]').setInputFiles({
      name, mimeType:'application/octet-stream', buffer:Buffer.from(contents),
    });
    assert.ok(!requests.some(url => url.includes('scene-loaders.js')));
    const sizes = {dae:'2 × 3 × 4 m', fbx:'40 × 60 × 80 mm', '3ds':'2 × 3 × 4 mm 가정', bim:'2 × 3 × 4 m'};
    for (const [ext, buffer] of Object.entries(fixtures)) {
      const name = 'model.' + ext.toUpperCase();
      await pick(name, buffer);
      await p.locator('.mv-name strong', {hasText:name}).waitFor();
      const metrics = await p.innerText('.mv-metrics');
      assert.ok(metrics.includes(sizes[ext]) && metrics.includes('삼각형 4'), metrics);
      assert.ok(await btn('모델 변환').isHidden());
    }
    assert.ok(!requests.some(url => url.includes('model-texture.png')));
    await pick('broken.stl','truncated');
    await p.locator('.mv-status', { hasText:'모델을 읽을 수 없습니다' }).waitFor();
    assert.equal(await p.innerText('.mv-name strong'), 'model.BIM');
    await pick('linked.gltf', JSON.stringify({asset:{version:'2.0'}, buffers:[{uri:'https://example.invalid/private.bin'}]}));
    await p.locator('.mv-status', { hasText:'외부 파일' }).waitFor();
    assert.ok(!requests.some(url => url.includes('private.bin')));
    await drop('.mv-canvas', 'points.ply',
      'ply\nformat ascii 1.0\nelement vertex 2\nproperty float x\nproperty float y\nproperty float z\nend_header\n0 0 0\n1 1 1\n');
    await p.locator('.mv-name strong', { hasText:'points.ply' }).waitFor();
    assert.ok(await btn('와이어프레임').isDisabled());
    assert.ok(!await p.locator('.mv-status').isVisible());
    for (const width of [320, 390, 760, 1280]) {
      await p.setViewportSize({width, height:800});
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
        [...document.querySelectorAll('.mv-bar,.mv-dock,.mv-footer')].every(el => el.scrollWidth <= el.clientWidth + 1)));
    }
    assert.ok(await btn('모델 변환').isHidden());
    if (process.env.FILEPLY_CAD === '1') {
      await checkCAD(p, pick);
      console.log('FCStd, STEP, STL, 3DM and 3MF dimensions and CAD exports passed.');
    }
    await pick('convert.obj', triangle);
    await btn('모델 변환').click();
    await p.locator('.fi-name', { hasText:'convert.obj' }).waitFor();
    assert.equal(await p.locator('.mv').count(), 0);
    await p.goto(base + '?lang=en#/model-viewer');
    await p.locator('.mv-name strong', { hasText:'Classic camera' }).waitFor();
    // The same viewer module and local files should work in the other workspace too.
    const other = await browser.newPage({ serviceWorkers:'block' });
    other.setDefaultTimeout(desktop ? 60000 : 12000);
    other.on('pageerror', error => errors.push(error.message));
    await other.route(/^https?:/, r => r.request().url().startsWith(base) ? r.continue() : r.abort());
    if (!desktop) await other.addInitScript(() => { window.fileplyDesktop = true; });
    const script = other.waitForResponse(r => r.url().startsWith(viewerScript) && r.ok());
    await other.goto(base + '?lang=en#/model-viewer');
    await script;
    assert.equal(await other.evaluate(() => window.fileplyDesktop === true),!desktop);
    await other.locator('.mv-name strong', { hasText:'Classic camera' }).waitFor();
    await other.locator('.mv input[type=file]').setInputFiles({
      name:'parity.obj', mimeType:'application/octet-stream', buffer:Buffer.from(triangle),
    });
    await other.locator('.mv-name strong', {hasText:'parity.obj'}).waitFor();
    assert.match(await other.innerText('.mv-metrics'),/10 × 8 × 2 Assumed mm/);
    await other.locator('.mv-ai-button:enabled').click();
    await other.locator('.mv-ai select[name=format]').waitFor();
    assert.deepEqual(errors, []);
    console.log('Web and desktop 3D viewing, local intake, controls, PNG, recovery, layout and conversion handoff passed.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
