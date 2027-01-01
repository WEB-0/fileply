// Scan documents: shots from the camera and photos on one page, corners, order, and every way to save.
// The browser brings its own test camera. node tests/scan.cjs http://127.0.0.1:4173/
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { chromium } = require('playwright-core');
const url = process.argv[2] || 'http://127.0.0.1:4173/';

// A sheet of paper on a dark desk, a little askew. Its corners are known.
const corners = [[180, 210], [1010, 160], [1090, 1420], [120, 1470]];
const addSheets = (p, names) => p.evaluate(async ({ names, corners }) => {
  const files = await Promise.all(names.map(async name => {
    const c = document.createElement('canvas'), x = c.getContext('2d');
    c.width = 1200; c.height = 1600;
    x.fillStyle = '#3c332c'; x.fillRect(0, 0, 1200, 1600);
    x.fillStyle = '#eee9dd'; x.beginPath(); corners.forEach(([a, b]) => x.lineTo(a, b)); x.fill();
    x.fillStyle = '#222'; x.font = '700 54px sans-serif'; x.fillText(name, 330, 330);
    x.font = '34px sans-serif'; for (let i = 0; i < 20; i++) x.fillText('Lorem ipsum dolor sit amet ' + i, 260, 430 + i * 46);
    return new File([await new Promise(done => c.toBlob(done, 'image/jpeg', .9))], name + '.jpg', { type: 'image/jpeg' });
  }));
  const data = new DataTransfer(); files.forEach(file => data.items.add(file));
  document.querySelector('.ix-tool').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }));
}, { names, corners });

