const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const url = process.argv[2] || 'http://127.0.0.1:19743/';
(async () => {
  const b = await chromium.launch({channel:'chrome'});
  try {
    const p = await b.newPage({viewport:{width:390,height:840}});
    p.setDefaultTimeout(14000);
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(url + '?lang=en&dev');
    await p.waitForFunction(() => window.PS);
    await p.evaluate(async () => {
      const source = await PS.sample.image(600, 500);
      // APP1 with a synthetic TIFF GPS pointer and a GPS latitude reference.
      const exif = Uint8Array.from([
        255,225,0,52,69,120,105,102,0,0,73,73,42,0,8,0,0,0,
        1,0,37,136,4,0,1,0,0,0,26,0,0,0,0,0,0,0,
        1,0,1,0,2,0,2,0,0,0,78,0,0,0,0,0,0,0,
      ]);
      const f = new File([source.slice(0,2), exif, source.slice(2)],'contact-010-1234-5678.jpg',{type:'image/jpeg'});
      PS.go('share-check', [f, await PS.sample.pdf(2), new File(['bad'],'bad.png'), new File(['hi'],'data.txt')]);
    });
    await p.getByText(/Unsupported format/).first().waitFor();
    const report = await p.locator('.tool-body').innerText();
    for (const message of ['phone pattern','GPS tags found','600 × 500','Document metadata',
      'Could not inspect contents','Unsupported format']) assert.ok(report.includes(message), message);
    await p.fill('.review-bar input','1');
    assert.ok(await p.locator('.review-head small.review-warning').count());
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.REVIEW_SHOT) await p.screenshot({path:process.env.REVIEW_SHOT});
    await p.click('.review-copy .btn-primary');
    await p.waitForSelector('.result-compare');
    assert.equal(await p.inputValue('.name-inp'),'photo-1');
    await p.click('.next [data-tool=share-check]');
    await p.waitForSelector('.review-details');
    const clean = await p.innerText('.review-details');
    assert.doesNotMatch(clean,/GPS tags found|phone pattern/);
    assert.match(clean,/None detected/);
    assert.deepEqual(errors,[]);
    console.log('GPS, name flags, PDF, corrupt files, thresholds and rechecked copy passed');
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
