const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const site = process.argv[2] || 'http://127.0.0.1:4173/';
(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  try {
    for (const width of [390, 1366]) {
      const p = await b.newPage({ viewport: { width, height: 844 } });
      const errors = [];
      p.setDefaultTimeout(15000);
      p.on('pageerror', (e) => errors.push(e.message));
      p.on('dialog', (d) => d.accept());
      await p.goto(site + '?dev&lang=ko');
      await p.waitForFunction(() => window.PS);
      async function flip(lang) {
        if (!(await p.isVisible('#language'))) await p.click('#toggle-rail');
        await p.selectOption('#language', lang);
        await p.waitForURL((url) => url.searchParams.get('lang') === lang);
        await p.waitForFunction(() => window.PS);
        assert.equal(await p.getAttribute('html', 'lang'), lang);
      }
      await flip('ja');
      assert.equal(await p.locator('.hero-intro h1').innerText(), 'ここにファイルをドロップ');
      const missing = await p.evaluate(async () => {
        const { TOOLS, CATEGORIES, MENU } = await import('./js/registry.js');
        const { groups } = await import('./js/groups.js');
        const same = ['PDF', '3D・CAD']; // These names are the same in Japanese.
        return [...TOOLS, ...CATEGORIES, ...groups]
          .flatMap((t) => [t.title, t.desc])
          .concat(MENU.flatMap((g) => [g.title, g.hint, ...g.parts.map((part) => part.title)]))
          .filter((s) => !same.includes(s) && !/[ぁ-んァ-ヶ一-龥]/u.test(s));
      });
      assert.deepEqual(missing, []);
      await p.evaluate(async () => {
        const dt = new DataTransfer();
        for (const name of ['Merge PDFs @1.pdf', '写真.pdf']) dt.items.add(await PS.sample.pdf(2, { name }));
        document.querySelector('.studio-hero').dispatchEvent(new DragEvent('drop', { dataTransfer: dt }));
      });
      await p.locator('.desk-tasks [data-tool=merge]').filter({ hasText: 'PDFを結合' }).click();
      await p.locator('.work-run .btn-primary').filter({ hasText: '結合する' }).waitFor();
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      const names = () => p.locator('.fi-name').allTextContents();
      assert.deepEqual(await names(), ['Merge PDFs @1.pdf', '写真.pdf']);
      await flip('en');
      await p.waitForSelector('.fi-name');
      assert.deepEqual(await names(), ['Merge PDFs @1.pdf', '写真.pdf']);
      assert.deepEqual(errors, []);
      await p.close();
      console.log(width, 'KO → JA → EN, tool catalog, recommendations and file transfer passed');
    }
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