async function run(browser, label, view) {
  const context = await browser.newContext({ ...view, acceptDownloads: true, permissions: ['camera'] });
  const p = await context.newPage(), errors = [];
  p.setDefaultTimeout(15000);
  p.on('pageerror', e => errors.push(e.message));
  const names = () => p.locator('.ix-th-b').evaluateAll(list => list.map(e => e.title));
  const shown = () => p.locator('.ix-th.on').evaluate(e => [...e.parentNode.children].indexOf(e));
  const handles = () => p.locator('.ix-qh').evaluateAll(list => list.map(e => [parseFloat(e.style.left), parseFloat(e.style.top)]));
  const size = () => p.locator('.ix-quad > canvas').first().evaluate(c => [c.width, c.height]);
  const bar = text => p.locator('.ix-bar button', { hasText: text });
  const live = () => p.waitForFunction(() => document.querySelector('.vw-cam-live video')?.videoWidth);
  const shutter = p.locator('.vw-cam .btn-primary');
  const saved = async button => {
    await p.locator('.ix-side button', { hasText: button }).click();
    await p.waitForSelector('.result');
    const [download] = await Promise.all([p.waitForEvent('download'), p.locator('.result .btn-primary').first().click()]);
    const bytes = await readFile(await download.path());
    const text = await p.innerText('.result');
    await p.locator('.result-foot button').first().click();
    await p.waitForSelector('.ix-quad');
    return { name: download.suggestedFilename(), bytes, text };
  };
  try {
    // The address of the former camera tool opens the same page, and both ways to begin are there.
    await p.goto(url + '?lang=ko&dev#/camera');
    await p.locator('.dz-also', { hasText: '카메라로 찍기' }).waitFor();
    assert.equal(await p.innerText('.tool-head h1'), '문서 스캔');
    assert.ok(await p.locator('.dz-pick', { hasText: '사진 선택' }).isVisible());
    assert.equal(await p.locator('.tool-modes').count(), 0);

    // Three shots, of which one goes again.
    await p.click('.dz-also'); await live();
    for (let i = 1; i <= 3; i++) { await shutter.click(); await p.locator('.vw-cam .ix-th').nth(i - 1).waitFor(); }
    await p.locator('.vw-cam .ix-th-x').first().click();
    await p.locator('.vw-cam-live button', { hasText: '완료 (2장)' }).click();
    await p.waitForSelector('.ix-quad');
    assert.equal(await p.locator('.ix-th').count(), 2);
    // The camera is off on the page for the corners.
    assert.equal(await p.locator('.vw-cam').count(), 0);

    // Photos join the shots, and the first new one is on the screen with its corners found.
    await addSheets(p, ['notice 1', 'notice 2']);
    await p.locator('.ix-th').nth(3).waitFor();
    await p.waitForFunction(() => document.querySelectorAll('.ix-th')[2].classList.contains('on'));
    await p.locator('.ix-tip', { hasText: '귀퉁이를 자동으로' }).waitFor();
    const at = await handles();
    for (const [x, y] of corners.map(([x, y]) => [x / 12, y / 16])) {
      assert.ok(at.some(([a, b]) => Math.abs(a - x) < 2.5 && Math.abs(b - y) < 2.5), JSON.stringify({ at, x, y }));
    }
    // Order, and a quarter turn that takes the corners along.
    const [first, second, one, two] = await names();
    assert.deepEqual([one, two], ['notice 1.jpg', 'notice 2.jpg']);
    await p.click('[aria-label="앞으로 옮기기"]');
    assert.deepEqual(await names(), [first, one, second, two]);
    assert.equal(await shown(), 1);
    const before = await size();
    await bar('오른쪽으로 90°').click();
    assert.deepEqual(await size(), [...before].reverse());
    const turned = await handles();
    for (const [x, y] of at) assert.ok(turned.some(([a, b]) => Math.abs(a - (100 - y)) < 1 && Math.abs(b - x) < 1), JSON.stringify({ at, turned }));
    for (let i = 0; i < 3; i++) await bar('오른쪽으로 90°').click();
    assert.deepEqual(await size(), before);

    // A new shot takes the place of the page on the screen.
    await p.locator('.ix-th-b').nth(0).click();
    await bar('다시 찍기').click(); await live(); await shutter.click();
    await p.waitForFunction(old => document.querySelector('.ix-quad') && document.querySelector('.ix-th-b').title !== old, first);
    const again = await names();
    assert.equal(again.length, 4);
    assert.deepEqual(again.slice(1), [one, second, two]);

    // Every way to save.
    const pdf = await saved('PDF 한 개로 저장');
    assert.match(pdf.name, /\.pdf$/);
    assert.equal(pdf.bytes.subarray(0, 5).toString(), '%PDF-');
    assert.match(pdf.text, /4쪽/);
    const jpg = await saved('이미지로 저장 (JPG)');
    const zip = await require('jszip').loadAsync(jpg.bytes);
    // The tool that is open is not one to go on with, under neither of its addresses.
    assert.ok(!/문서 스캔/.test(jpg.text) && /이미지 글자 인식/.test(jpg.text), jpg.text);
    const images = Object.keys(zip.files);
    assert.equal(images.length, 4);
    assert.ok(images.every(name => name.endsWith('.jpg')) && images.includes('notice 1_스캔.jpg'), images.join());
    assert.equal((await zip.file(images[1]).async('nodebuffer')).readUInt16BE(0), 0xffd8);
    await p.locator('.ix-side .seg button', { hasText: '흑백' }).click();
    await p.locator('.ix-side button', { hasText: '이미지로 저장 (PNG)' }).waitFor();
    await p.locator('.ix-side .seg button', { hasText: 'JPG' }).click();
    await p.locator('.ix-side button', { hasText: '이미지로 저장 (JPG)' }).waitFor();
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
    console.log(label, 'camera, photos, corners, order, turning, retake, PDF and JPG passed');
  } catch (error) {
    if (process.env.VIEWER_OUTPUT) await p.screenshot({ path: `${process.env.VIEWER_OUTPUT}/scan-${label}.png`, fullPage: true });
    throw error;
  } finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  try {
    await Promise.all([
      run(browser, 'PC', { viewport: { width: 1240, height: 900 } }),
      run(browser, 'phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }),
    ]);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
