// The about page illustrates workflows without opening a file or loading an editor.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = new URL(process.argv[2] || 'http://127.0.0.1:4173/');
const tours = [
  ['redact', 'redact'],
  ['pdf-split', 'extract-pages'],
  ['pdf-edit', 'pdf-text-edit'],
  ['compress', 'image-compress'],
];

(async () => {
  const browser = await chromium.launch({ channel:process.argv[3] || 'chrome' });
  try {
    for (const [platform, lang, width, start] of [
      ['macOS','ko',1280,1], ['Windows','en',850,2], ['Android','ko',390,0], ['iOS','en',320,1],
      ['Windows','ko',640,3],
    ]) {
      const ko = lang === 'ko', mobile = width < 500;
      const p = await browser.newPage({
        viewport:{width,height:800}, reducedMotion:'reduce', hasTouch:mobile, serviceWorkers:'block',
      });
      p.setDefaultTimeout(9000);
      const errors = [], unexpected = [];
      p.on('pageerror', error => errors.push(error.message));
      p.on('request', req => {
        const url = new URL(req.url());
        if (!['GET','HEAD','OPTIONS'].includes(req.method()) ||
            req.resourceType() === 'media' ||
            (/^https?:$/.test(url.protocol) && url.origin !== base.origin) ||
            /\/js\/tools\/|\/vendor\/|\.(pdf|wasm|mp4|webm|mov)$/i.test(url.pathname)) {
          unexpected.push([req.method(), req.url()]);
        }
      });
      await p.addInitScript(platform => Object.defineProperty(navigator, 'userAgentData', { value:{platform} }), platform);
      const path = ko ? 'about/ko.html' : 'about/';
      await p.goto(new URL(path + '#' + tours[start][0], base).href);
      const root = p.locator('#shortcut'), tabs = root.locator('[role=tablist] button[data-tour]');
      const guide = root.locator('.sc-guide'), player = guide.locator('.sc-player');
      const film = player.locator('.sc-scene svg.tour-film');
      const play = player.locator('.sc-controls button'), steps = guide.locator('ol button');
      const scrub = player.locator('.sc-meter input');
      const activate = control => mobile ? control.tap() : control.press('Enter');
      const progress = () => player.locator('.sc-meter i').evaluate(el => el.getBoundingClientRect().width);
      await film.waitFor();
      assert.deepEqual(await tabs.evaluateAll(els => els.map(el => el.dataset.tour)),
        ['shortcut', ...tours.map(([id]) => id)]);
      assert.ok(await tabs.evaluateAll(els => els.every(el => el.offsetWidth > 0 &&
        el.scrollWidth <= el.clientWidth + 1)), 'Tour tabs should fit at ' + width);
      assert.ok(await root.evaluate(el => el.getBoundingClientRect().top < 100), 'Deep link should bring the tour into view');

      for (let i=0; i<tours.length; i++) {
        const [tour,tool] = tours[(start+i)%tours.length];
        const tab = root.locator('[role=tablist] button[data-tour="' + tour + '"]');
        if (i) await activate(tab);
        await root.locator('[data-tour="' + tour + '"][aria-selected=true]').waitFor();
        assert.equal(await root.locator('[role=tablist] [aria-selected=true]').count(),1);
        assert.equal(await guide.count(),1);
        assert.ok(await film.isVisible());
        assert.equal(await guide.locator('.sc-copy a').evaluate(a=>a.href), new URL('?lang=' + lang + '#/' + tool, base).href);
        assert.equal(await play.innerText(),ko ? '재생' : 'Play');
        assert.equal(await steps.count(),3);
        assert.equal(await steps.first().getAttribute('aria-current'),'step');
        assert.equal(await player.evaluate(el=>el.getAnimations({subtree:true}).length),0);
        const first = await progress();
        await activate(steps.nth(1));
        assert.equal(await steps.nth(1).getAttribute('aria-current'),'step');
        const middle = await progress();
        await activate(steps.last());
        assert.equal(await steps.last().getAttribute('aria-current'),'step');
        assert.ok(first < middle && middle < await progress(), 'Step selection should seek to progressively later frames');
        assert.equal(new URL(p.url()).hash, '#'+tour);
        assert.equal(await p.locator('a.language').evaluate(a => a.hash), '#'+tour);
        if (tour==='pdf-edit') assert.equal(await film.locator('[data-part=value]').textContent(),'15:00');
        if (tour==='redact') {
          assert.equal(await film.locator('[data-part=after]').evaluate(el=>el.style.opacity),'1');
          assert.equal(await film.locator('[data-part=after] rect[fill="#000"]').count(),1);
          assert.equal(await film.locator('[data-part=before]').evaluate(el=>el.style.opacity),'0');
        }
        if (tour==='pdf-split') {
          const result = () => film.locator('[data-part=splitResult]').evaluate(el => el.style.opacity);
          const expected = [12,15,28,43,57];
          const picks = () => film.evaluate(svg => [...svg.querySelectorAll('[data-part^=pick]')]
            .filter(el=>el.style.opacity==='1').map(el=>Number(el.dataset.part.slice(4))));
          assert.equal(await scrub.getAttribute('max'),'12');
          assert.equal(await result(),'1');
          assert.equal(await film.locator('[data-part=pages] [id^=split-page-]').count(),60);
          assert.deepEqual(await film.locator('[data-part^=savedPage] text').allTextContents(),expected.map(String));
          // Reduced motion substitutes stills. Scrub the actual timeline while paused.
          await p.emulateMedia({reducedMotion:'no-preference'});
          const times = [0,2.4,3.4,5.2,6.9,8.6];
          for (const [count,time] of times.entries()) {
            await scrub.evaluate((el,seconds) => {
              el.value = seconds;
              el.dispatchEvent(new Event('input'));
            },time);
            assert.deepEqual(await picks(),expected.slice(0,count));
            if (count) {
              const centered = await film.evaluate((svg,page) => {
                const rect = svg.querySelector('#split-page-'+page).getBoundingClientRect();
                const tip = svg.querySelector('[data-part=pointer]').getScreenCTM();
                return Math.hypot(tip.e-rect.left-rect.width/2,tip.f-rect.top-rect.height/2) < 2;
              },expected[count-1]);
              assert.ok(centered,'Cursor should rest on the page it just selected');
            }
          }
          assert.equal(await result(),'0');
          await scrub.press('Home');
          assert.deepEqual(await picks(),[]);
          assert.equal(await result(),'0');
          await scrub.press('End');
          assert.equal(await result(),'1');
          await p.emulateMedia({reducedMotion:'reduce'});
        }
        if (tour==='compress') {
          const sizes=await film.locator('[data-part^=size]').allTextContents();
          assert.deepEqual(sizes,['480 KB','450 KB','420 KB']);
          assert.equal(await film.locator('[data-part=total]').textContent(),'9.0 MB → 1.35 MB');
        }
        assert.equal(await play.innerText(),ko ? '다시 보기' : 'Replay');
        assert.ok(await root.evaluate(el => document.documentElement.scrollWidth <= innerWidth &&
          el.scrollWidth <= el.clientWidth + 1), tour + ' overflows at ' + width);
      }

      // Replay, pause and resume the final tour with motion enabled.
      await player.evaluate(el => el.scrollIntoView({block:'center'}));
      await p.emulateMedia({reducedMotion:'no-preference'});
      await play.click();
      const pause = player.getByRole('button',{name:ko?'일시 정지':'Pause',exact:true});
      await pause.waitFor();
      await pause.click();
      const stopped = await progress();
      await p.waitForTimeout(120);
      assert.equal(await progress(), stopped);
      await play.click();
      await pause.waitFor();
      await p.waitForFunction(value => document.querySelector('#shortcut .sc-meter i').getBoundingClientRect().width > value, stopped);
      await scrub.press('End');
      assert.equal(await play.innerText(),ko?'다시 보기':'Replay');
      await scrub.press('Home');
      assert.equal(await progress(),0);
      assert.equal(await steps.first().getAttribute('aria-current'),'step');
      const selected = root.locator('[role=tab][aria-selected=true]');
      await selected.press('End');
      assert.equal(new URL(p.url()).hash,'#compress');
      for (const id of ['pdf-edit','pdf-split','redact','shortcut']) {
        await selected.press('ArrowLeft');
        assert.equal(new URL(p.url()).hash,'#' + id);
      }
      await selected.press('ArrowRight');
      assert.equal(new URL(p.url()).hash,'#redact');
      assert.deepEqual(unexpected,[]);
      assert.deepEqual(errors,[]);
      await p.close();
      console.log(platform,lang,width,'tour links, stills, playback, layout and local resources passed');
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
