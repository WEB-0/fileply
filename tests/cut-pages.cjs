// What one cannot see of a PDF page stays out of every format, and a page that Hangul cannot hold does not stop the others.
// node tests/cut-pages.cjs http://127.0.0.1:4173/
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' }), url = process.argv[2] || 'http://127.0.0.1:4173/', errors = [];
  /** A page with a made-up PDF opened on it. `build` gets what it needs to draw the pages of the PDF. */
  async function open(name, build, lang = 'ko') {
    const p = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true })).newPage();
    p.setDefaultTimeout(20000);
    p.on('pageerror', error => errors.push(error.message));
    await p.goto(url + '?dev&lang=' + lang);
    await p.waitForFunction(() => window.PS);
    const bytes = await p.evaluate(`(async build => {
      const L = await PS.lib.pdflib(), { newPdf, savePdf } = await import('./js/core/pdf.js'), pdf = await newPdf();
      const font = await pdf.embedFont(L.StandardFonts.Helvetica), form = pdf.getForm();
      const write = (page, text, x, y, size = 14) => page.drawText(text, { x, y, size, font });
      const type = (page, name, value, x, y, width, height, lines) => {
        const field = form.createTextField(name);
        if (lines) field.enableMultiline();
        field.setText(value);
        field.addToPage(page, { x, y, width, height, font });
        field.setFontSize(12);
      };
      const last = await build({ L, pdf, write, type });
      form.updateFieldAppearances(font);
      last?.();
      return [...await savePdf(pdf)];
    })(${build})`);
    await p.locator('#home-files').setInputFiles({ name, mimeType: 'application/pdf', buffer: Buffer.from(bytes) });
    await p.locator('.desk-page canvas').waitFor();
    p.bytes = bytes;
    p.line = () => p.locator('.desk-note').innerText();
    /** → { text, pictures } with the pixels of each picture as [width, height, share of red ones] */
    p.convert = async format => {
      const [download] = await Promise.all([p.waitForEvent('download'), p.click(`[data-format=${format}]`)]);
      const file = await readFile(await download.path());
      await p.locator('.desk-note.saved, .desk-note.warn').waitFor();
      if (format === 'txt') return { text: file.toString(), pictures: [] };
      return p.evaluate(async bytes => {
        const zip = await (await PS.lib.jszip()).loadAsync(Uint8Array.from(bytes)), text = [], pictures = [];
        for (const { name, dir } of Object.values(zip.files)) {
          if (dir || /thumbnail|Preview/i.test(name)) continue;
          if (/\.xml$/.test(name)) text.push((await zip.file(name).async('string')).replace(/<[^>]*>/g, ''));
          else if (/\.(png|jpe?g|bmp)$/i.test(name)) {
            const image = await createImageBitmap(await zip.file(name).async('blob')), { width, height } = image;
            const ctx = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d');
            ctx.drawImage(image, 0, 0);
            const { data } = ctx.getImageData(0, 0, width, height);
            let red = 0;
            for (let i = 0; i < data.length; i += 4) if (data[i] > 180 && data[i + 1] < 90 && data[i + 2] < 90) red++;
            pictures.push([width, height, red / (width * height)]);
          }
        }
        return { text: text.join(' '), pictures };
      }, [...file]);
    };
    return p;
  }

  async function cropped() {
    // The right part of the paper is cut away. The edge runs through two values and a line of text.
    const p = await open('cropped.pdf', `({ pdf, write, type }) => {
      const page = pdf.addPage([595, 842]);
      write(page, 'Application form', 60, 760);
      type(page, 'number', 'SEEN-700101 and so on up to UNSEEN-7654321', 60, 690, 300, 24);
      type(page, 'lines', 'first line stays\\nsecond line stays\\nthird line goes on and on and on BEYOND-EDGE', 60, 600, 300, 60, true);
      type(page, 'beside', 'BESIDE-THE-PAGE', 320, 560, 200, 24);
      write(page, 'A line of text that goes on PAST-THE-EDGE', 60, 520);
      page.setCropBox(0, 421, 190, 421);
    }`);
    for (const format of ['txt', 'docx', 'xlsx', 'hwpx', 'pptx']) {
      const { text } = await p.convert(format);
      assert.doesNotMatch(text, /7654321|UNSEEN|BEYOND|EDGE|BESIDE|PAST/, format);
      if (format === 'hwpx') assert.match(await p.line(), /1쪽은 가장자리에서 잘린 내용이 있어.* 쪽 전체를 그림으로 넣었습니다/);
      else if (format !== 'pptx') assert.match(text, /SEEN-700101[^]*first line stays/, format);
    }
    await p.context().close();

    // What is left of the page after its left part was cut away.
    const q = await open('left.pdf', `({ pdf, write, type }) => {
      const page = pdf.addPage([595, 842]);
      write(page, 'Right side of the form', 320, 760);
      type(page, 'number', 'HIDDEN-1234567 and the SHOWN-PART', 100, 690, 400, 24);
      page.setCropBox(215, 421, 380, 421);
    }`);
    for (const format of ['txt', 'docx', 'xlsx', 'hwpx']) {
      const { text } = await q.convert(format);
      assert.doesNotMatch(text, /HIDDEN|1234567/, format);
      if (format !== 'hwpx') assert.match(text, /SHOWN-PART/, format);
    }
    await q.context().close();

    // The lower half of a scan is cut away. A Hangul file would bring all of its picture out again.
    const r = await open('scan.pdf', `async ({ pdf, write }) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 595, height: 842 }), ctx = canvas.getContext('2d');
      ctx.fillStyle = '#eee'; ctx.fillRect(0, 0, 595, 421);
      ctx.fillStyle = '#e02020'; ctx.fillRect(0, 421, 595, 421);
      ctx.fillStyle = '#111'; ctx.font = '30px sans-serif'; ctx.fillText('Scanned letter', 60, 110);
      const picture = await pdf.embedPng(canvas.toDataURL()), page = pdf.addPage([595, 842]);
      page.drawImage(picture, { x: 0, y: 0, width: 595, height: 842 });
      write(page, 'Registered 2027', 60, 800);
      page.setCropBox(0, 421, 595, 421);
    }`);
    for (const format of ['hwpx', 'pptx']) {
      const { pictures } = await r.convert(format);
      assert.ok(pictures.length && pictures.every(([width, height, red]) => width > height && red < .01), format + ': only the upper half ' + JSON.stringify(pictures));
    }
    await r.context().close();

    // A printing house wants pictures to go some millimetres over the edge. That hides nothing, and the text stays text.
    const s = await open('brochure.pdf', `async ({ pdf, write }) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 612, height: 170 }), ctx = canvas.getContext('2d');
      ctx.fillStyle = '#2060c0'; ctx.fillRect(0, 0, 612, 170);
      const picture = await pdf.embedPng(canvas.toDataURL()), page = pdf.addPage([635, 882]);
      page.drawImage(picture, { x: 11.5, y: 700, width: 612, height: 170.5 });
      write(page, 'Brochure title', 80, 600);
      write(page, 'Sheet 7', 40, 6, 8);
      page.setCropBox(20, 20, 595, 842);
    }`);
    const brochure = (await s.convert('hwpx')).text.replace(/\s/g, '');
    assert.match(brochure, /Brochuretitle/);
    assert.doesNotMatch(brochure, /Sheet/);
    assert.doesNotMatch(await s.line(), /그림으로/);
    await s.context().close();
    console.log('Cropped pages: every format holds what one sees and nothing beside it passed');
  }

  async function refused() {
    // One box with a colour gradient made the engine turn the whole document down.
    const p = await open('pattern.pdf', `({ L, pdf, write }) => {
      const { context } = pdf, name = text => L.PDFName.of(text);
      for (const n of [1, 2, 3]) {
        const page = pdf.addPage([595, 842]);
        write(page, 'Page number ' + n, 60, 760);
        write(page, 'Words that can be edited', 60, 730);
        if (n !== 2) continue;
        const pattern = context.register(context.obj({ Type: 'Pattern', PatternType: 2, Shading: { ShadingType: 2, ColorSpace: 'DeviceRGB', Coords: [60, 0, 360, 0],
          Extend: [true, true], Function: { FunctionType: 2, Domain: [0, 1], C0: [.9, .1, .1], C1: [.2, .4, .9], N: 1 } } }));
        page.node.Resources().set(name('Pattern'), context.obj({ P1: pattern }));
        page.pushOperators(L.PDFOperator.of('cs', [name('Pattern')]), L.PDFOperator.of('scn', [name('P1')]), L.rectangle(60, 400, 300, 200), L.fill());
      }
    }`);
    const { text, pictures } = await p.convert('hwpx'), words = text.replace(/\s/g, '');
    for (const n of [1, 3]) assert.match(words, new RegExp('Pagenumber' + n + 'Wordsthatcanbeedited'), 'page ' + n + ' stays text');
    assert.doesNotMatch(words, /Pagenumber2/);
    assert.equal(pictures.length, 1);
    assert.ok(pictures[0][1] > pictures[0][0] && pictures[0][2] > .005, 'the page with its gradient ' + pictures);
    assert.match(await p.line(), /(?<![\d-])2쪽은 한글 파일로 옮길 수 없는 무늬나 그림, 입력값이 있어 쪽 전체를 그림으로 넣었습니다/);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the message fits');
    // The tool says the same, also for a part of the pages.
    const notes = await p.evaluate(async bytes => {
      const { default: tool } = await import('./js/tools/pdf-to-hwpx.js'), files = [new File([Uint8Array.from(bytes)], 'pattern.pdf')];
      const notes = [];
      for (const pages of ['2-3', '1, 3']) notes.push(tool.resultNote([await tool.run({ files, opts: { pages }, progress() {} })]));
      return notes;
    }, p.bytes);
    assert.match(notes[0], /^2쪽은 한글 파일로 옮길 수 없는/);
    assert.doesNotMatch(notes[1], /그림으로/);
    await p.context().close();

    // The engine leaves out a value that is longer than its box.
    const q = await open('long.pdf', `({ L, pdf, write, type }) => {
      const pages = [pdf.addPage([595, 842]), pdf.addPage([595, 842])];
      write(pages[0], 'Application form', 60, 760);
      type(pages[0], 'long', 'The value begins here and goes on for much longer than the box', 60, 690, 120, 24);
      write(pages[1], 'Second page', 60, 760);
      type(pages[1], 'short', 'SHORT-VALUE', 60, 690, 200, 24);
      // A date is kept in one way and shown in another.
      type(pages[1], 'date', '2 Jan 2027', 60, 650, 200, 24);
      return () => pdf.getForm().getTextField('date').acroField.dict.set(L.PDFName.of('V'), L.PDFString.of('02/01/27'));
    }`);
    const long = await q.convert('hwpx');
    assert.match(await q.line(), /(?<![\d-])1쪽은 한글 파일로 옮길 수 없는/);
    assert.match(long.text.replace(/\s/g, ''), /Secondpage[^]*SHORT-VALUE[^]*2Jan2027/);
    assert.ok(long.pictures.some(([width, height]) => width > 1000 && height > width), 'the page with the long value is there');
    await q.context().close();
    console.log('Hangul: pages that the engine turns down become pictures, all others stay text passed');
  }

  try {
    const results = await Promise.allSettled([cropped(), refused()]);
    for (const { reason } of results) if (reason) throw reason;
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
