// Tools that were installed with an older version of the site follow it at the next visit, without a click.
// node tests/offline-update.cjs http://localhost:4173/
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
const secret = '홍길동 010-0000-0000';
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage();
    p.setDefaultTimeout(40000);
    const open = async () => {
      await p.goto(base + '?dev&lang=ko');
      await p.reload();
      await p.waitForFunction(() => window.PS);
      await p.locator('#offline-state[data-ready="true"]').waitFor();
    };
    const files = () => p.evaluate(async () => Object.fromEntries(await Promise.all((await caches.keys()).map(async key =>
      [key, (await (await caches.open(key)).keys()).map(({ url }) => url.slice(new URL('./', location.href).href.length))]))));
    const isDone = async () => Object.values(await files()).every(list => list.includes('edition'));
    const done = async () => { for (let i = 0; !await isDone(); i++) { assert.ok(i < 100, 'Stored files were not refreshed'); await p.waitForTimeout(200); } };
    await open();
    await done();
    await p.locator('#offline-state').click();
    await p.locator('[data-pack=pdf]').click();
    await p.locator('[data-pack=pdf][data-ready=true]').waitFor();

    // Turn the clock back. The slides of photos still had their file names and no number of their own.
    await p.evaluate(async () => {
      const root = new URL('./', location.href).href;
      const code = { headers: { 'content-type': 'text/javascript' } };
      for (const key of await caches.keys()) {
        const cache = await caches.open(key), slides = root + 'js/tools/_photo-slides.js';
        const old = (await (await fetch(slides)).text()).replace(/altText: [^}]+/, 'altText: file.name ');
        if (!old.includes('file.name }')) throw Error('Missing test data');
        await cache.delete('edition');
        await cache.delete(slides + '?v=2');
        await cache.put(slides, new Response(old, code));
        if (!key.includes('pack@')) for (const name of ['raster-worker', 'no-longer-there']) await cache.put(`${root}js/core/${name}.js`, new Response('throw Error("old")', code));
        else for (const { url } of await cache.keys()) if (/\/merge\.js\?/.test(url)) {
          await cache.put(url.replace(/\d+$/, '1'), new Response('throw Error("old")', code));
          await cache.delete(url);
        }
      }
    });
    await open();
    await done();
    for (const [key, list] of Object.entries(await files())) {
      assert.ok(!list.includes('js/tools/_photo-slides.js'), key + ' still holds the old slides');
      assert.ok(list.some(url => /_photo-slides\.js\?v=\d/.test(url)), key + ' lacks the new slides');
      if (key.includes('pack@')) assert.ok(list.some(url => /\/merge\.js\?v=\d\d/.test(url)) && !list.includes('js/tools/merge.js?v=1'), key);
      else assert.ok(!list.includes('js/core/no-longer-there.js') && !await p.evaluate(async key => (await (await (await caches.open(key)).match('js/core/raster-worker.js')).text()).includes('Error("old")'), key));
    }
    await p.locator('#offline-state').click();
    await p.locator('[data-pack=pdf][data-ready=true]').waitFor();

    await p.context().setOffline(true);
    await p.goto(base + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    const inside = await p.evaluate(async name => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 60, height: 40 });
      const photo = new File([await new Promise(r => canvas.toBlob(r))], name + '.png', { type: 'image/png' });
      const { convertAll } = await import('./js/core/desk-convert.js');
      const { outputs: [{ blob }], failed } = await convertAll([photo], 'pptx', {}, {});
      if (failed.length) throw Error(failed[0].message);
      const zip = await (await PS.lib.jszip()).loadAsync(blob);
      return (await Promise.all(zip.file(/\.(xml|rels)$/).map(entry => entry.async('string')))).join('');
    }, secret);
    assert.ok(inside.includes('사진 1') && !inside.includes(secret));
    console.log('Installed tools follow the site, and slides made offline keep no file names.');
  } finally {
    await browser.close();
  }
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
