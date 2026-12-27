const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:19743/';
(async()=>{
  const b = await chromium.launch({channel:'chrome'});
  try {
    for (const [lang,width,height] of [['ko',1110,640],['en',1440,880]]) {
      const p = await b.newPage({viewport:{width,height}});
      const errors = [];
      p.on('pageerror',e=>errors.push(e.message));
      p.setDefaultTimeout(18000);
      await p.goto(base+'?lang='+lang+'&dev');
      await p.waitForFunction(()=>window.PS);
      await p.evaluate(async()=>PS.go('photo-form',[await PS.sample.image(1400,1250)]));
      await p.locator('.work-side select').first().selectOption('passport');
      const sliders = p.locator('input[type=range]:visible');
      await sliders.first().fill('130');
      const preview = p.locator('.photo-position canvas');
      await preview.waitFor();
      const r = await preview.boundingBox();
      assert.ok(r.y>=68 && r.y+r.height<=height);
      const button = p.locator('.work-run .btn-primary');
      const rect = await button.boundingBox();
      assert.ok(rect.y+rect.height<=height);
      const drag = async (dx,dy)=>{
        await p.mouse.move(r.x+r.width/2,r.y+r.height/2);
        await p.mouse.down();
        await p.mouse.move(r.x+r.width/2+dx,r.y+r.height/2+dy,{steps:6});
        await p.mouse.up();
      };
      const original = await preview.elementHandle();
      await drag(r.width,-r.height);
      assert.equal(await sliders.nth(1).inputValue(),'0');
      assert.equal(await sliders.nth(2).inputValue(),'100');
      // A completed drag must not replace the canvas on the next debounced update.
      await p.waitForTimeout(450);
      assert.ok(await original.evaluate(el=>el.isConnected));
      await drag(-r.width*.2,r.height*.1);
      const values = await sliders.evaluateAll(a=>a.map(n=>Number(n.value)));
      assert.ok(values[1]>0 && values[1]<50 && values[2]<100 && values[2]>0);
      await preview.evaluate(c=>{
        const small = document.createElement('canvas');
        small.width=32;small.height=40;
        window.pixels = image=>{
          const ctx = small.getContext('2d');
          ctx.drawImage(image,0,0,32,40);
          return ctx.getImageData(0,0,32,40).data;
        };
        window.expected = pixels(c);
      });
      await button.click();
      await p.waitForSelector('.result-item');
      const diff = await p.evaluate(async()=>{
        const {shelf} = await import('./js/core/shelf.js');
        const image = await createImageBitmap(shelf.selection[0]);
        const data = pixels(image);
        image.close();
        return data.reduce((sum,v,i)=>sum+Math.abs(v-expected[i]),0)/data.length;
      });
      assert.ok(diff<6,'preview and exported photo differ by '+diff);
      assert.deepEqual(errors,[]);
      console.log(lang,width,'crop fits, drag limits, offsets and JPEG checked',values,diff);
      await p.close();
    }
  } finally {await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
