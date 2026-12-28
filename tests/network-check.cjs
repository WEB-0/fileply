const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');

const base = process.argv[2] || 'http://127.0.0.1:4173/';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    page.setDefaultTimeout(7000);
    const errors = [], attempts = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route(/^https?:/, route => {
      const url = route.request().url();
      if (url.startsWith(base)) return route.continue();
      if (url.startsWith('https://speed.cloudflare.com/')) attempts.push(url);
      return route.abort();
    });
    // Drive the real HTTP measurement loop with a synthetic clock and response sizes.
    await page.addInitScript(() => {
      const request = window.fetch;
      let now = 0;
      window.speedRequests = 0;
      window.configureTest = options => {
        window.scenario = options;
        window.calls = [];
        window.cancelled = false;
        performance.now = () => now;
      };
      window.fetch = async (url, init) => {
        if (!String(url).startsWith('https://speed.cloudflare.com/')) return request(url, init);
        window.speedRequests++;
        const { down, up, delays, wait, fail } = window.scenario;
        const { method, credentials, referrerPolicy, cache, signal, body } = init;
        const bytes = Number(new URL(url).searchParams.get('bytes'));
        const index = window.calls.length;
        window.calls.push({ method, credentials, referrerPolicy, cache, bytes, sent: body?.byteLength || 0 });
        if (wait) return new Promise((resolve, reject) => {
          signal.addEventListener('abort', () => {
            window.cancelled = true;
            reject(signal.reason);
          }, { once: true });
        });
        if (fail) return { ok: false, status: 503 };
        now += index === 0 ? 250 : index < 7 ? delays[(index - 1) % delays.length]
          : method === 'POST' ? 16000 / up : 40000 / down;
        return { ok: true, arrayBuffer: async () => new ArrayBuffer(bytes) };
      };
    });
    const output = page.locator('.net-output');
    const start = page.getByRole('button', { name: '측정 시작', exact: true });
    const stop = page.getByRole('button', { name: '중지', exact: true });
    const run = async (down, up, delays = [20]) => {
      await page.evaluate(options => window.configureTest(options), { down, up, delays });
      await start.click();
      await output.locator('.net-results').waitFor();
      assert.ok(await start.isEnabled() && await stop.isDisabled());
      return output.locator('h2').innerText();
    };
    await page.goto(base + '?lang=ko#/network-check');
    await start.waitFor();
    assert.ok(await stop.isDisabled());
    assert.match(await page.locator('.tool-body').innerText(), /7\s?MB/);
    assert.equal(await page.evaluate(() => window.speedRequests), 0);
    assert.deepEqual(attempts, []);
    assert.match(await run(100, 10), /빠른 편/);
    const calls = await page.evaluate(() => window.calls);
    assert.equal(calls.length, 9);
    assert.ok(calls.every(c => c.credentials === 'omit' && c.referrerPolicy === 'no-referrer' && c.cache === 'no-store'));
    assert.ok(calls.slice(0, 8).every(c => c.method === 'GET' && !c.sent));
    assert.equal(calls.reduce((n, c) => n + c.bytes, 0), 5000000);
    assert.equal(calls[8].method, 'POST');
    assert.equal(calls[8].sent, 2000000);
    assert.deepEqual(await output.locator('.net-metrics strong').allTextContents(), ['100.0', '10.0', '20.0', '0.0']);
    const metrics = await output.locator('.net-metrics').innerText();
    assert.match(metrics, /100 MB ≈ 8초/);
    assert.match(metrics, /100 MB ≈ 1분 20초/);
    assert.match(metrics, /낮을수록/);
    await output.locator('summary').click();
    assert.match(await output.locator('details').innerText(), /150 ms.*30 ms.*패킷 손실은 측정하지 않습니다/);
    assert.equal(await output.locator('details a[rel~="noreferrer"]').count(), 2);
    const uses = output.locator('.net-uses dd');
    assert.deepEqual(await uses.allTextContents(), ['4K 권장 속도 충족', '권장 속도 충족']);
    assert.match(await run(80, 1), /보내는 속도/);
    if (process.env.NETWORK_SHOTS) await page.screenshot({ path: process.env.NETWORK_SHOTS + '/slow-upload.png' });
    assert.deepEqual(await uses.allTextContents(), ['4K 권장 속도 충족', '권장 속도 미만']);
    assert.match(await run(3, 10), /받는 속도/);
    assert.equal(await uses.first().innerText(), 'HD 권장 속도 충족');
    await run(2.94, 10);
    assert.equal(await uses.first().innerText(), 'HD 권장 속도 미만');
    assert.match(await run(2, 1), /모두 느린/);
    assert.equal(await uses.first().innerText(), 'HD 권장 속도 미만');
    assert.match(await run(5, 2.5), /무난/);
    assert.deepEqual(await uses.allTextContents(), ['Full HD 권장 속도 충족', '권장 속도 충족']);
    await run(4, 2.5, [135, 165]);
    assert.equal(await uses.last().innerText(), '권장 속도 충족');
    assert.match(await run(15, 4, [180]), /응답이 늦는/);
    assert.match(await uses.last().innerText(), /지연 가능/);
    assert.match(await run(50, 20, [20, 80]), /들쭉날쭉/);
    assert.deepEqual(await output.locator('.net-metrics strong').allTextContents(), ['50.0', '20.0', '50.0', '60.0']);
    await output.locator('summary').click();
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 880 });
      assert.ok(await output.evaluate(el => document.documentElement.scrollWidth <= innerWidth &&
        el.scrollWidth <= el.clientWidth + 1), 'overflow at ' + width);
    }
    await page.evaluate(() => window.configureTest({ wait: true }));
    await start.click();
    assert.ok(await start.isDisabled());
    await stop.click();
    assert.ok(await page.evaluate(() => window.cancelled));
    assert.equal(await output.locator('.net-results').count(), 0);
    await page.evaluate(() => window.configureTest({ fail: true }));
    await start.click();
    await output.getByText(/측정 서버에 연결하지 못했습니다/).waitFor();
    assert.ok(await start.isEnabled());
    await page.evaluate(() => window.configureTest({ wait: true }));
    await start.click();
    await page.evaluate(() => { location.hash = '#/'; });
    await page.waitForFunction(() => window.cancelled);
    assert.deepEqual(attempts, []);
    assert.deepEqual(errors, []);
    console.log('Network analysis, simulated transfers, thresholds, consent, stop and navigation passed');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
