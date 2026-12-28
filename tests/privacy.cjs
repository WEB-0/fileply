// Check a representative conversion with generated inputs, never personal data.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ serviceWorkers:'block' });
    page.setDefaultTimeout(20000);
    const marker = 'Fileply-privacy-4817';
    const outgoing = [];
    page.on('request', req => {
      if (!/^https?:/.test(req.url())) return;
      if (req.method() !== 'GET' || req.url().includes(marker) ||
          JSON.stringify(req.headers()).includes(marker)) outgoing.push(req.method() + ' ' + req.url());
    });
    await page.goto(base + '?lang=ko&dev');
    await page.waitForFunction(() => window.PS);
    assert.match(await page.innerText('.local-note'), /사용자의 기기/);
    assert.equal(await page.locator('.local-note').evaluate(a => a.href),
      new URL('about/ko.html#privacy',base).href);
    await page.evaluate(async label => {
      const files = await Promise.all([1,2].map(async n =>
        new File([await PS.sample.pdf(n)], label + n + '.pdf', {type:'application/pdf'})));
      PS.go('merge', files);
    }, marker);
    await page.locator('.fileitem').nth(1).waitFor();
    assert.match(await page.innerText('.privacy-note'), /사용자의 기기/);
    await page.click('.work-run .btn-primary');
    await page.locator('.result-item span.fi-meta').filter({hasText:'3쪽'}).waitFor();
    assert.match(await page.innerText('.result-item'), /3쪽/);
    const storage = await page.evaluate(() => JSON.stringify([localStorage,sessionStorage]));
    assert.ok(!storage.includes(marker));
    await page.reload();
    await page.waitForFunction(() => window.PS);
    assert.equal(await page.evaluate(async () => (await import('./js/core/shelf.js')).shelf.size),0);
    for (const [tool, note] of [['device-link',/연결된 기기/],['network-check',/Cloudflare/]]) {
      await page.evaluate(tool => { location.hash = '#/' + tool; },tool);
      await page.locator('.privacy-note').filter({hasText:note}).waitFor();
    }
    assert.deepEqual(outgoing, []);
    console.log('PDF merge, request methods, filename storage, empty shelf on reload and sharing notices passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode=1; });
