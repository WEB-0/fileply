// Use a clean Chrome or Edge profile. This does not install anything on the host.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
const channel = process.argv[3] || 'chrome';

(async () => {
  const ctx = await chromium.launchPersistentContext('', { channel, acceptDownloads:true });
  const errors = [];
  try {
    const page = await ctx.newPage();
    ctx.on('weberror', e => errors.push(e.error().message));
    ctx.setDefaultTimeout(15000);
    const shot = async name => {
      if (process.env.INSTALL_SHOTS) await page.screenshot({path:path.join(process.env.INSTALL_SHOTS, channel+'-'+name+'.png')});
    };
    await page.goto(base + '?lang=ko&install=mac');
    await page.locator('.install-sheet[open]').waitFor();
    assert.match(await page.innerText('.install-sheet'), /Finder/);
    assert.doesNotMatch(await page.innerText('.install-sheet'), /단축어|단축키|Fileply\.exe/);
    assert.equal(await page.locator('a[href$=".shortcut"]').count(), 0);
    await shot('mac');
    const cdp = await ctx.newCDPSession(page);
    const { manifest, errors:manifestErrors } = await cdp.send('Page.getAppManifest');
    const {installabilityErrors} = await cdp.send('Page.getInstallabilityErrors');
    console.log(channel, manifest?.id, manifestErrors, installabilityErrors);
    assert.deepEqual(manifestErrors, []);
    assert.deepEqual(installabilityErrors, []);
    assert.equal(manifest.id, new URL('./',base).href);
    const handlers = await page.evaluate(async () => (await (await fetch(document.querySelector("[rel=manifest]").href)).json()).file_handlers);
    assert.equal(handlers.length, 1);
    assert.equal(new URL(handlers[0].action, base).href, manifest.id);
    await page.keyboard.press('Escape');
    await page.locator('.install-sheet').waitFor({state:'hidden'});
    await shot('home');
    assert.ok(await page.locator('#desktop-install').isVisible());

    // Emulate Windows on a Mac/Linux test host, without changing browser defaults.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'userAgentData', {value:{platform:'Windows'}});
    });
    await page.goto(base + '?lang=ko&install=windows');
    await page.locator('.setup-download').waitFor();
    await shot('win');
    assert.match(await page.innerText('.setup-helper'), /선택하고 \/ 키/);
    const link = page.locator('.setup-download');
    assert.equal(await link.getAttribute('download'), 'Fileply.exe');
    const exe = await ctx.request.get(await link.evaluate(a=>a.href));
    assert.equal(exe.status(), 200);
    assert.ok(fs.readFileSync(path.join(__dirname,'../downloads/Fileply.exe')).equals(await exe.body()));
    for (const width of [320, 768, 1024, 1440]) {
      await page.setViewportSize({width,height:780});
      assert.ok(await page.locator('.install-sheet').evaluate(el => el.scrollWidth <= el.clientWidth));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.click('.setup-close');
    // Do not invoke the native prompt in an automated test.
    await page.evaluate(() => {
      window.requests = 0;
      const e = new Event('beforeinstallprompt',{cancelable:true});
      e.prompt = async () => { window.requests++; return {outcome:'accepted'}; };
      window.dispatchEvent(e);
    });
    await page.click('#desktop-install');
    await page.getByText('Fileply 설치 완료',{exact:true}).waitFor();
    await page.click('.setup-bottom .btn');
    assert.equal(await page.locator('#desktop-install').getAttribute('aria-label'), '탐색기 단축키');
    await page.click('#desktop-install');
    await page.locator('.setup-download').waitFor();
    assert.equal(await page.evaluate(()=>window.requests),1);
    assert.deepEqual(errors, []);
    console.log(channel, 'Install guide, file handlers, EXE download, layout and prompt lifecycle passed');
  } finally { await ctx.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
