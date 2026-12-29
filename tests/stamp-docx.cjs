// Chrome + playwright-core + jszip: node tests/stamp-docx.cjs http://127.0.0.1:4173/
// Set STAMP_OUTPUT to keep the three Korean samples for both Word and Excel.
const { chromium } = require('playwright-core');
const Zip = require('jszip');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const base = new URL(process.argv[2] || 'http://127.0.0.1:4173/');
const output = process.env.STAMP_OUTPUT;
const {cardButton, drawButton, download, checkDialog, checkBlankDrawing} = require('./stamp-dialog.cjs');

async function checkDocument(page, data, format, kind, standalone) {
  const zip = await Zip.loadAsync(data, {checkCRC32:true});
  const images = zip.file(/^(word|xl)\/media\/.*\.png$/i);
  assert.equal(images.length, 1);
  const files = {};
  for (const file of zip.file(/\.(xml|rels)$/i)) {
    files[file.name] = await file.async('string');
    assert.doesNotMatch(files[file.name], /홍길동|SampleName|PrivateOrg|\/Users\//);
  }
  assert.match(files['[Content_Types].xml'], /image\/png/);
  assert.match(files['[Content_Types].xml'], format === 'xlsx'
    ? /spreadsheetml\.sheet\.main\+xml/ : /wordprocessingml\.document\.main\+xml/);

  const layout = await page.evaluate(({files,format}) => {
    const docs = {};
    for (const [name,text] of Object.entries(files)) {
      const xml = new DOMParser().parseFromString(text, 'application/xml');
      if (xml.querySelector('parsererror')) throw Error('Invalid XML in '+name);
      docs[name] = xml;
    }
    const find = (node, tag) => [...node.getElementsByTagNameNS('*',tag)];
    const related = (source, node, type) => {
      const id = node.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships',
        type === 'image' ? 'embed' : 'id');
      const part = source.replace(/[^/]+$/, '_rels/$&.rels');
      const ref = find(docs[part], 'Relationship').find(r => r.getAttribute('Id') === id && r.getAttribute('Type').endsWith('/'+type));
      if (!id || !ref || ref.getAttribute('TargetMode') === 'External') throw Error('Missing embedded '+type);
      return new URL(ref.getAttribute('Target'),'https://example.org/'+source).pathname.slice(1);
    };
    let source = 'word/document.xml';
    if (format === 'xlsx') {
      const workbook = 'xl/workbook.xml';
      const sheets = find(docs[workbook],'sheet');
      if (sheets.length !== 1) throw Error('Expected one worksheet');
      const sheet = related(workbook, sheets[0], 'worksheet');
      if (find(docs[sheet],'picture').length) throw Error('Picture stored as sheet background');
      if (find(docs[sheet],'c').length) throw Error('Unexpected worksheet cells');
      source = related(sheet, find(docs[sheet],'drawing')[0], 'drawing');
    }
    const doc = docs[source];
    const excel = format === 'xlsx';
    const ns = 'http://schemas.openxmlformats.org/drawingml/2006/'+(excel ? 'spreadsheetDrawing' : 'wordprocessingDrawing');
    const tags = name => doc.getElementsByTagNameNS(ns,name);
    const anchors = tags(excel ? 'oneCellAnchor' : 'anchor');
    const anchor = anchors[0], size = tags(excel ? 'ext' : 'extent')[0];
    const dimensions = {
      count:anchors.length,
      width:+size.getAttribute('cx'), height:+size.getAttribute('cy'),
      href:related(source, find(anchor,'blip')[0], 'image'),
      text:find(doc,'t').map(t => t.textContent).join('').trim()
    };
    if (excel) return {...dimensions, pictures:tags('pic').length, from:tags('from').length,
      printable:tags('clientData')[0].getAttribute('fPrintsWithSheet')};
    return {...dimensions, inline:tags('inline').length, none:tags('wrapNone').length,
      behind:anchor.getAttribute('behindDoc'), overlap:anchor.getAttribute('allowOverlap')};
  }, {files,format});
  assert.equal(layout.count, 1);
  if (format === 'xlsx') {
    assert.equal(layout.pictures, 1);
    assert.equal(layout.from, 1);
    assert.match(layout.printable, /^(1|true)$/);
  } else {
    assert.equal(layout.inline, 0);
    assert.equal(layout.none, 1);
    assert.match(layout.behind, /^(0|false)$/);
    assert.match(layout.overlap, /^(1|true)$/);
  }
  assert.equal(layout.href, images[0].name);
  assert.equal(layout.text, '');
  assert.ok(layout.width > 0 && layout.height > 0);
  const longestMm = Math.max(layout.width,layout.height)/36000;
  assert.ok(Math.abs(longestMm - (kind === 'stamp' ? 18 : 25)) < .01, kind+' '+longestMm);

  // The white clipboard setting and dark preview must not flatten the embedded PNG.
  const png = await images[0].async('nodebuffer');
  assert.ok(png.equals(standalone), format+' '+kind+' differs from standalone PNG');
  return layout;
}

async function verify(page, kind, button, pngButton, keep) {
  const png = await download(page, pngButton, 'png');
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
  for (const format of ['docx','xlsx']) {
    const data = await download(page,button,format);
    const layout = await checkDocument(page,data,format,kind,png);
    assert.ok(Math.abs(layout.width/layout.height * stats.height/stats.width - 1) < .01, kind);
    if (keep && output) await fs.writeFile(path.join(output,kind+'.'+format),data);
  }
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
      assert.equal(await page.locator('.card '+cardButton+':visible').count(), 0);
      await page.fill('#fName', lang === 'ko' ? '홍길동' : 'SampleName');
      await page.fill('#fOrg','PrivateOrg');
      if (lang === 'en') await page.selectOption('#fScale','6');
      await page.click('#inkSw [data-c="#1D4ED8"]');
      await page.click('#bgSeg [data-bg=dark]');
      assert.equal(await page.inputValue('#copyBg'), 'white');
      await checkDialog(page);
      for (const [group,count,id,kind] of [['sign',12,'pen','signature'],['stamp',7,'s_circle','stamp']]) {
        assert.equal(await page.locator('.card[data-group='+group+'] '+cardButton+':visible').count(),count);
        const card = '.card[data-id='+id+'] ';
        await verify(page,kind,card+cardButton,card+'[data-act=save]',lang==='ko');
      }
      await checkWidths(page);
      await page.fill('#fName','');
      await page.click('.tab[data-tab=draw]');
      await checkBlankDrawing(page);
      await page.locator('#penPick').evaluate(el => { el.value='#1d4ed8'; el.dispatchEvent(new Event('input')); });
      const pad = page.locator('#pad');
      await pad.scrollIntoViewIfNeeded();
      const {x,y,width:w} = await pad.boundingBox();
      await page.mouse.move(x+w*.15,y+130);
      await page.mouse.down();
      for (const [dx,dy] of [[.38,42],[.29,150],[.54,82],[.48,130],[.85,100]])
        await page.mouse.move(x+w*dx,y+dy,{steps:12});
      await page.mouse.up();
      await verify(page,'drawn',drawButton,'#padSave',lang==='ko');
      await checkWidths(page);
    }
    assert.equal(downloads.length,18,'Blank input and Escape must not download a file');
    assert.deepEqual(errors,[]);
    console.log('DOCX and XLSX signature, stamp and drawing exports passed transparency, size and placement checks.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
