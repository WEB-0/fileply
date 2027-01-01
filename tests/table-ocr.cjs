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
      // A page can hold nothing but the table, whose first cell is empty.
      const draw = ({ hasTable = true, isBare = false, line = 'black' } = {}) => {
        const k = 200 / 72, canvas = document.createElement('canvas'), g = canvas.getContext('2d');
        [canvas.width, canvas.height] = size.map(side => Math.round(side * k));
        g.fillStyle = 'white';
        g.fillRect(0, 0, canvas.width, canvas.height);
        g.scale(k, k);
        g.fillStyle = 'black';
        g.font = 'bold 24px Arial';
        if (!isBare) g.fillText('Yearly report', 70, 100);
        g.font = '14px Arial';
        if (!isBare) g.fillText('Please read the rules below before you start.', 70, 150);
        if (!isBare) g.fillRect(150, 153, 120, .8);
        if (hasTable) for (const { text, x, y } of cells.slice(isBare ? 1 : 0)) g.fillText(text, x, y);
        else {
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
    console.log('Recognizing tables: pictures, photos from aside, faint lines, searchable PDF and the editor passed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
