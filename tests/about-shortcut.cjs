// All input is illustrative. No access to real files or keyboard shortcuts.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:19743/';

(async () => {
  const browser = await chromium.launch({ channel:'chrome' });
  try {
    for (const [platform, lang, width] of [['macOS','ko',1280],['Windows','en',850],['Android','ko',390],['iOS','en',320]]) {
      const mobile = width < 500, ko = lang === 'ko';
      const page = await browser.newPage({
        viewport:{ width, height:780 }, reducedMotion: 'reduce', hasTouch:mobile,
      });
      page.setDefaultTimeout(6000);
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.addInitScript(platform => {
        Object.defineProperty(navigator, 'userAgentData', { value:{ platform } });
      }, platform);
      if (platform === 'Windows') await page.route('**/desktop-settings.json', route => route.fulfill({
        contentType:'application/json', body:'{"shortcut":"shift-slash"}',
      }));
      await page.goto(base + 'about/' + (ko ? 'ko.html' : '') + '#shortcut');
      const root = page.locator('#shortcut');
      await root.waitFor();
      assert.ok(await root.evaluate(el => Math.abs(el.getBoundingClientRect().top) < 30));
      if (mobile) {
        const picker = root.locator('.sc-picker button');
        assert.equal((await picker.first().boundingBox()).y, (await picker.last().boundingBox()).y);

        assert.equal(await root.locator('.sc-scene').count(),0);
        await root.locator('[data-os=mac]').tap();
        assert.ok(await root.locator('.sc-mac').isVisible());
        await root.locator('[data-os=windows]').tap();
        assert.equal(await root.locator('.sc-mac').count(),0);
        assert.equal(await root.locator('a').count(),0);
      } else {
        const name = platform === 'macOS' ? 'mac' : 'windows';
        assert.equal(await root.locator('.sc-picker').count(),0);
        await page.locator('#privacy details').evaluateAll(els => els.forEach(el => { el.open=true; }));
        assert.doesNotMatch(await page.locator('body').innerText(), name === 'mac' ? /Windows|WebView2/ : /Finder|Mac 앱|Mac app/);
        assert.equal(await root.locator('a').evaluate(a => a.href), base + '?lang=' + lang + '&install=' + name);
      }
      assert.ok(await root.locator(platform === 'macOS' ? '.sc-mac' : '.sc-win').isVisible());
      await root.evaluate(el => el.scrollIntoView({block:'center'}));
      const play = root.locator('.sc-controls button');
      const steps = root.locator('li button');
      assert.equal(await play.innerText(), ko?'재생':'Play');
      assert.equal(await root.evaluate(el => el.getAnimations({subtree:true}).length), 0);
      assert.ok(await root.locator('.sc-chosen').isVisible());
      const file = ko ? '보고서.pdf':'Report.pdf';
      assert.ok((await root.locator('.sc-chosen').innerText()).includes(file));
      await steps.nth(1).press('Enter');
      assert.equal(await steps.nth(1).getAttribute('aria-current'), 'step');
      assert.equal(await root.locator('.sc-keys').evaluate(el => getComputedStyle(el).opacity), '1');
      assert.equal(await root.locator('.sc-keys span').first().isVisible(), platform === 'Windows');
      await steps.last().press('Space');
      assert.equal(await root.locator('.sc-app').evaluate(el => getComputedStyle(el).opacity),'1');
      assert.equal(await root.locator('.sc-selected b').innerText(),file);
      assert.equal(await root.locator('.sc-action').first().innerText(),ko ? 'PDF 편집':'Edit PDF');
      assert.equal(await play.innerText(),ko ? '다시 보기':'Replay');
      assert.ok(await root.locator('.sc-brand img').evaluate(img => img.complete && img.naturalWidth>0));
      assert.equal(await root.locator('.sc-rail span').first().isVisible(), !mobile);
      const point = await root.locator('.sc-cursor').boundingBox();
      const action = await root.locator('.sc-action').first().boundingBox();
      assert.ok(point.x >= action.x && point.x < action.x+action.width &&
                point.y >= action.y && point.y < action.y+action.height, 'Pointer should finish inside Edit PDF');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.emulateMedia({reducedMotion:'no-preference'});
      await play.click();
      await page.waitForSelector('.sc-controls button:text("' + (ko ? '일시 정지':'Pause') + '")');
      await play.click();
      const position = () => root.locator('.sc-meter i').evaluate(el => el.style.transform);
      const pause = await position();
      await page.waitForTimeout(100);
      assert.equal(await position(),pause);
      assert.deepEqual(errors,[]);
      await page.close();
      console.log(platform,lang,width,'desktop shortcut steps, reduced motion and replay passed');
    }
    const page = await browser.newPage({ viewport:{width:1280, height:640}, reducedMotion:'no-preference' });
    await page.addInitScript(() => Object.defineProperty(navigator,'userAgentData',{value:{platform:'macOS'}}));
    await page.goto(base + 'about/');
    const root = page.locator('#shortcut');
    const player = root.locator('.sc-controls button');
    await player.waitFor();
    assert.equal(await player.innerText(),'Play');
    await root.evaluate(el => el.scrollIntoView({block:'center'}));
    for (const i of [1,2,3]) {
      await root.locator('li:nth-child(' + i + ') button[aria-current]').waitFor({timeout:4200});
    }
    await root.getByRole('button', { name:'Replay' }).waitFor({timeout:4500});
    await page.evaluate(() => window.scrollTo(0,0));
    await page.waitForTimeout(100);
    await root.evaluate(el => el.scrollIntoView({block:'center'}));
    await page.waitForTimeout(100);
    assert.equal(await player.innerText(),'Replay');
    console.log('Seven-second autoplay runs once when visible');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
