const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const url = process.argv[2] || 'http://127.0.0.1:19743/';
(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  try {
    for (const lang of ['ko','en']) {
      const p = await b.newPage({ viewport: { width: 1240, height: 820 } });
      const errors = [];
      p.on('pageerror', e => errors.push(e.message));
      p.setDefaultTimeout(15000);
      await p.goto(url + '?lang=' + lang + '&dev#/tools');
      await p.waitForFunction(() => window.PS);
      const dir = await p.evaluate(async () => {
        const { groups, directory } = await import('./js/groups.js');
        const { sectionsFor } = await import('./js/catalog.js');
        const { MENU } = await import('./js/registry.js');
        return { count: directory().length, groups, all: sectionsFor(directory()).flatMap(section => section.tools.map(tool => tool.href || '#/' + tool.id)), menu: MENU.map(({ id, parts }) =>
          ({ hash: '#/tools/' + id, tools: directory(id).map(tool => tool.href || '#/' + tool.id).sort(), parts: parts.map(part => part.title) })) };
      });
      // A merged tool for two kinds of files stands in both sections, and counts as one.
      assert.deepEqual(await p.locator('.tool-link').evaluateAll(links => links.map(a => a.getAttribute('href'))), dir.all);
      assert.equal(Number(await p.innerText('.catalog-heading small')), dir.count);
      assert.ok(dir.all.length > dir.count);
      assert.equal(await p.locator('.top-nav a[href^="#/tools/"]').count(), 6);
      // Every section has a picture of its own, in colours of its own.
      const pictures = await p.locator('.catalog-section summary .group-art').evaluateAll(list => list.map(art => {
        const { width, height } = art.getBoundingClientRect();
        return { size: [width, height], shape: art.querySelector('clipPath').innerHTML + art.querySelector('.m').innerHTML,
          tone: getComputedStyle(art.querySelector('stop')).stopColor };
      }));
      assert.equal(pictures.length, 6);
      assert.ok(pictures.every(({ size }) => size[0] === 42 && size[1] === 42), JSON.stringify(pictures));
      assert.equal(new Set(pictures.map(({ shape }) => shape)).size, 6);
      assert.equal(new Set(pictures.map(({ tone }) => tone)).size, 6);
      // Its tools have icons in the same colours.
      const colours = await p.locator('.catalog-section').evaluateAll(list => list.map(section =>
        [...new Set([...section.querySelectorAll('.tool-icon')].map(art => getComputedStyle(art.querySelector('stop')).stopColor))]));
      assert.deepEqual(colours, pictures.map(({ tone }) => [tone]));
      for (const { hash, tools, parts } of dir.menu) {
        await p.click('.top-nav a[href="' + hash + '"]');
        await p.waitForSelector('.top-nav a[aria-current][href="' + hash + '"]');
        const shown = await p.locator('.tool-link').evaluateAll(links => links.map(a => a.getAttribute('href')).sort());
        assert.deepEqual(shown, tools);
        assert.equal(Number(await p.innerText('.catalog-heading small')), tools.length);
        assert.deepEqual(await p.locator('.tool-part h2').allInnerTexts(), parts.length > 1 ? parts : []);
        assert.equal(await p.locator('.catalog-jump option').count(), parts.length > 1 ? parts.length + 1 : 0);
        // All of them lie on one pane.
        assert.equal(await p.locator('.tool-pane').count(), 1);
        assert.equal(await p.locator('.tool-pane .tool-icon').count(), tools.length);
      }
      // Addresses from before the groups open the group at their heading.
      for (const [old, hash, part] of [['edit','pdf',''], ['organize','pdf','organize'], ['security','pdf','security'], ['to-pdf','pdf','from-pdf'],
        ['formats','other',''], ['make','other','make'], ['cad','cad',''], ['image','image','']]) {
        await p.goto(url + '?lang=' + lang + '&dev#/tools/' + old);
        await p.waitForSelector('.top-nav a[aria-current][href="#/tools/' + hash + '"]');
        await p.locator('.catalog h1').waitFor();
        assert.equal(await p.evaluate(() => location.hash), '#/tools/' + hash);
        if (!part) assert.equal(await p.evaluate(() => scrollY), 0);
        else assert.ok(await p.locator('.tool-part[data-part=' + part + '] h2').evaluate(el => {
          const { top } = el.getBoundingClientRect();
          const end = scrollY + innerHeight >= document.documentElement.scrollHeight - 1;
          return top >= document.querySelector('.top').getBoundingClientRect().bottom && (top < 130 || (end && top < innerHeight));
        }), old);
      }
      await p.click('.top-nav a[href="#/tools"]');
      await p.waitForSelector('.top-nav a[aria-current][href="#/tools"]');
      await p.fill('.search-inp', lang === 'ko' ? '쪽 회전' : 'rotate pages');
      await p.click('.tool-link[href="#/rotate-pages"]');
      await p.waitForSelector('.tool-body .dropzone');
      await p.click('.fav-btn');
      await p.click('.top-nav a[href="#/favorites"]');
      await p.click('.tool-link[href="#/rotate-pages"]');
      await p.waitForSelector('.tool-modes a[aria-current][href="#/rotate-pages"]');
      await p.click('.tool-modes a[href="#/organize"]');
      await p.waitForSelector('.tool-modes a[aria-current][href="#/organize"]');
      await p.evaluate(async () => PS.go('organize',[await PS.sample.pdf(3)]));
      await p.locator('.og-grid .thumb').nth(2).waitFor();
      await p.locator('.og-toolbar .og-all').click();
      await p.waitForSelector('.og-each');
      assert.equal(await p.locator('.tool-modes').isVisible(), false);
      await p.click('.og-each');
      await p.locator('.og-foot button').nth(-2).click();
      await p.locator('.result-item').nth(2).waitFor();
      await p.evaluate(async () => PS.go('repair',[await PS.sample.pdf(1),await PS.sample.pdf(2)]));
      await p.locator('.fileitem').nth(1).waitFor();
      await p.click('.tool-modes a[href="#/web-optimize"]');
      await p.waitForFunction(() => location.hash === '#/web-optimize');
      await p.locator('.fileitem').nth(1).waitFor();
      await p.setViewportSize({width:320,height:740});
      for (const group of dir.groups) for (const { id, inside } of group.items) {
        const tabs = group.items.filter(item => !item.inside);
        await p.evaluate(id => PS.go(id),id);
        if (tabs.length > 1) await p.waitForSelector('.tool-modes a[href="#/' + (inside ?? id) + '"][aria-current]');
        else await p.waitForFunction(title => document.querySelector('.tool-head h1')?.textContent === title, group.title);
        await p.waitForSelector('.tool-body > :not(.tool-loading, link)');
        assert.equal(await p.locator('.tool-modes:visible').count(), tabs.length > 1 ? 1 : 0, id);
        assert.equal(await p.locator('.tool-modes a').count(), tabs.length > 1 ? tabs.length : 0);
        if (group.merged) assert.equal(await p.innerText('.tool-head h1'), group.title, id);
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), id);
      }
      assert.deepEqual(errors, []);
      console.log(lang, dir.count, 'cards, all six groups, old addresses, deep links, favorites, extraction and mobile modes passed');
      await p.close();
    }
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exitCode=1; });
