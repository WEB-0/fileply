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
    async function download(name) {
      const link = page.locator('.setup-download');
      assert.equal(await link.getAttribute('download'), name);
      assert.equal(await link.getAttribute('href'), './downloads/'+name+'?v=2.1');
      assert.equal(await page.locator('.setup-note a').getAttribute('href'), './downloads/'+name+'.sha256?v=2.1');
      assert.match(await page.innerText('.setup-updates summary'), /2\.0.*2\.1/);
      await page.click('.setup-updates summary');
      assert.match(await page.innerText('.setup-updates'), /30분마다.*서명과 무결성/);
      assert.match(await page.innerText('.setup-updates'), /선택한 파일이나 파일 정보는 보내지 않습니다/);
      await page.click('.setup-updates summary');
      const file = await ctx.request.get(await link.evaluate(a=>a.href));
      assert.equal(file.status(), 200);
      assert.ok(fs.readFileSync(path.join(__dirname,'../downloads',name)).equals(await file.body()));
      const sum = await ctx.request.get(await page.locator('.setup-note a').evaluate(a=>a.href));
      assert.equal(await sum.text(), fs.readFileSync(path.join(__dirname,'../downloads',name+'.sha256'),'utf8'));
      assert.equal(await page.innerText('.setup-shortcut kbd'), '/');
    }
    await page.addInitScript(() => {
      if (!location.search.includes('testWin')) {
        Object.defineProperty(navigator,'userAgentData',{value:{platform:'macOS'}});
      }
    });
    await page.goto(base + '?lang=ko&install=1');
    await page.locator('.install-sheet[open]').waitFor();
    assert.match(await page.innerText('.install-sheet'), /Finder/);
    assert.doesNotMatch(await page.innerText('.install-sheet'), /단축어|Fileply\.exe/);
    assert.equal(await page.locator('a[href$=".shortcut"]').count(), 0);
    await download('Fileply.dmg');
    await shot('mac');
    const help = page.locator('.setup-help:not(.setup-updates)');
    await help.locator('summary').click();
    assert.match(await help.innerText(), /개인정보 보호 및 보안 → 손쉬운 사용/);
    assert.match(await help.innerText(), /자동화 → Fileply/);
    await shot('permission');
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
    await page.goto(base + '?lang=ko&install=1&testWin');
    await page.locator('.setup-download').waitFor();
    await shot('win');
    assert.match(await page.innerText('.setup-shortcut'), /탐색기/);
    assert.match(await page.innerText('.setup-steps'), /웹앱을 따로 설치할 필요가 없습니다/);
    await download('Fileply.exe');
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
    assert.equal(await page.evaluate(()=>window.requests),0);
    await page.click('.setup-cta');
    await page.locator('.install-sheet').waitFor({state:'hidden'});
    assert.equal(await page.locator('#desktop-install').getAttribute('aria-label'), '앱 다운로드');
    await page.click('#desktop-install');
    await page.locator('.setup-download').waitFor();
    assert.equal(await page.evaluate(()=>window.requests),1);
    await page.click('.setup-platform');
    assert.equal(await page.locator('.setup-download').getAttribute('download'),'Fileply.dmg');
    assert.equal(await page.locator('.setup-cta').count(),0);
    assert.deepEqual(errors, []);
    console.log(channel,'Standalone downloads, checksums, permissions, PWA file handlers and layout passed');
  } finally { await ctx.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
