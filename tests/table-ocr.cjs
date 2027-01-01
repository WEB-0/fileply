// Recognizing pages with a table. Between its lines, the engine sees no letters at all. So this runs the real one.
// node tests/table-ocr.cjs http://localhost:4173/
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
const rows = ['Item\tCount\tPrice\tNote', 'Pencil\t120\t3,500\tfor the', '\t\t\tfirst grade', 'Paper\t345\t12,000\twhite', 'Scissors\t67\t8,900\tkeep here', 'Total\t532\t24,400'];

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage(), errors = [];
    p.on('pageerror', error => errors.push(error.message));
    await p.goto(base + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    await p.evaluate(async () => {
      const { lib } = await import('./js/core/libs.js'), { newPdf, savePdf, openDoc } = await import('./js/core/pdf.js'), { rotateCanvas } = await import('./js/core/image.js');
      // Points from the top left of an A4 page. One cell holds two lines, and words are underlined above the table.
      const size = [595, 842], columns = [70, 190, 290, 400, 525], lines = [200, 240, 290, 330, 370, 410];
      const table = [['Item', 'Count', 'Price', 'Note'], ['Pencil', '120', '3,500', 'for the|first grade'], ['Paper', '345', '12,000', 'white'], ['Scissors', '67', '8,900', 'keep here'], ['Total', '532', '24,400', '']];
      const cells = table.flatMap((row, i) => row.flatMap((cell, k) => cell.split('|').map((text, n, { length }) => ({ text, x: columns[k] + 10, y: (lines[i] + lines[i + 1]) / 2 + 5 + (n - (length - 1) / 2) * 18 }))).filter(({ text }) => text));
      // A page can hold nothing but the table, whose first cell is empty. Its first row can have a fill, or its first column, too, or all of it.
      const draw = ({ hasTable = true, isBare = false, line = 'black', row = '', column = '', every = '', ink = 'black' } = {}) => {
        const k = 200 / 72, canvas = document.createElement('canvas'), g = canvas.getContext('2d');
        [canvas.width, canvas.height] = size.map(side => Math.round(side * k));
        g.fillStyle = 'white';
        g.fillRect(0, 0, canvas.width, canvas.height);
        g.scale(k, k);
        for (const [fill, width, height] of [[row, 455, hasTable ? 40 : 60], [column, 120, 210], [every, 455, 210]]) if (fill) {
          g.fillStyle = fill;
          g.fillRect(70, 200, width, height);
        }
        g.fillStyle = 'black';
        g.font = 'bold 24px Arial';
        if (!isBare) g.fillText('Yearly report', 70, 100);
        g.font = '14px Arial';
        if (!isBare) g.fillText('Please read the rules below before you start.', 70, 150);
        if (!isBare) g.fillRect(150, 153, 120, .8);
        if (hasTable) for (const { text, x, y } of cells.slice(isBare ? 1 : 0)) g.fillText(text, x, y);
        else {
          g.fillStyle = ink;
          g.fillText('This page has a frame and no table.', 90, 230);
          g.strokeRect(70, 200, 455, 60);
        }
        g.fillStyle = line;
        if (hasTable) for (const y of lines) g.fillRect(columns[0], y, columns.at(-1) - columns[0], .8);
        if (hasTable) for (const x of columns) g.fillRect(x, lines[0], .8, lines.at(-1) - lines[0]);
        return canvas;
      };

      // A photo of the page on a dark desk. Its edges run together, it is bent a little, and it gets less light at one side.
      const corners = [[.10, .06], [.92, .03], [.985, .93], [.03, .97]], bend = .004, solved = (from, to) => {
        const rows = from.flatMap(([x, y], i) => [[x, y, 1, 0, 0, 0, -to[i][0] * x, -to[i][0] * y, to[i][0]], [0, 0, 0, x, y, 1, -to[i][1] * x, -to[i][1] * y, to[i][1]]]);
        for (let c = 0; c < 8; c++) {
          rows.splice(c, 0, ...rows.splice(rows.reduce((best, row, r) => (r > c && Math.abs(row[c]) > Math.abs(rows[best][c]) ? r : best), c), 1));
          rows.forEach((row, r) => { if (r !== c) { const share = row[c] / rows[c][c]; row.forEach((_, k) => { row[k] -= share * rows[c][k]; }); } });
        }
        const [a, b, c, d, e, f, g, h] = rows.map((row, i) => row[8] / row[i]);
        return (x, y) => [(a * x + b * y + c) / (g * x + h * y + 1), (d * x + e * y + f) / (g * x + h * y + 1)];
      };
      const sheet = [[0, 0], [1, 0], [1, 1], [0, 1]], toPhoto = solved(sheet, corners), toSheet = solved(corners, sheet);
      const seenAt = (x, y) => toPhoto(x / size[0], y / size[1] - bend * Math.sin(Math.PI * x / size[0]));
      const photoOf = canvas => {
        const { width, height } = canvas, { data } = canvas.getContext('2d').getImageData(0, 0, width, height), photo = document.createElement('canvas'), g = photo.getContext('2d');
        [photo.width, photo.height] = [2400, 3200];
        const image = g.createImageData(2400, 3200);
        for (let y = 0, i = 0; y < 3200; y++) for (let x = 0; x < 2400; x++, i += 4) {
          const [u, v] = toSheet(x / 2400, y / 3200), sx = u * width, sy = (v + bend * Math.sin(Math.PI * u)) * height, at = ((sy | 0) * width + (sx | 0)) * 4, [fx, fy] = [sx % 1, sy % 1];
          const isPaper = sx >= 0 && sy >= 0 && sx < width - 1 && sy < height - 1, light = 1 - .28 * x / 2400 - .16 * y / 3200;
          const tone = isPaper ? 40 + .83 * ((data[at] * (1 - fx) + data[at + 4] * fx) * (1 - fy) + (data[at + width * 4] * (1 - fx) + data[at + width * 4 + 4] * fx) * fy) : 75;
          image.data.set([tone * light, tone * light, tone * light * .96, 255], i);
        }
        g.putImageData(image, 0, 0);
        return photo;
      };

      // What the engine gets to see.
      const given = window.given = [], load = lib.tesseract;
      lib.tesseract = async () => {
        const engine = await load();
        return { ...engine, async createWorker(...args) {
          const worker = await engine.createWorker(...args), { recognize } = worker;
          return Object.assign(worker, { recognize(canvas, ...rest) {
            const { width, height } = canvas;
            given.push({ canvas, width, height, pixels: canvas.getContext('2d').getImageData(0, 0, width, height).data });
            return recognize.call(worker, canvas, ...rest);
          } });
        } };
      };
      const fileOf = async canvas => new File([await new Promise(done => canvas.toBlob(done))], 'page.png', { type: 'image/png' });
      const pdfOf = async (...canvases) => {
        const pdf = await newPdf();
        for (const canvas of canvases) {
          const side = canvas.width > canvas.height ? [842, 842 * canvas.height / canvas.width] : [595, 595 * canvas.height / canvas.width];
          pdf.addPage(side).drawImage(await pdf.embedPng(canvas.toDataURL()), { width: side[0], height: side[1] });
        }
        return new File([await savePdf(pdf)], 'scan.pdf', { type: 'application/pdf' });
      };
      const run = async (name, file, opts) => [await (await import(`./js/tools/${name}.js`)).default.run({ files: [file].flat(), opts: { lang: 'eng', ...opts }, progress() {} })].flat();
      window.trial = { cells, columns, lines, draw, photoOf, seenAt, fileOf, pdfOf, run, rotateCanvas, openDoc };
    });

    // As a picture: drawn, as a photo from aside, lying on its side, and bare with faint lines. The cells of a row are parted by tabs.
    const texts = await p.evaluate(async () => {
      const { draw, photoOf, fileOf, run, rotateCanvas } = window.trial, pages = [draw(), photoOf(draw()), rotateCanvas(draw(), 90), draw({ isBare: true, line: '#c4c4c4' })];
      return Promise.all(pages.map(async page => (await run('image-ocr', await fileOf(page), { out: 'each' }))[0].text));
    });
    assert.deepEqual(texts.pop().split('\n'), [rows[0].replace('Item', ''), ...rows.slice(1)]);
    for (const [i, text] of texts.entries()) {
      assert.match(text, /^Yearly report\n+Please read the rules below before you start\.\n/, `picture ${i + 1}: ${text}`);
      assert.deepEqual(text.split('\n').slice(-rows.length), rows, `picture ${i + 1}`);
    }

    // As a PDF, whose invisible words lie below the printed ones, also if their lines lean.
    const scans = await p.evaluate(async () => {
      const { cells, draw, photoOf, seenAt, pdfOf, run, openDoc } = window.trial, photo = photoOf(draw()), file = await pdfOf(draw(), photo);
      const [pdf, { text }] = await run('ocr', file, { dpi: 200, out: 'both', skipText: true }), doc = await openDoc(new File([pdf.bytes], 'after.pdf')), off = [];
      for (const n of [1, 2]) {
        const page = await doc.getPage(n), { width, height } = page.getViewport({ scale: 1 }), { items } = await page.getTextContent();
        const placeOf = (x, y) => (n === 1 ? [x, y] : seenAt(x, y).map((share, i) => share * [width, height][i]));
        for (const { text, x, y } of cells.filter(({ text }) => !text.includes(' '))) {
          const item = items.find(({ str }) => str.trim() === text), [a, b] = [placeOf(x, y), placeOf(x + 30, y)], slope = Math.atan2(b[1] - a[1], b[0] - a[0]);
          off.push(item ? { text, n, far: Math.hypot(item.transform[4] - a[0], height - item.transform[5] - a[1]), turn: Math.abs(Math.atan2(-item.transform[1], item.transform[0]) - slope) } : { text, n });
        }
      }
      await doc.destroy();
      return { text, off };
    });
    assert.deepEqual(scans.text.split('\n').filter(line => line.includes('\t')), [...rows, ...rows]);
    for (const { text, n, far, turn } of scans.off) assert.ok(far < 4 && turn < .02, `“${text}” on page ${n}: ${far} pt, ${turn}`);

    // The conversions lay a photo flat, too, also if it lies on its side or is kept as a page of a few feet. Then it is like a scan.
    const files = await p.evaluate(async () => {
      const { draw, photoOf, seenAt, pdfOf, run, rotateCanvas } = window.trial, { lib } = await import('./js/core/libs.js'), XLSX = await lib.xlsx(), JSZip = await lib.jszip();
      const { newPdf, savePdf } = await import('./js/core/pdf.js'), photo = photoOf(draw()), opts = { recognize: 'eng', pages: '', rules: true };
      const photoPdf = async (k, typed = '') => {
        const pdf = await newPdf(), size = [photo.width * k, photo.height * k], page = pdf.addPage(size), [x, y] = seenAt(410, 395).map((share, i) => share * size[i]);
        page.drawImage(await pdf.embedPng(photo.toDataURL()), { width: size[0], height: size[1] });
        // Somebody typed a word into the empty cell.
        if (typed) page.drawText(typed, { x, y: size[1] - y, size: 12, font: await pdf.embedFont('Helvetica') });
        return new File([await savePdf(pdf)], 'photo.pdf', { type: 'application/pdf' });
      };
      const partsOf = (el, name) => [...el.getElementsByTagName(name)], textOf = cell => partsOf(cell, 'w:p').map(line => partsOf(line, 'w:t').map(part => part.textContent).join('')).join('\n');
      return Promise.all([await pdfOf(draw()), await photoPdf(595 / photo.width, 'checked'), await pdfOf(rotateCanvas(photo, 90)), await photoPdf(1)].map(async file => {
        const [{ text }] = await run('pdf-to-text', file, opts), [sheet] = await run('pdf-to-xlsx', file, { ...opts, format: 'xlsx', sheets: 'page' }), [word] = await run('pdf-to-docx', file, { ...opts, mode: 'rich' });
        const book = XLSX.read(await new Blob([sheet.blob ?? sheet.bytes]).arrayBuffer(), { type: 'array' }), zip = await JSZip.loadAsync(word.blob ?? word.bytes);
        const xml = new DOMParser().parseFromString(await zip.file('word/document.xml').async('string'), 'text/xml'), [size] = partsOf(xml, 'w:pgSz');
        return {
          text: text.split('\n').filter(line => line.includes('\t')),
          excel: XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1, raw: false, defval: '' }).slice(-5),
          word: partsOf(xml, 'w:tbl').map(table => partsOf(table, 'w:tr').map(row => partsOf(row, 'w:tc').map(textOf))),
          widths: partsOf(xml, 'w:gridCol').map(column => column.getAttribute('w:w') / 20), page: ['w:w', 'w:h'].map(side => size.getAttribute(side) / 20),
        };
      }));
    });
    for (const [i, { text, excel, word, widths, page }] of files.entries()) {
      const typed = i === 1 ? 'checked' : '', cells = [['Item', 'Count', 'Price', 'Note'], ['Pencil', '120', '3,500', 'for the\nfirst grade'], ['Paper', '345', '12,000', 'white'], ['Scissors', '67', '8,900', 'keep here'], ['Total', '532', '24,400', typed]];
      assert.deepEqual(text, [...rows.slice(0, -1), [rows.at(-1), typed].filter(Boolean).join('\t')], `text ${i + 1}`);
      assert.deepEqual(excel, cells, `sheet ${i + 1}`);
      assert.deepEqual(word, [cells], `Word file ${i + 1}`);
      const size = widths.reduce((sum, width) => sum + width, 0) / 455;
      assert.ok(widths.every((width, k) => Math.abs(width / size - [120, 100, 110, 125][k]) < 2), `columns ${i + 1}: ${widths}`);
      assert.ok(size > .8 && size < 1.1 && page[0] > 594 && page[0] < 640 && page[1] > 790 && page[1] < 845, `page ${i + 1}: ${page}, ${size}`);
    }

    // On a slide, the words stay where they stand in the photo. Those that the engine is not sure of stay in the picture.
    const slide = await p.evaluate(async () => {
      const { cells, draw, photoOf, seenAt, pdfOf, run } = window.trial, { lib } = await import('./js/core/libs.js');
      const [{ blob }] = await run('pdf-to-pptx', await pdfOf(photoOf(draw())), { mode: 'editable', recognize: 'eng', dpi: 144 }), zip = await (await lib.jszip()).loadAsync(blob);
      const [xml, deck] = await Promise.all(['slides/slide1', 'presentation'].map(async name => new DOMParser().parseFromString(await zip.file(`ppt/${name}.xml`).async('string'), 'text/xml')));
      const numberOf = (node, tag, name) => +node.getElementsByTagName(tag)[0].getAttribute(name), sides = ['cx', 'cy'].map(side => numberOf(deck, 'p:sldSz', side));
      // Shares of the slide, and the middle of a line.
      const words = [...xml.getElementsByTagName('p:sp')].map(node => ({ text: node.textContent.trim(), at: [numberOf(node, 'a:off', 'x') / sides[0], (numberOf(node, 'a:off', 'y') + numberOf(node, 'a:ext', 'cy') / 2) / sides[1]] }));
      // A box holds one word or all of the line.
      return cells.flatMap(({ text, x, y }) => {
        const place = seenAt(x, y - 5), found = words.filter(word => word.text && `${text} `.startsWith(`${word.text} `)).map(({ at }) => Math.hypot((at[0] - place[0]) * 595, (at[1] - place[1]) * 793));
        return found.length ? [{ text, far: Math.min(...found) }] : [];
      });
    });
    assert.ok(slide.length >= 17, `words on the slide: ${slide.map(({ text }) => text)}`);
    for (const { text, far } of slide) assert.ok(far < 5, `“${text}” on the slide: ${far} pt`);

    // To the engine, yellow and green are as dark as ink. It gets them white, in a table, also if white lines part its cells, and in a box without one. It reads white letters by itself.
    const filled = await p.evaluate(async () => {
      const { draw, fileOf, pdfOf, run, openDoc } = window.trial, { recognizePage } = await import('./js/tools/_ed-ocr.js');
      const yellow = '#ffe699', box = draw({ hasTable: false, row: yellow }), white = draw({ hasTable: false, row: '#6ec6cf', ink: 'white' }), doc = await openDoc(await pdfOf(box));
      const toText = async page => (await run('pdf-to-text', await pdfOf(page), { recognize: 'eng', pages: '' }))[0].text, read = async page => (await run('image-ocr', await fileOf(page), { out: 'each' }))[0].text;
      const [[parted, ...tables], boxes, edited] = await Promise.all([Promise.all([draw({ every: yellow, line: 'white' }), draw({ row: yellow, column: yellow }), draw({ row: '#00b050' })].map(toText)), Promise.all([box, white].map(read)), recognizePage(doc, 1, { lang: 'eng' })]);
      await doc.destroy();
      return { parted, tables, boxes: [...boxes, edited.map(({ text }) => text).join('\n')] };
    });
    for (const text of filled.tables) assert.deepEqual(text.split('\n').filter(line => line.includes('\t')), rows);
    for (const text of filled.boxes) assert.match(text, /This page has a frame and no table\./);
    for (const word of rows.join(' ').split(/\s+/)) assert.ok(filled.parted.includes(word), `“${word}” in ${filled.parted}`);
    // The gray of a table head goes, too. On the paper of an old scan, which is gray itself and has a grain, nothing gets lighter than the paper. A very light fill can stay.
    const grainy = await p.evaluate(async () => {
      const { areasOf, clearFills } = await import('./js/tools/_scan-fills.js'), scale = 200 / 72;
      return ['#d9d9d9', '#ffe699', '#f2f2f2'].map(row => {
        const page = window.trial.draw({ row }), g = page.getContext('2d'), image = g.getImageData(0, 0, page.width, page.height);
        for (let i = 0, grain = 1; i < image.data.length; i += 4) {
          grain = grain * 16807 % 2147483647;
          for (let k = i; k < i + 3; k++) image.data[k] = image.data[k] * .92 + grain / 2147483647 * 24 - 12;
        }
        g.putImageData(image, 0, 0);
        const areas = areasOf(page, scale);
        return { isCleared: clearFills(areas, page.width, page.height, scale), lightest: areas.image.data.reduce((most, level, i) => (i % 4 < 3 && level > most ? level : most), 0) };
      });
    });
    assert.deepEqual(grainy.map(({ isCleared }) => isCleared), [true, true, false]);
    for (const { lightest } of grainy) assert.ok(lightest < 250, `white on gray paper: ${lightest}`);

    // In a heading of heavy type, strokes of letters side by side look like one line. They stay on the page, and the lines of the table go.
    const heading = await p.evaluate(async () => {
      const { takeRules } = await import('./js/tools/_scan-table.js'), { draw, lines } = window.trial, scale = 200 / 72, drawn = draw(), strokes = [300, 326, 352];
      for (const x of strokes) drawn.getContext('2d').fillRect(x, 60, 24.5, 3.4);
      const g = takeRules(drawn, scale).page.getContext('2d'), isDark = (...place) => g.getImageData(...place.map(at => Math.round(at * scale)), 1, 1).data[0] < 128;
      return { strokes: strokes.map(x => isDark(x + 12, 61.7)), lines: lines.map(y => isDark(130, y + .4)) };
    });
    assert.ok(heading.strokes.every(Boolean), 'The strokes of a heading were taken off.');
    assert.ok(!heading.lines.some(Boolean), 'A line of the table was left.');

    // The editor outlines every line of a cell, and none reaches over a line of the table.
    const edited = await p.evaluate(async () => {
      const { cells, columns, lines, draw, pdfOf, openDoc } = window.trial, { recognizePage } = await import('./js/tools/_ed-ocr.js'), doc = await openDoc(await pdfOf(draw()));
      const found = (await recognizePage(doc, 1, { lang: 'eng' })).filter(({ y }) => y > lines[0]), isIn = (at, end, edges) => edges.some((edge, i) => at > edge && end < edges[i + 1]);
      await doc.destroy();
      return { cells: cells.map(({ text }) => text), texts: found.map(({ text }) => text), isIn: found.map(({ x, y, w, h }) => isIn(x, x + w, columns) && isIn(y, y + h, lines)) };
    });
    assert.deepEqual(edited.texts.toSorted(), edited.cells.toSorted());
    assert.ok(edited.isIn.every(Boolean), edited.texts.filter((_, i) => !edited.isIn[i]).join());

    // Without a table, the page is read once and just as it is. An underline or a frame is none.
    const plain = await p.evaluate(async () => {
      const { draw, fileOf, run } = window.trial, page = draw({ hasTable: false }), { data } = page.getContext('2d').getImageData(0, 0, page.width, page.height), before = window.given.length;
      const [{ text }] = await run('image-ocr', await fileOf(page), { out: 'each' }), looks = window.given.slice(before);
      return { text, looks: looks.length, isSame: looks[0].pixels.length === data.length && looks[0].pixels.every((value, i) => value === data[i]), isFreed: window.given.every(({ canvas }) => !canvas.width) };
    });
    assert.deepEqual([plain.looks, plain.isSame, plain.isFreed], [1, true, true]);
    assert.match(plain.text, /rules below before you start/);
    assert.deepEqual(errors, []);
    console.log('Recognizing tables: pictures, photos from aside, faint lines, filled cells, headings, searchable PDF, text, Excel, Word, slides and the editor passed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
