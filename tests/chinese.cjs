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
      await flip('zh-CN');
      assert.equal(await p.locator('.hero-intro h1').innerText(), '将文件拖放到这里');
      const missing = await p.evaluate(async () => {
        const { TOOLS, CATEGORIES, MENU } = await import('./js/registry.js');
        const { groups } = await import('./js/groups.js');
        return [...TOOLS, ...CATEGORIES, ...groups]
          .flatMap((t) => [t.title, t.desc])
          .concat(MENU.flatMap((g) => [g.id === 'pdf' ? g.hint : g.title, g.hint, ...g.parts.map((part) => part.title)]))
          .filter((s) => !/[ぁ-んァ-ヶ一-龥]/u.test(s));
      });
      assert.deepEqual(missing, []);
      await p.evaluate(async () => {
        const dt = new DataTransfer();
        for (const name of ['Merge PDFs @1.pdf', '繁體中文.pdf'])
          dt.items.add(await PS.sample.pdf(2, { name }));
        document.querySelector('.studio-hero').dispatchEvent(new DragEvent('drop', { dataTransfer: dt }));
      });
      await p.locator('.desk-tasks [data-tool=merge]').filter({ hasText: '合并 PDF' }).click();
      await p.locator('.work-run .btn-primary').filter({ hasText: '合并文件' }).waitFor();
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      const names = () => p.locator('.fi-name').allTextContents();
      assert.deepEqual(await names(), ['Merge PDFs @1.pdf', '繁體中文.pdf']);
      await flip('zh-TW');
      await p.locator('.work-run .btn-primary').filter({ hasText: '合併檔案' }).waitFor();
      assert.deepEqual(await names(), ['Merge PDFs @1.pdf', '繁體中文.pdf']);
      for (const [locale, model] of [
        ['zh-TW', 'chi_tra'],
        ['zh-CN', 'chi_sim'],
      ]) {
        if (locale === 'zh-CN') await flip(locale);
        const actual = await p.evaluate(async () => {
          const { defaultModel } = await import('./js/tools/_ocr-languages.js');
          return defaultModel;
        });
        assert.equal(actual, model);
      }
      await flip('en');
      await p.waitForSelector('.fi-name');
      assert.deepEqual(await names(), ['Merge PDFs @1.pdf', '繁體中文.pdf']);
      assert.deepEqual(errors, []);
      await p.close();
      console.log(
        width,
        'KO → zh-CN → zh-TW → zh-CN → EN, tool catalog, recommendations and file transfer passed',
      );
    }
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
