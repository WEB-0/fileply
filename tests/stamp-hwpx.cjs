// With Chrome, playwright-core and jszip: node tests/stamp-hwpx.cjs http://127.0.0.1:4173/
// Set STAMP_OUTPUT to retain the three Korean examples for testing in Hancom.
// STAMP_HWP=1 additionally allows the rhwp JS/Wasm downloads and checks legacy HWP.
const { chromium } = require('playwright-core');
const Zip = require('jszip');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const base = new URL(process.argv[2] || 'http://127.0.0.1:4173/');
const output = process.env.STAMP_OUTPUT;
const testHwp = process.env.STAMP_HWP === '1';

async function download(page, selector, extension) {
  const [file] = await Promise.all([
    page.waitForEvent('download', {timeout:extension === 'hwp' ? 60000 : 12000}),
    page.click(selector)
  ]);
  assert.ok(file.suggestedFilename().endsWith('.' + extension), file.suggestedFilename());
  return fs.readFile(await file.path());
}

async function verifyHwp(page, kind, button, expected) {
  const data = await download(page, button, 'hwp');
  assert.equal(data.subarray(0,8).toString('hex'), 'd0cf11e0a1b11ae1', kind + ' OLE signature');
  assert.ok(data.includes('HWP Document File'), kind + ' HWP header');
  for (const entry of ['FileHeader','BodyText','Section0','BinData']) {
    assert.ok(data.includes(Buffer.from(entry + '\0','utf16le')), kind + ' missing ' + entry);
  }
  // A valid OLE container can still open with only part of the image visible.
  // Verify the natural pixel size as well as the intended size on paper.
  const roundTrip = await page.evaluate(async encoded => {
    const {lib} = await import('../js/core/libs.js');
    const {HwpDocument} = await lib.rhwp();
    const doc = new HwpDocument(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)));
    try {
      return btoa(Array.from(doc.exportHwpx(), byte => String.fromCharCode(byte)).join(''));
    } finally {
      doc.free();
    }
  }, data.toString('base64'));
  const zip = await Zip.loadAsync(roundTrip, {base64:true,checkCRC32:true});
  const png = await zip.file(/^BinData\/.*\.png$/i)[0].async('nodebuffer');
  assert.equal(png.toString('base64'), expected.embedded);
  const xml = await zip.file('Contents/section0.xml').async('string');
  assert.match(xml, /<hp:pic [^>]*textWrap="IN_FRONT_OF_TEXT"/);
  assert.match(xml, /<hp:pos [^>]*treatAsChar="0"/);
  assert.match(xml, /<hp:pos [^>]*allowOverlap="1"/);
  for (const [axis, offset] of [['width',16], ['height',20]]) {
    assert.ok(xml.match(/<hp:sz [^>]+/)[0].includes(axis+'="'+expected.layout[axis]+'"'));
    assert.ok(xml.includes('dim'+axis+'="'+png.readUInt32BE(offset)*75+'"'), 'Clipped HWP ' + kind);
  }
  if (output) await fs.writeFile(path.join(output, kind + '.hwp'), data);
}

