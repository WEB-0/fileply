// Paper that was scanned on its side or upside down: every format holds what it holds if the page stands upright.
// node tests/lying-scans.cjs http://localhost:4173/
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage(), errors = [];
    p.on('pageerror', error => errors.push(error.message));
    await p.goto(base + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    await p.evaluate(async () => {
      const { lib } = await import('./js/core/libs.js');
      const { newPdf, savePdf, openDoc, renderPage } = await import('./js/core/pdf.js');
      const { rotateCanvas } = await import('./js/core/image.js');
      const { degrees } = await lib.pdflib();
      // Points from the top left of an A4 page.
      const letters = [['Yearly report', 80, 110, 26], ...[...'abcdefghijkl'].map((c, i) => [`Part ${c} tells what the school did in this year`, 80, 150 + i * 20, 13]),
        ['Item', 90, 445, 13], ['Count', 290, 445, 13], ['Pencil', 90, 475, 13], ['12', 290, 475, 13], ['Paper', 90, 505, 13], ['345', 290, 505, 13]];
      const rules = [...[430, 460, 490, 520].map(y => [80, y, 400, .8]), ...[80, 280, 479.2].map(x => [x, 430, .8, 90.8])];
      const k = 200 / 72, upright = document.createElement('canvas'), g = upright.getContext('2d');
      upright.width = Math.round(595 * k);
      upright.height = Math.round(842 * k);
      g.scale(k, k);
      g.fillStyle = 'white';
      g.fillRect(0, 0, 595, 842);
      for (const [str, x, y, size] of letters) {
        // Every letter is red at its top and blue at its foot.
        const ink = g.createLinearGradient(0, y - size * .72, 0, y);
        [[0, '#d00000'], [.45, '#d00000'], [.55, '#0000d0'], [1, '#0000d0']].forEach(stop => ink.addColorStop(...stop));
        g.fillStyle = ink;
        g.font = `${size}px Arial`;
        g.fillText(str, x, y);
      }
      g.fillStyle = 'black';
      for (const rule of rules) g.fillRect(...rule);

      // So the stand-in for the engine sees which way they stand, on a part of a page as well. Only upright ones make it sure.
      const stands = canvas => {
        const { width, height } = canvas, { data } = canvas.getContext('2d').getImageData(0, 0, width, height), sides = [0, 0, 0, 0], far = 12;
        const red = (x, y) => data[(y * width + x) * 4] - data[(y * width + x) * 4 + 2];
        for (let y = far; y < height - far; y += 2) for (let x = far; x < width - far; x += 2)
          if (red(x, y) > 90) [[0, far], [-far, 0], [0, -far], [far, 0]].forEach(([dx, dy], i) => { if (red(x + dx, y + dy) < -90) sides[i]++; });
        return sides[0] > 1.5 * Math.max(...sides.slice(1));
      };
      const ruler = document.createElement('canvas').getContext('2d');
      const lineOf = ([str, x, y, size], scale, confidence) => {
        ruler.font = `${size}px Arial`;
        const at = count => (x + ruler.measureText(str.slice(0, count)).width) * scale, box = (from, to) => ({ x0: at(from), x1: at(to), y0: (y - size * .72) * scale, y1: y * scale });
        return { text: str + '\n', bbox: box(0, str.length), baseline: { y0: y * scale, y1: y * scale },
          words: [...str.matchAll(/\S+/g)].map(({ 0: text, index }) => ({ text, bbox: box(index, index + text.length), confidence })) };
      };
      // How sure it is of an upright page and of another one, and of parts of them.
      Object.assign(window, { looks: [], sure: { page: [92, 30], part: [92, 30] } });
      lib.tesseract = async () => ({ createWorker: async () => ({
        async recognize(canvas) {
          const { width, height } = canvas, isWhole = Math.abs(Math.max(width, height) / Math.min(width, height) - 842 / 595) < .01, isUpright = stands(canvas);
          const kind = isWhole ? 'page' : 'part';
          window.looks.push(`${kind} ${isUpright ? 'upright' : 'lying'}`);
          const seen = !isUpright ? [['wwmm uunn mmww', 80, 110, 13]] : isWhole ? letters : letters.slice(0, 1);
          const lines = seen.map(line => lineOf(line, width / 595, window.sure[kind][isUpright ? 0 : 1]));
          return { data: { text: lines.map(line => line.text).join(''), lines } };
        },
        async terminate() {},
      }) });

      // Each page is how far the paper lies turned in the scanner, how the file turns the page, and a line of text on it.
      const scanOf = (paper) => async (...list) => {
        const pdf = await newPdf();
        for (const [lie, rotate = 0, mark] of list) {
          const [w, h] = lie % 180 ? [842, 595] : [595, 842], page = pdf.addPage([w, h]);
          page.drawImage(await pdf.embedPng(rotateCanvas(paper, lie).toDataURL()), { width: w, height: h });
          page.setRotation(degrees(rotate));
          if (mark) page.drawText(mark, { x: w - 110, y: 12, size: 9 });
        }
        return new File([await savePdf(pdf)], 'scan.pdf', { type: 'application/pdf' });
      };
      // Without the lines of its table, it is read as it is, and only once.
      const plain = document.createElement('canvas'), paper = plain.getContext('2d');
      [plain.width, plain.height] = [upright.width, upright.height];
      paper.drawImage(upright, 0, 0);
      paper.scale(k, k);
      paper.fillStyle = 'white';
      for (const [x, y, w, h] of rules) paper.fillRect(x - 1, y - 1, w + 2, h + 2);
      window.trial = {
        scan: scanOf(upright), scanPlain: scanOf(plain), upright, rotateCanvas, renderPage, openDoc, letters,
        run: async (name, file, opts) => (await import(`./js/tools/${name}.js`)).default.run({ files: [file].flat(), opts, progress() {} }),
      };
    });

    // The last pages carry the line of the app that scanned them. On the page as it is read, it runs up or upside down.
    const pages = [[0], [90], [180], [270], [0, 180], [90, 270], [90, 0, 'Made by a scan app'], [180, 0, 'Made by another app']];
    const texts = await p.evaluate(async pages => {
      const { run, scan } = window.trial, file = window.trial.file = await scan(...pages);
      return (await run('pdf-to-text', file, { recognize: 'eng', separate: true })).map(({ text }) => text.trim());
    }, pages);
    assert.match(texts[0], /^Yearly report\n+Part a tells[\s\S]*Part l tells what the school did in this year\n+Item\tCount\nPencil\t12\nPaper\t345$/);
    // The line that stands on its head is above the heading.
    for (const [i, text] of texts.entries()) assert.equal(text, [i === 7 && pages[i][2], texts[0], i === 6 && pages[i][2]].filter(Boolean).join('\n'), `page ${i + 1}`);

    // An upright page is read once, as before. The parts that are tried come first if the lines run down, and after the page if it may stand on its head.
    const looks = await p.evaluate(async () => {
      const { run, scan } = window.trial, out = {};
      for (const lie of [0, 90, 180]) {
        window.looks = [];
        await run('pdf-to-text', await scan([lie]), { recognize: 'eng' });
        out[lie] = window.looks;
      }
      return out;
    });
    assert.deepEqual(looks[0], ['page upright']);
    assert.deepEqual([looks[90].at(-1), looks[90].filter(look => look.startsWith('page')).length, looks[90].length <= 3], ['page upright', 1, true], looks[90].join());
    assert.deepEqual(looks[180], ['page lying', 'part upright', 'page upright']);

    // If the parts do not tell much, the whole page decides. An upright page that is hard to read stays as it is.
    const unclear = await p.evaluate(async () => {
      const { run, scanPlain } = window.trial, { sure } = window, out = [];
      for (const [lie, doubts] of [[0], [90, { part: [58, 30] }], [0, { page: [55, 50], part: [92, 57] }]]) {
        Object.assign(window, { looks: [], sure: { ...sure, ...doubts } });
        const [{ text }] = await run('ocr', await scanPlain([lie]), { lang: 'eng', dpi: 200, out: 'txt', skipText: true });
        out.push({ text, looks: window.looks.slice(-3) });
      }
      window.sure = sure;
      return out;
    });
    assert.deepEqual(unclear.map(({ looks }) => looks), [['page upright'], ['part upright', 'page lying', 'page upright'], ['page upright', 'part lying', 'page lying']]);
    assert.match(unclear[0].text, /^Yearly report\nPart a tells/);
    for (const { text } of unclear) assert.equal(text, unclear[0].text);

    const office = await p.evaluate(async () => {
      const { file, run, scan } = window.trial, { lib } = await import('./js/core/libs.js'), JSZip = await lib.jszip();
      const open = async ({ blob, bytes }) => JSZip.loadAsync(blob ?? bytes), part = (zip, name) => zip.file(name).async('string');
      const docx = await part(await open(await run('pdf-to-docx', file, { mode: 'rich', recognize: 'eng' })), 'word/document.xml');
      const XLSX = await lib.xlsx(), { bytes } = await run('pdf-to-xlsx', file, { recognize: 'eng', rules: true, sheets: 'page' });
      const sheets = Object.values(XLSX.read(bytes).Sheets).map(sheet => XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false }));
      const slides = [];
      for (const lie of [0, 90, 180, 270]) {
        const zip = await open(await run('pdf-to-pptx', await scan([lie]), { mode: 'editable', recognize: 'eng', dpi: 100, size: 'page' })), slide = await part(zip, 'ppt/slides/slide1.xml');
        const picture = await createImageBitmap(await zip.file(Object.keys(zip.files).find(name => /^ppt\/media\/.*\.\w+$/.test(name))).async('blob'));
        slides.push({ size: (await part(zip, 'ppt/presentation.xml')).match(/<p:sldSz[^>]*>/)[0].match(/c[xy]="\d+"/g), texts: [...slide.matchAll(/<a:t>(.*?)<\/a:t>/g)].map(([, text]) => text),
          places: [...slide.matchAll(/<a:off x="(\d+)" y="(\d+)"/g)].map(([, x, y]) => [+x, +y]), picture: [picture.width, picture.height] });
      }
      return { docx, sheets, slides };
    });
    // In Word, all pages are as high as an upright one and hold its table.
    assert.deepEqual([...new Set(office.docx.match(/<w:pgSz[^>]*>/g).map(size => +size.match(/w:h="(\d+)"/)[1] > +size.match(/w:w="(\d+)"/)[1] && !/landscape/.test(size)))], [true]);
    assert.deepEqual([office.docx.match(/<w:tbl>/g).length, office.docx.match(/Yearly report/g).length, office.docx.match(/<w:drawing>/g)], [pages.length, pages.length, null]);
    assert.deepEqual(office.sheets[0].slice(-3).map(row => row.map(String)), [['Item', 'Count'], ['Pencil', '12'], ['Paper', '345']]);
    for (const [i, sheet] of office.sheets.entries()) assert.deepEqual(sheet, [...office.sheets[0], ...pages[i][2] ? [[pages[i][2]]] : []], `sheet ${i + 1}`);
    // A slide is as large as the upright page, and its words stand in the same places over a picture that lost them.
    for (const slide of office.slides.slice(1)) {
      assert.deepEqual([slide.size, slide.texts, slide.picture], [office.slides[0].size, office.slides[0].texts, office.slides[0].picture]);
      slide.places.forEach(([x, y], i) => office.slides[0].places[i].forEach((value, side) => assert.ok(Math.abs(value - [x, y][side]) < 20000, `${slide.texts[i]}: ${[x, y]}`)));
    }

    // A searchable PDF looks as before. The text under it runs along the lines of the picture.
    const layers = await p.evaluate(async () => {
      const { file, run, openDoc, renderPage, letters } = window.trial, { pageItems } = await import('./js/tools/_cv-text.js'), out = [];
      window.looks = [];
      const [pdf, { text }] = await run('ocr', file, { lang: 'eng', dpi: 200, out: 'both', skipText: true }), before = await openDoc(file), after = await openDoc(new File([pdf.bytes], 'after.pdf'));
      for (let n = 1; n <= before.numPages; n++) {
        const pixels = [];
        for (const doc of [before, after]) {
          const canvas = await renderPage(doc, n, { dpi: 50 });
          pixels.push(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data);
        }
        const page = await after.getPage(n);
        // The place of the heading and of the last number, seen with every turn of the page.
        const places = await Promise.all([0, 90, 180, 270].map(async rotation => {
          const { items } = await pageItems(page, { rotation }), found = ['Yearly', '345'].map(word => items.find(({ str, angled }) => !angled && str.startsWith(word)));
          return found.every(Boolean) && found.every(({ x, y }, i) => { const [, x0, y0] = letters.at(-i); return Math.abs(x - x0) < 2 && Math.abs(y - y0) < 4; }) && (rotation - page.rotate + 360) % 360;
        }));
        out.push({ same: pixels[0].every((value, i) => value === pixels[1][i]), turn: places.filter(place => place !== false) });
      }
      await Promise.all([before.destroy(), after.destroy()]);
      return { out, count: text.split('Part l tells').length - 1 };
    });
    assert.deepEqual(layers, { out: [0, 270, 180, 90, 180, 0, 270, 180].map(turn => ({ same: true, turn: [turn] })), count: pages.length });

    // The same goes for photos. What is edited has to stand upright, so the editor names the tool that turns the page.
    const others = await p.evaluate(async () => {
      const { run, upright, rotateCanvas, scan, openDoc } = window.trial, { recognizePage } = await import('./js/tools/_ed-ocr.js');
      const photos = await Promise.all([0, 90, 180, 270].map(async lie => new File([await new Promise(done => rotateCanvas(upright, lie).toBlob(done))], `photo${lie}.png`, { type: 'image/png' })));
      const read = await run('image-ocr', photos, { lang: 'eng', out: 'each' });
      const doc = await openDoc(await scan([0], [90], [180]));
      try {
        return { photos: [read].flat().map(({ text }) => text.trim()), editor: await Promise.all([1, 2, 3].map(n => recognizePage(doc, n, { lang: 'eng' }).then(rows => rows[0].text, error => error.message))) };
      } finally { await doc.destroy(); }
    });
    assert.equal(others.photos.length, 4);
    assert.match(others.photos[0], /^Yearly report\nPart a tells/);
    assert.deepEqual([...new Set(others.photos)], [others.photos[0]]);
    assert.equal(others.editor[0], 'Yearly report');
    for (const message of others.editor.slice(1)) assert.match(message, /옆으로 눕거나 거꾸로 놓여 있습니다.*‘페이지 회전’/);
    assert.deepEqual(errors, []);
    console.log('Scans on their side or upside down: text, Word, Excel, slides, searchable PDF, photos and the editor passed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
