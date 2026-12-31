const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage();
    await p.goto(base + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    const out = await p.evaluate(async () => {
      const { lib } = await import('./js/core/libs.js');
      const { PDFDocument } = await lib.pdflib();
      const pdf = await PDFDocument.create();
      const c = document.createElement('canvas');
      c.width = 1200;
      c.height = 650;
      const g = c.getContext('2d');
      g.fillStyle = 'white';
      g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = 'black';
      g.font = 'bold 76px Arial';
      g.fillText('SUMMER REPORT', 80, 170);
      g.fillText('TOTAL SALES', 80, 320);
      g.fillStyle = 'navy';
      g.fillRect(90, 440, 650, 70);
      const png = await pdf.embedPng(c.toDataURL());
      pdf.addPage([600, 325]).drawImage(png, { width: 600, height: 325 });
      const files = [new File([await pdf.save()], 'scan.pdf')];
      const tool = (await import('./js/tools/pdf-to-pptx.js')).default;
      const notes = [];
      for (const recognize of ['off', 'eng']) {
        const r = await tool.run({ files, opts: { mode: 'editable', recognize, dpi: 144 }, progress() {} });
        const z = await (await lib.jszip()).loadAsync(r.blob);
        const xml = await z.file('ppt/slides/slide1.xml').async('string');
        const img = await createImageBitmap(
          await z
            .file(Object.keys(z.files).find((x) => x.startsWith('ppt/media/') && !z.files[x].dir))
            .async('blob'),
        );
        g.drawImage(img, 0, 0);
        const bg = g.getImageData(75, 90, 375, 100).data;
        notes.push([
          r.note,
          xml.includes('<a:t>SUMMER'),
          bg.every((n) => n > 225),
          g.getImageData(100, 460, 1, 1).data[2] > 100,
        ]);
      }
      return notes;
    });
    // A tilted page with a dark heading and a table. The words become text where they stand, and nothing of them stays.
    const tilted = await p.evaluate(async () => {
      const { lib } = await import('./js/core/libs.js');
      const { PDFDocument } = await lib.pdflib();
      const pdf = await PDFDocument.create();
      const c = document.createElement('canvas');
      c.width = 1654;
      c.height = 1200;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.fillStyle = 'white';
      g.fillRect(0, 0, c.width, c.height);
      g.rotate(0.014);
      g.fillStyle = 'navy';
      g.fillRect(150, 120, 1300, 110);
      g.font = 'bold 48px Arial';
      g.fillStyle = 'white';
      g.fillText('Annual report', 500, 192);
      g.fillStyle = 'black';
      g.font = '30px Arial';
      const rows = [['Region', 'Orders', 'Total'], ['North', '1204', '2522'], ['South', '1318', '1743']], places = [];
      rows.forEach((row, r) => row.forEach((text, k) => {
        g.strokeRect(150 + k * 433, 400 + r * 70, 433, 70);
        g.fillText(text, 180 + k * 433, 446 + r * 70);
        places.push([180 + k * 433, 446 + r * 70, g.measureText(text).width]);
      }));
      g.resetTransform();
      const png = await pdf.embedPng(c.toDataURL());
      pdf.addPage([595, 432]).drawImage(png, { width: 595, height: 432 });
      const tool = (await import('./js/tools/pdf-to-pptx.js')).default;
      const r = await tool.run({ files: [new File([await pdf.save()], 'tilted.pdf')], opts: { mode: 'editable', recognize: 'eng', dpi: 144 }, progress() {} });
      const z = await (await lib.jszip()).loadAsync(r.blob);
      const xml = new DOMParser().parseFromString(await z.file('ppt/slides/slide1.xml').async('string'), 'application/xml');
      const slide = await z.file('ppt/presentation.xml').async('string');
      const [, cx] = slide.match(/<p:sldSz cx="(\d+)"/);
      const px = (node, tag, name) => (+node.getElementsByTagName(tag)[0].getAttribute(name) / cx) * c.width;
      const words = [...xml.getElementsByTagName('p:sp')].map((node) => {
        const size = px(node, 'a:rPr', 'sz') * 127;
        return {
          text: node.textContent.trim(),
          size,
          x: px(node, 'a:off', 'x') + px(node, 'a:ext', 'cx') / 2,
          y: px(node, 'a:off', 'y') + px(node, 'a:ext', 'cy') / 2 + size * 0.39,
          color: node.getElementsByTagName('a:srgbClr')[0].getAttribute('val'),
        };
      });
      const img = await createImageBitmap(await z.file(Object.keys(z.files).find((x) => x.startsWith('ppt/media/') && !z.files[x].dir)).async('blob'));
      g.drawImage(img, 0, 0, c.width, c.height);
      // How many dark points are left where the words of the table stood.
      const left = places.map(([x, y, w]) => {
        let dark = 0;
        for (let dx = 0; dx < w; dx++)
          for (let dy = -22; dy < 0; dy++) {
            const [px, py] = [x + dx - 0.014 * (y + dy), y + dy + 0.014 * (x + dx)].map(Math.round);
            if (g.getImageData(px, py, 1, 1).data[0] < 128) dark++;
          }
        return dark;
      });
      const at = places.map(([x, y, w]) => ({ x: x + w / 2 - 0.014 * y, y: y + 0.014 * (x + w / 2) }));
      return { words, left, at, bar: [...g.getImageData(700, 170, 1, 1).data] };
    });
    assert.deepEqual(tilted.words.map(({ text }) => text), ['Annual', 'report', 'Region', 'Orders', 'Total', 'North', '1204', '2522', 'South', '1318', '1743']);
    for (const [i, { text, x, y, size }] of tilted.words.slice(2).entries()) {
      assert.ok(Math.abs(x - tilted.at[i].x) < 3 && Math.abs(y - tilted.at[i].y) < 3, `${text} stands in its place`);
      assert.ok(size > 26 && size < 38, `${text} is as large as it was`);
    }
    assert.deepEqual(tilted.left, Array(9).fill(0), 'and its letters are gone from the picture');
    assert.match(tilted.words[0].color, /^F[\dA-F]F[\dA-F]F[\dA-F]$/i, 'white letters stay white');
    assert.ok(tilted.bar[2] > 100 && tilted.bar[0] < 40, 'on their dark heading');
    // Digits beside Hangul, 40 pixels large on the baseline 100. The engine sees that of Hangul lower than it is.
    const line = await p.evaluate(async () => {
      const { scannedLayer } = await import('./js/tools/_ppt-edit.js');
      const c = document.createElement('canvas');
      Object.assign(c, { width: 600, height: 200, _pt: { scale: 1 } });
      const g = c.getContext('2d');
      g.fillStyle = 'white';
      g.fillRect(0, 0, 600, 200);
      g.lineWidth = 3;
      const draw = (str, x, step, w, top, bottom) => {
        [...str].forEach((_, i) => g.strokeRect(x + i * step + 1.5, top + 1.5, w - 3, bottom - top - 3));
        return { str, x, x1: x + (str.length - 1) * step + w, y: 104, size: 38, top, bottom, confidence: 95 };
      };
      const items = [draw('2027', 62, 22, 18, 71, 100), draw('학년도', 160, 40, 36, 67, 104)];
      return scannedLayer(c, { x: 0, y: 0, w: 600 / 72 }, { items, tilt: 0 }).text.map(([str, o]) => ({ ...o, str }));
    });
    assert.deepEqual(line.map(({ str, fontFace }) => [str, fontFace]), [['2027', 'Malgun Gothic'], ['학년도', 'Malgun Gothic']]);
    for (const [i, { fontSize, y, h, x, charSpacing }] of line.entries()) {
      assert.ok(Math.abs(fontSize - 40) < 1 && Math.abs((y + h / 2) * 72 + 0.43 * fontSize - 100) < 1, 'both stand on one line');
      const [first, step, width] = [[71, 22, 0.556], [178, 40, 0.92]][i];
      for (const k of [0, 2]) assert.ok(Math.abs(x * 72 + k * (width * fontSize + charSpacing) + (width * fontSize) / 2 - first - k * step) < 2, 'each letter in its place');
    }
    // The engine gives the “4” of “14” to the word after it. The words take their own ink back, but not that of a bullet or
    // a letter that nobody read. In a dark cell the letters are bright. Words that touch are parted where the engine did
    // it, and what has no ink stays where it is.
    const { places, height } = await p.evaluate(async () => {
      const { lib } = await import('./js/core/libs.js');
      const { scanReader } = await import('./js/tools/_scan-reader.js');
      const c = document.createElement('canvas');
      Object.assign(c, { width: 760, height: 100 });
      const g = c.getContext('2d');
      g.fillStyle = 'white';
      g.fillRect(0, 0, 760, 100);
      g.fillStyle = '#1f3864';
      g.fillRect(300, 20, 200, 70);
      g.lineWidth = 3;
      const draw = (color, letters) => {
        g.strokeStyle = color;
        for (const [x0, x1] of letters) g.strokeRect(x0 + 1.5, 41.5, x1 - x0 - 3, 25);
      };
      draw('black', [[30, 42], [60, 84], [88, 112], [140, 146], [154, 169], [178, 198], [203, 207], [560, 577], [574, 592], [589, 607], [604, 622], [646, 670], [674, 698]]);
      draw('white', [[330, 354], [358, 382]]);
      const words = Object.entries({ 점검: [60, 112], 14: [140, 160], '일,': [153, 207], _: [225, 235], 금액: [328, 380], 12: [560, 590], 34: [592, 622], 자: [674, 698] });
      words.sort(([, a], [, b]) => a[0] - b[0]);
      // The boxes of the engine have room for the brackets of a line, too.
      const at = ([x0, x1]) => ({ x0, x1, y0: 34, y1: 74 });
      const line = { text: words.map(([text]) => text).join(' ') + '\n', bbox: at([60, 698]), baseline: { y0: 69, y1: 69 }, words: words.map(([text, x]) => ({ text, bbox: at(x), confidence: 95 })) };
      lib.tesseract = async () => ({ createWorker: async () => ({ recognize: async () => ({ data: { lines: [line] } }), terminate() {} }) });
      const [pieces] = await scanReader('eng', () => {}, null).read(c);
      return { places: pieces.map(({ str, x0, x1, spaced }) => [str + (spaced ? ' ' : ''), x0, x1]), height: pieces[0].height };
    });
    // Between a number and its unit there is some room, too. Only a wider one is a space.
    assert.deepEqual(places, [['점검 ', 60, 112], ['14', 140, 169], ['일, ', 178, 207], ['_ ', 225, 235], ['금액 ', 330, 382], ['12 ', 560, 591], ['34 ', 591, 622], ['자', 674, 698]]);
    assert.equal(Math.round(height), 29, 'a line is as large as its letters, which are 28 high');
    console.log(out);
    assert.deepEqual(
      out.map((r) => r.slice(1)),
      [
        [false, false, true],
        [true, true, true],
      ],
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
