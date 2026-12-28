// Exercise the Web File Handling API boundary without changing desktop defaults.
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const site = process.argv[2] || 'http://127.0.0.1:4173/';

(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      Object.defineProperty(window, 'launchQueue', { configurable:true, value:{
        setConsumer(fn) {
          window.launchFiles = (...names) => fn({ files:names.map(name => ({
            kind:'file', getFile:async () => {
              if (name === null) throw new DOMException('private file', 'NotAllowedError');
              return new File([name], name);
            },
          })) });
          // Browser delivers its pending launch when the consumer is bound.
          window.launchFiles('둘.pdf', '하나.pdf');
        },
      } });
    });
    await page.goto(site + '?lang=ko');
    await page.locator('.start-row').nth(1).waitFor();
    const names = ['둘.pdf', '하나.pdf'];
    // An OS file launch may use a tab. A late browser event must not offer
    // to install the same app while the files are already being processed.
    await page.evaluate(() => window.dispatchEvent(new Event('beforeinstallprompt', { cancelable:true })));
    assert.notEqual(await page.locator('#desktop-install').getAttribute('aria-label'), '앱 설치');
    assert.deepEqual(await page.locator('.start-row span').allTextContents(), names);
    await page.click('.start-choices [data-tool=merge]');
    await page.locator('.fileitem').nth(1).waitFor();
    await page.evaluate(() => window.launchFiles('별도 문서.hwpx'));
    await page.evaluate(() => window.launchFiles('partial.png', null));
    assert.match(page.url(), /#\/merge$/);
    assert.deepEqual(await page.locator('.fi-name').allTextContents(), names);
    assert.match(await page.locator('.toast.warn').last().innerText(), /접근 권한/);
    await page.click('#work-files');
    assert.deepEqual(await page.locator('.tray-list strong').allTextContents(), [...names, '별도 문서.hwpx']);
    assert.equal(await page.locator('.tray-list input:checked').count(), 2);
    assert.deepEqual(errors, []);
    console.log('Desktop launch, mixed batches, denied access and active task retention passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
