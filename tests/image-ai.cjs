// Run the real local WASM models. No sample photos or remote model services.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright-core');
const site = process.argv[2] || 'http://127.0.0.1:4173/';

(async () => {
  const browser = await chromium.launch({channel: process.argv[3] || 'chrome'});
  const p = await browser.newPage({serviceWorkers:'block'});
  p.setDefaultTimeout(25000);
  const errors = [], requests = [];
  try {
    p.on('pageerror', e => errors.push(e.message));
    p.on('console', m => { if (process.env.AI_DEBUG) console.log(m.type(), m.text().slice(0,128)); });
    await p.route(/^https?:/, route => {
      const url = route.request().url();
      if (url.includes('/vendor/photo-ai/')) requests.push(url);
      if (url.startsWith(site) && route.request().method()==='GET') return route.continue();
      if (url.includes('/pretendard')) return route.abort();
      errors.push(url);
      return route.abort();
    });
    await p.goto(site + '?dev&lang=ko#/ai-cutout');
    await p.waitForSelector('.dropzone');
    await p.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width=321; canvas.height=243;
      const g = canvas.getContext('2d');
      const sky=g.createLinearGradient(0,0,300,211);
      sky.addColorStop(0,'#d9f1fa');sky.addColorStop(1,'#9cbbe0');
      g.fillStyle=sky;g.fillRect(0,0,321,243);
      const bulb=g.createRadialGradient(125,89,3,160,126,85);
      bulb.addColorStop(0,'#fff2a4');bulb.addColorStop(.5,'#fe8126');bulb.addColorStop(1,'#9b2110');
      g.fillStyle=bulb;g.beginPath();g.arc(160,126,84,0,Math.PI*2);g.fill();
      g.fillStyle='#264611';g.beginPath();g.ellipse(186,40,36,11,-.42,0,Math.PI*2);g.fill();
      const file = new File([await new Promise(r=>canvas.toBlob(r))],'귤.png',{type:'image/png'});
      window.PS.photo = file;
      window.PS.go('image-remove-bg',[file]);
    });
    await p.locator('.tool-modes [href="#/ai-cutout"]').click();
    await p.getByRole('button',{name:'AI로 배경 제거'}).waitFor();
    await p.waitForSelector('.ix-pane canvas');
    assert.equal(requests.length,0);
    const action = p.locator('.ix-side .btn-primary:visible').first();
    await action.click();
    await p.getByRole('button',{name:'중지',exact:true}).click();
    await p.getByRole('button',{name:'AI로 배경 제거'}).waitFor();
    for (const mode of ['cutout','enhance']) {
      // Both are a tab of another tool now. The photo goes along within one tool only.
      if (mode==='enhance') {
        await p.evaluate(() => window.PS.go('image-adjust',[window.PS.photo]));
        await p.locator('.tool-modes [href="#/ai-enhance"]').click();
      }
      await p.waitForSelector('.ix-pane canvas');
      await action.click();
      await p.waitForSelector('.ix-side button:has-text("PNG로 저장"):visible, .toast.error');
      assert.equal(await p.locator('.toast.error').count(),0, (await p.locator('.tool-body').innerText()).slice(-330));
      const view = p.locator('.ix-pane canvas');
      const metrics = await view.evaluate(c => {
        const pixel=(x,y)=>Array.from(c.getContext('2d').getImageData(x,y,1,1).data);
        return {width:c.width,height:c.height,center:pixel(c.width>>1,c.height>>1),edge:pixel(2,2)};
      });
      if (mode==='cutout') {
        assert.ok(metrics.center[3]>200 && metrics.edge[3]<50, JSON.stringify(metrics));
        await p.locator('.ix-side input[type=range]').fill('12');
      } else {
        assert.equal(metrics.width,963);assert.equal(metrics.height,729);
        assert.equal(metrics.center[3],255);
        assert.ok(metrics.center[0]>metrics.center[2]);
      }
      await p.setViewportSize({width:360,height:760});
      await p.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth, null, {timeout:2000});
      if (process.env.AI_SHOTS) await p.screenshot({path:process.env.AI_SHOTS+'/'+mode+'.png',fullPage:true});
      await p.setViewportSize({width:1280,height:840});
      await p.getByText('PNG로 저장',{exact:true}).click();
      const [download]=await Promise.all([p.waitForEvent('download'),p.locator('.result-buttons .btn-primary').first().click()]);
      const image=fs.readFileSync(await download.path());
      assert.equal(image.readUInt32BE(16),metrics.width);
      assert.equal(image.readUInt32BE(20),metrics.height);
      assert.equal(await p.locator('.result-item').count(),1);
      console.log(mode, metrics, download.suggestedFilename());
      if(mode==='cutout') await p.locator('.result-foot button').first().click();

    }
    assert.equal(requests.filter(u=>u.endsWith('.json')).length>=2,true);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
