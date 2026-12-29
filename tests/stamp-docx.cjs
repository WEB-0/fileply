// Chrome + playwright-core + jszip: node tests/stamp-docx.cjs http://127.0.0.1:4173/
// Set STAMP_OUTPUT to keep the three Korean samples for checking in Word.
const { chromium } = require('playwright-core');
const Zip = require('jszip');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const base = new URL(process.argv[2] || 'http://127.0.0.1:4173/');
const output = process.env.STAMP_OUTPUT;

async function download(page, selector, extension) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.click(selector)]);
  assert.ok(file.suggestedFilename().endsWith('.'+extension), file.suggestedFilename());
  return fs.readFile(await file.path());
}

async function verify(page, kind, wordButton, pngButton, keep) {
  const data = await download(page, wordButton, 'docx');
  const zip = await Zip.loadAsync(data, {checkCRC32:true});
  const images = zip.file(/^word\/media\/.*\.png$/i);
  assert.equal(images.length, 1);
  const files = {};
  for (const file of zip.file(/\.(xml|rels)$/i)) {
    files[file.name] = await file.async('string');
    assert.doesNotMatch(files[file.name], /홍길동|SampleName|PrivateOrg|\/Users\//);
  }
  assert.match(files['[Content_Types].xml'], /image\/png/);
  assert.match(files['[Content_Types].xml'], /wordprocessingml\.document\.main\+xml/);

  const layout = await page.evaluate(files => {
    const docs = {};
    for (const [name,text] of Object.entries(files)) {
      const xml = new DOMParser().parseFromString(text, 'application/xml');
      if (xml.querySelector('parsererror')) throw Error('Invalid XML in '+name);
      docs[name] = xml;
    }
    const doc = docs['word/document.xml'];
    const wp = tag => doc.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing', tag);
    const anchor = wp('anchor')[0], size = wp('extent')[0];
    const blip = doc.getElementsByTagNameNS('*','blip')[0];
    const id = blip.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','embed');
    const rels = docs['word/_rels/document.xml.rels'].getElementsByTagNameNS('*','Relationship');
    const image = [...rels].find(r => r.getAttribute('Id') === id && r.getAttribute('Type').endsWith('/image'));
    return {
      count:wp('anchor').length, inline:wp('inline').length, none:wp('wrapNone').length,
      behind:anchor.getAttribute('behindDoc'), overlap:anchor.getAttribute('allowOverlap'),
      width:+size.getAttribute('cx'), height:+size.getAttribute('cy'),
      href:new URL(image.getAttribute('Target'),'https://example.org/word/document.xml').pathname.slice(1),
      text:[...doc.getElementsByTagNameNS('*','t')].map(t => t.textContent).join('').trim()
    };
  }, files);
  assert.equal(layout.count, 1);
  assert.equal(layout.inline, 0);
  assert.equal(layout.none, 1);
  assert.match(layout.behind, /^(0|false)$/);
  assert.match(layout.overlap, /^(1|true)$/);
  assert.equal(layout.href, images[0].name);
  assert.equal(layout.text, '');
  assert.ok(layout.width > 0 && layout.height > 0);
  const longestMm = Math.max(layout.width,layout.height)/36000;
  assert.ok(Math.abs(longestMm - (kind === 'stamp' ? 18 : 25)) < .01, kind+' '+longestMm);

  // The white clipboard setting and dark preview must not flatten the embedded PNG.
  const png = await images[0].async('nodebuffer');
  assert.ok(png.equals(await download(page, pngButton, 'png')), kind+' differs from standalone PNG');
  const stats = await page.evaluate(async ({encoded,kind}) => {
    const blob = new Blob([Uint8Array.from(atob(encoded), c => c.charCodeAt(0))], {type:'image/png'});
    const image = await createImageBitmap(blob);
    const {width,height} = image;
    const ctx = new OffscreenCanvas(width,height).getContext('2d');
    ctx.drawImage(image,0,0);
    image.close();
    const pixels = ctx.getImageData(0,0,width,height).data;
    let clear = 0, ink = 0;
    for (let i=0; i<pixels.length; i+=4) {
      if (!pixels[i+3]) clear++;
      else if ((pixels[i]-pixels[i+2]) * (kind === 'stamp' ? 1 : -1) > 80) ink++;
    }
    return {width,height,clear,ink};
  }, {encoded:png.toString('base64'),kind});
  assert.ok(stats.clear > stats.width*stats.height/4 && stats.ink > 10, JSON.stringify(stats));
  assert.ok(Math.abs(layout.width/layout.height * stats.height/stats.width - 1) < .01, kind);
  if (keep && output) await fs.writeFile(path.join(output,kind+'.docx'),data);
}

async function checkWidths(page) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const clipped = await page.locator('.card-act button:visible,.pad-bot button:visible').evaluateAll(buttons =>
    buttons.filter(b => b.scrollWidth > b.clientWidth+1).map(b => b.textContent));
  assert.deepEqual(clipped, []);
}

(async () => {
  if (output) await fs.mkdir(output, {recursive:true});
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage({serviceWorkers:'block'});
    page.setDefaultTimeout(12000);
    const errors = [], downloads = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('download', f => downloads.push(f.suggestedFilename()));
    await page.route(/^https?:/, r => new URL(r.request().url()).origin === base.origin ? r.continue() : r.abort());
    for (const [lang,width] of [['ko',1280],['en',320]]) {
      await page.setViewportSize({width,height:810});
      await page.goto(new URL('stamp/?lang='+lang,base).href);
      assert.equal(await page.locator('.card [data-act=docx]:visible').count(), 0);
      await page.fill('#fName', lang === 'ko' ? '홍길동' : 'SampleName');
      await page.fill('#fOrg','PrivateOrg');
      await page.click('#inkSw [data-c="#1D4ED8"]');
      await page.click('#bgSeg [data-bg=dark]');
      assert.equal(await page.inputValue('#copyBg'), 'white');
      for (const [group,count,id,kind] of [['sign',12,'pen','signature'],['stamp',7,'s_circle','stamp']]) {
        assert.equal(await page.locator('.card[data-group='+group+'] [data-act=docx]:visible').count(),count);
        const card = '.card[data-id='+id+'] ';
        await verify(page,kind,card+'[data-act=docx]',card+'[data-act=save]',lang==='ko');
      }
      await checkWidths(page);
      await page.fill('#fName','');
      await page.click('.tab[data-tab=draw]');
      if (await page.isEnabled('#padDocx')) {
        await page.click('#padDocx');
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
      await verify(page,'drawn','#padDocx','#padSave',lang==='ko');
      await checkWidths(page);
    }
    assert.equal(downloads.length,12,'Blank input must not download a file');
    assert.deepEqual(errors,[]);
    console.log('DOCX signature, stamp and drawing exports passed transparency, size and front-of-text checks.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
