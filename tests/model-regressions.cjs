// Requires playwright-core and jszip@3.10.1. Serve the repository with npm start.
// node tests/model-regressions.cjs http://127.0.0.1:4173/ msedge
// The optional second argument also accepts an absolute Chromium executable path.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright-core');
const Zip = require('jszip');

const base = new URL(process.argv[2] || 'http://127.0.0.1:4173/');
const browserName = process.argv[3] || (process.platform === 'win32' ? 'msedge' : 'chrome');
let browser;
before(async () => {
  const launch = path.isAbsolute(browserName) ? { executablePath:browserName } : { channel:browserName };
  browser = await chromium.launch({ ...launch, args:['--enable-unsafe-swiftshader'] });
});
after(async () => browser?.close());

async function workspace(t) {
  const page = await browser.newPage({ serviceWorkers:'block' });
  t.after(() => page.close());
  page.setDefaultTimeout(60000);
  await page.addInitScript(() => { window.fileplyDesktop = true; });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === base.origin) return route.continue();
    if (url.href === 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js')
      return route.fulfill({ path:require.resolve('jszip/dist/jszip.min.js'), headers:{ 'access-control-allow-origin':'*' } });
    return route.abort();
  });
  await page.goto(new URL('?lang=ko', base).href);
  return page;
}

test('game export uses the viewer’s current source unit after reopening', async t => {
  const page = await workspace(t);
  await page.locator('#home-files').setInputFiles({
    name:'시험.obj', mimeType:'text/plain', buffer:Buffer.from('v 0 0 0\nv 10 0 0\nv 0 8 2\nf 1 2 3\n'),
  });
  await page.locator('.start-grid [data-tool=model-viewer]').click();
  await page.locator('.mv-name strong', { hasText:'시험.obj' }).waitFor();
  const units = page.locator('.mv-settings select').first();
  const gameUnit = page.locator('.ga [name=unit]');
  const pivot = page.locator('.ga [name=pivot]');
  const save = page.locator('.ga .mv-accent:enabled');
  async function open() {
    await page.locator('.mv-game-button').click();
    await save.waitFor();
  }
  await open();
  assert.ok(await gameUnit.isEnabled());
  assert.equal(await gameUnit.inputValue(), '1');
  await pivot.selectOption('origin');
  await page.locator('.ga .mv-head button').click();
  await page.locator('.ga').waitFor({ state:'detached' });

  await units.selectOption('10'); // cm
  await open();
  assert.equal(await pivot.inputValue(), 'origin');
  assert.ok(await gameUnit.isDisabled());
  assert.equal(await gameUnit.inputValue(), '10');
  assert.match(await page.innerText('.ga-stats'), /0\.1 × 0\.08 × 0\.02 m/);
  const [download] = await Promise.all([page.waitForEvent('download'), save.click()]);
  assert.equal(download.suggestedFilename(), '시험-unity.glb');
  // Reopen the actual GLB to check its coordinates independently of the dialog.
  await page.locator('.ga').waitFor({ state:'detached' });
  await page.locator('.mv input[type=file]').setInputFiles({
    name:'저장.glb', mimeType:'model/gltf-binary', buffer:await fs.readFile(await download.path()),
  });
  await page.locator('.mv-name strong', { hasText:'저장.glb' }).waitFor();
  assert.match(await page.innerText('.mv-metrics'), /0\.1 × 0\.08 × 0\.02 m/);
});

test('3MF to STL keeps outward faces for reflected items and nested components', async t => {
  const page = await workspace(t);
  const zip = new Zip();
  // Four separated copies of one tetrahedron. The component swaps X and Y.
  // The last copy reflects twice, once in the component and once in the build.
  zip.file('3D/3dmodel.model', `<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
    <resources>
      <object id="1"><mesh><vertices>
        <vertex x="0" y="0" z="0"/><vertex x="10" y="0" z="0"/>
        <vertex x="0" y="10" z="0"/><vertex x="0" y="0" z="10"/>
      </vertices><triangles>
        <triangle v1="0" v2="2" v3="1"/><triangle v1="0" v2="1" v3="3"/>
        <triangle v1="0" v2="3" v3="2"/><triangle v1="1" v2="2" v3="3"/>
      </triangles></mesh></object>
      <object id="2"><components><component objectid="1" transform="0 1 0 1 0 0 0 0 1 0 0 0"/></components></object>
    </resources><build>
      <item objectid="1"/><item objectid="1" transform="-1 0 0 0 1 0 0 0 1 30 0 0"/>
      <item objectid="2" transform="1 0 0 0 1 0 0 0 1 40 0 0"/>
      <item objectid="2" transform="-1 0 0 0 1 0 0 0 1 70 0 0"/>
    </build></model>`);
  const data = await page.evaluate(async bytes => {
    const { default:convert } = await import('./js/tools/model-convert.js');
    const file = new File([Uint8Array.from(bytes)], '반전.3mf');
    const { blob } = await convert.run({ files:[file], opts:{ format:'stl' } });
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  }, Array.from(await zip.generateAsync({ type:'uint8array' })));
  const stl = Buffer.from(data);
  assert.equal(stl.readUInt32LE(80), 16);
  // Sum the scalar triple products per solid (six times the signed volume).
  const volumes = [0, 0, 0, 0];
  for (let face = 0; face < 16; face++) {
    const [a,b,c,d,e,f,g,h,i] = Array.from({ length:9 }, (_, k) => stl.readFloatLE(96 + face*50 + k*4));
    const solid = Math.floor(a / 20);
    volumes[solid] += a*(e*i-f*h) + b*(f*g-d*i) + c*(d*h-e*g);
  }
  assert.deepEqual(volumes, [1000, 1000, 1000, 1000]);
});
