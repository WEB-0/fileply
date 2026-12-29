// Run with Chrome and playwright-core: node tests/stamp-copy.cjs http://127.0.0.1:4173/
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const base = new URL(process.argv[2] || 'http://127.0.0.1:4173/');

async function checkImage(page, button, ink, mode) {
  let saved;
  if (mode === 'save') {
    const [file] = await Promise.all([page.waitForEvent('download'), page.click(button)]);
    assert.match(file.suggestedFilename(), /\.png$/i);
    saved = (await fs.readFile(await file.path())).toString('base64');
  } else {
    await page.evaluate(() => { window.copied = null; });
    await page.click(button);
    await page.waitForFunction(() => window.copied instanceof Blob);
  }
  const stats = await page.evaluate(async ({saved, ink}) => {
    const png = saved ? await (await fetch('data:image/png;base64,' + saved)).blob() : window.copied;
    const image = await createImageBitmap(png);
    const {width, height} = image;
    const ctx = new OffscreenCanvas(width, height).getContext('2d');
    ctx.drawImage(image, 0, 0);
    image.close();
    const data = ctx.getImageData(0, 0, width, height).data;
    let colored = 0, white = 0, clear = 0, partial = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i+1], b = data[i+2], a = data[i+3];
      if (!a) clear++;
      else if (a < 255) partial++;
      else if (r === 255 && g === 255 && b === 255) white++;
      else if (ink === 'red' ? r > g+80 : b > r+80) colored++;
    }
    return {colored, white, clear, partial, width, height, type:png.type};
  }, {saved, ink});
  const msg = button + ' ' + mode + ' ' + JSON.stringify(stats);
  assert.equal(stats.type, 'image/png', msg);
  assert.ok(stats.colored > 10, msg);
  if (mode === 'white') assert.equal(stats.clear + stats.partial, 0, msg);
  assert.ok((mode === 'white' ? stats.white : stats.clear) > stats.width * stats.height / 4, msg);
  return [stats.width, stats.height];
}

(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage({serviceWorkers:'block'});
    page.setDefaultTimeout(7000);
    await page.route(/^https?:/, r => new URL(r.request().url()).origin === base.origin ? r.continue() : r.abort());
    // Keep the system clipboard unchanged while decoding the real ClipboardItem.
    await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {value:{
      async write([item]) { window.copied = await item.getType('image/png'); }
    }}));
    for (const [lang,width] of [['ko',1280], ['en',320]]) {
      await page.setViewportSize({width,height:810});
      await page.goto(new URL('stamp/?lang=' + lang, base).href);
      assert.equal(await page.inputValue('#copyBg'), 'white');
      await page.fill('#fName', lang === 'ko' ? '홍길동' : 'Test');
      await page.click('#inkSw [data-c="#1D4ED8"]');
      await page.click('#bgSeg [data-bg=dark]');
      for (const [id,ink] of [['pen','blue'], ['s_circle','red']]) {
        const card = '.card[data-id=' + id + '] ';
        const size = await checkImage(page, card + '[data-act=copy]', ink, 'white');
        assert.deepEqual(await checkImage(page, card + '[data-act=save]', ink, 'save'), size);
      }
      await page.selectOption('#copyBg', 'transparent');
      await checkImage(page, '.card[data-id=pen] [data-act=copy]', 'blue', 'transparent');
      await page.click('.tab[data-tab=draw]');
      assert.equal(await page.inputValue('#padCopyBg'), 'transparent');
      await page.selectOption('#padCopyBg', 'white');
      assert.equal(await page.inputValue('#copyBg'), 'white');
      await page.locator('#penPick').evaluate(el => { el.value = '#1d4ed8'; el.dispatchEvent(new Event('input')); });
      await page.locator('#pad').scrollIntoViewIfNeeded();
      const {x,y,width:w} = await page.locator('#pad').boundingBox();
      await page.mouse.move(x+w*.2, y+100);
      await page.mouse.down();
      await page.mouse.move(x+w*.7, y+40, {steps:15});
      await page.mouse.up();
      const size = await checkImage(page, '#padCopy', 'blue', 'white');
      assert.deepEqual(await checkImage(page, '#padSave', 'blue', 'save'), size);
      await page.selectOption('#padCopyBg', 'transparent');
      assert.deepEqual(await checkImage(page, '#padCopy', 'blue', 'transparent'), size);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    console.log('Signature, stamp and drawing clipboard backgrounds and transparent PNG downloads passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