async function verify(page, kind, button, pngButton, keep) {
  const data = await download(page, button, 'hwpx');
  const zip = await Zip.loadAsync(data, {checkCRC32:true});
  assert.equal(await zip.file('mimetype').async('string'), 'application/hwp+zip');
  const images = zip.file(/^BinData\/.*\.png$/i);
  assert.equal(images.length, 1);
  const files = {};
  for (const file of zip.file(/\.(xml|hpf|rdf|txt)$/i)) {
    files[file.name] = await file.async('string');
    assert.doesNotMatch(files[file.name], /홍길동|SampleName|PrivateOrg|결재용 서명 시험|담당자|CLP\w+\.png|\/Users\//);
  }
  const layout = await page.evaluate(files => {
    const docs = {};
    for (const [name, text] of Object.entries(files)) {
      if (name.endsWith('.txt')) continue;
      const xml = new DOMParser().parseFromString(text, 'application/xml');
      if (xml.querySelector('parsererror')) throw Error('Invalid XML in ' + name);
      docs[name] = xml;
    }
    const pics = docs['Contents/section0.xml'].getElementsByTagNameNS('*', 'pic');
    const attr = (tag, key) => pics[0].getElementsByTagNameNS('*', tag)[0].getAttribute(key);
    const manifest = docs['Contents/content.hpf'];
    for (const meta of manifest.getElementsByTagNameNS('*', 'meta')) {
      if (/^(creator|lastsaveby)$/i.test(meta.getAttribute('name')) && !/^(Fileply)?$/i.test(meta.textContent.trim()))
        throw Error('Unexpected personal metadata');
    }
    const items = manifest.getElementsByTagNameNS('*', 'item');
    const item = [...items].find(node => node.getAttribute('id') === attr('img', 'binaryItemIDRef'));
    return {
      count:pics.length, wrap:pics[0].getAttribute('textWrap'), inline:attr('pos','treatAsChar'),
      width:+attr('sz','width'), height:+attr('sz','height'), href:item.getAttribute('href')
    };
  }, files);
  assert.equal(layout.count, 1);
  assert.equal(layout.wrap, 'IN_FRONT_OF_TEXT');
  assert.equal(layout.inline, '0');
  assert.equal(layout.href, images[0].name);
  assert.ok(layout.width > 0 && layout.height > 0);
  const longestMm = Math.max(layout.width,layout.height)*25.4/7200;
  assert.ok(Math.abs(longestMm - (kind === 'stamp' ? 18 : 25)) < .01, kind + ' ' + longestMm);

  // The copy setting and the dark preview must not flatten either PNG.
  const standalone = await download(page, pngButton, 'png');
  const embedded = await images[0].async('base64');
  for (const png of [embedded, standalone.toString('base64')]) {
    const stats = await page.evaluate(async ({png, kind}) => {
      const image = await createImageBitmap(await (await fetch('data:image/png;base64,'+png)).blob());
      const {width, height} = image;
      const ctx = new OffscreenCanvas(width,height).getContext('2d');
      ctx.drawImage(image,0,0);
      image.close();
      const pixels = ctx.getImageData(0,0,width,height).data;
      let clear = 0, ink = 0;
      for (let i=0; i<pixels.length; i+=4) {
        if (!pixels[i+3]) clear++;
        else if ((pixels[i]-pixels[i+2]) * (kind === 'stamp' ? 1 : -1) > 80) ink++;
      }
      return {clear, ink, width, height};
    }, {png, kind});
    assert.ok(stats.clear > stats.width * stats.height / 4 && stats.ink > 10, JSON.stringify(stats));
    if (png === embedded) {
      assert.ok(Math.abs(layout.width/layout.height * stats.height/stats.width - 1) < .01, kind);
    }
  }
  if (keep && output) await fs.writeFile(path.join(output, kind + '.hwpx'), data);
  return {embedded, layout};
}

(async () => {
  if (output) await fs.mkdir(output, {recursive:true});
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage({serviceWorkers:'block'});
    page.setDefaultTimeout(12000);
    const errors = [], downloads = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('download', file => downloads.push(file.suggestedFilename()));
    const { URLS } = await import('../js/core/libs.js');
    await page.route(/^https?:/, route => {
      const req = route.request(), url = req.url();
      if (new URL(url).origin === base.origin) return route.continue();
      if (testHwp && req.method() === 'GET' && [URLS.rhwp,URLS.rhwpWasm].includes(url)) return route.continue();
      return route.abort();
    });
    for (const [lang,width] of [['ko',1280], ['en',320]]) {
      await page.setViewportSize({width,height:810});
      await page.goto(new URL('stamp/?lang='+lang,base).href);
      assert.equal(await page.locator('.card [data-act^=hwp]:visible').count(), 0);
      await page.fill('#fName', lang === 'ko' ? '홍길동' : 'SampleName');
      await page.fill('#fOrg','PrivateOrg');
      await page.click('#inkSw [data-c="#1D4ED8"]');
      await page.click('#bgSeg [data-bg=dark]');
      assert.equal(await page.inputValue('#copyBg'), 'white');
      for (const [group,count,id,kind] of [['sign',12,'pen','signature'],['stamp',7,'s_circle','stamp']]) {
        for (const format of ['hwpx','hwp']) {
          assert.equal(await page.locator('.card[data-group='+group+'] [data-act='+format+']:visible').count(), count);
        }
        const card = '.card[data-id='+id+'] ';
        const expected = await verify(page,kind,card+'[data-act=hwpx]',card+'[data-act=save]',lang==='ko');
        if (testHwp && lang === 'ko') await verifyHwp(page,kind,card+'[data-act=hwp]',expected);
        if (!testHwp && kind === 'signature') {
          await page.click(card+'[data-act=hwp]');
          await page.locator('#toast.on').filter({hasText:/HWP를 만들지 못|Could not create the HWP/}).waitFor();
          assert.ok(await page.isEnabled(card+'[data-act=hwp]'));
        }
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.fill('#fName','');
      await page.click('.tab[data-tab=draw]');
      for (const button of ['#padHwpx','#padHwp']) {
        assert.ok(await page.isVisible(button));
        if (!await page.isEnabled(button)) continue;
        await page.click(button);
        await page.locator('#toast.on').filter({hasText:/먼저 서명|Draw a signature first/i}).waitFor();
      }
      await page.locator('#penPick').evaluate(el => { el.value='#1d4ed8'; el.dispatchEvent(new Event('input')); });
      const pad = page.locator('#pad');
      await pad.scrollIntoViewIfNeeded();
      const {x,y,width:w} = await pad.boundingBox();
      await page.mouse.move(x+w*.15,y+130);
      await page.mouse.down();
      for (const [dx,dy] of [[.38,42],[.29,150],[.54,82],[.48,130],[.85,100]])
        await page.mouse.move(x+w*dx,y+dy,{steps:12});
      await page.mouse.up();
      const drawn = await verify(page,'drawn','#padHwpx','#padSave',lang==='ko');
      if (testHwp && lang === 'ko') await verifyHwp(page,'drawn','#padHwp',drawn);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    assert.equal(downloads.length,testHwp ? 15 : 12,'Blank input must not download a file');
    assert.deepEqual(errors,[]);
    console.log('HWPX signature, stamp and drawing exports passed with transparent ink and front-of-text placement.');
    if (testHwp) console.log('HWP signature, stamp and drawing exports passed image, size and placement checks.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
