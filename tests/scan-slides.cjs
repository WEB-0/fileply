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
    // In “6월 모의평가” only the “6” is a picture. The engine reads “69” there. The page tells that a “월” stands in it, so
    // what was read is the “6”, and both go to the slide, as large as the text is. And what is on a photo stays there.
    const filled = await p.evaluate(async () => {
      const { scannedLayer } = await import('./js/tools/_ppt-edit.js');
      const { fillIn } = await import('./js/tools/_pdf-pictures.js');
      const c = document.createElement('canvas');
      Object.assign(c, { width: 600, height: 200, _pt: { scale: 1 } });
      const g = c.getContext('2d');
      g.fillStyle = 'white';
      g.fillRect(0, 0, 600, 200);
      g.lineWidth = 3;
      for (const [x0, x1, top] of [[62, 80, 71], [84, 120, 67], [142, 178, 67], [182, 218, 67], [222, 258, 67], [262, 298, 67], [400, 420, 71]]) g.strokeRect(x0 + 1.5, top + 1.5, x1 - x0 - 3, 30);
      const text = (str, x, x1) => ({ str, x, x1, y: 100, size: 40 }), read = (str, x, x1) => ({ str, x, x1, y: 104, size: 38, top: 60, bottom: 110, confidence: 80 });
      const items = [read('69', 62, 120), read('모의평가', 142, 298), read('B', 400, 420)];
      const words = fillIn([text('월', 82, 122), text('모의평가', 140, 300)], items, [{ x0: 60, x1: 300, y: 62, bottom: 110, ink: [{ x0: 62, x1: 80 }] }]);
      const layer = scannedLayer(c, { x: 0, y: 0, w: 600 / 72 }, { items, tilt: 0 }, words);
      const { data } = g.getImageData(0, 0, 600, 200), dark = (x0, x1) => data.some((value, i) => !(i % 4) && value < 128 && (i / 4) % 600 >= x0 && (i / 4) % 600 < x1);
      return { words: layer.text.map(([str, { fontSize, y, h }]) => [str, Math.round(fontSize), Math.round((y + h / 2) * 72 + 0.43 * fontSize)]), kept: dark(0, 390), photo: dark(390, 600) };
    });
    assert.deepEqual(filled, { words: [['6월', 40, 100], ['모의평가', 40, 100]], kept: false, photo: true });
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
    // Beside a cell with two lines, the engine takes the lower one for a part of the row, and shares out the parts of the
    // same letters among two lines. So it gets such places once more, each alone on a sheet, and all that it is not sure of
    // or that it did not see. It counts where it is surer now, but not if a sign or a space is missing, and not for the
    // words beside such a place. Dashes do not tell where a line is, but the places of drawn letters do.
    const rows = await p.evaluate(async () => {
      const { lib } = await import('./js/core/libs.js');
      const { scanReader } = await import('./js/tools/_scan-reader.js');
      const c = document.createElement('canvas');
      Object.assign(c, { width: 400, height: 460 });
      const g = c.getContext('2d');
      g.fillStyle = 'white';
      g.fillRect(0, 0, 400, 460);
      g.lineWidth = 3;
      const line = (base, words) => {
        const all = words.map(([text, x0, x1, confidence = 95, y0 = base - 20, y1 = base]) => ({ text, confidence, bbox: { x0, x1, y0, y1 } })), of = (side, pick) => pick(...all.map(({ bbox }) => bbox[side]));
        return { text: words.map(([text]) => text).join(' ') + '\n', words: all, baseline: { x0: 0, x1: 400, y0: base, y1: base }, bbox: { x0: of('x0', Math.min), x1: of('x1', Math.max), y0: of('y0', Math.min), y1: of('y1', Math.max) } };
      };
      const lines = [line(60, [['34', 20, 44], ['정답', 60, 100, 95, 40, 62], ['이상', 200, 240, 95, 55, 77], ['없음', 250, 290, 95, 55, 77], [',', 300, 304, 95, 56, 64]]),
        line(142, [['-', 180, 188, 95, 139, 142], ['6', 196, 208, 95, 134, 154], ['-', 216, 224, 95, 139, 142]]),
        line(220, [['영어', 20, 60], ['바탁으', 200, 262]]), line(223, [['지문', 100, 140], ['lees', 206, 254], ['=', 30, 50]]),
        line(300, [['4&7', 20, 53, 40], ['1,204', 100, 150], ['3,', 200, 222, 60], ['17:00', 300, 356, 75]]),
        line(350, [['교시', 20, 60], ['1234|', 100, 170, 90, 321, 341], ['시작', 200, 240], ['5678', 260, 320, 90, 321, 341]]),
        line(400, [['절차를', 10, 82, 94, 378, 440]]), line(440, [['2026년', 4, 60], ['3월부터', 70, 140]])];
      g.fillStyle = 'black';
      for (const { words } of lines) for (const { text, bbox: { x0, y0, x1, y1 } } of words) {
        // These two are not on the page.
        if (text === 'lees' || text === '=') continue;
        // And the box of this one is too high.
        if (text === '절차를') g.strokeRect(x0 + 1.5, 381.5, x1 - x0 - 3, 17);
        else if (y1 - y0 < 8) g.fillRect(x0, y0, x1 - x0, y1 - y0);
        else g.strokeRect(x0 + 1.5, y0 + 1.5, x1 - x0 - 3, y1 - y0 - 3);
      }
      g.strokeRect(121.5, 381.5, 67, 17);
      const answers = { 90: [['이상', 97], ['없음', 97]], 62: [['바탕으로', 93]], 33: [['소계', 97]], 22: [['A', 30]], 56: [['1700', 93]], 70: [['15:20', 96]], 63: [['12:34', 97]], 72: [['절차를', 97]], 85: [['2026년', 95], ['3', 80]] }, asked = [];
      const look = (sheet) => {
        const { width, height } = sheet, { data } = sheet.getContext('2d').getImageData(0, 0, width, height), bands = [];
        for (let y = 0; y < height; y++) {
          const dark = Array.from({ length: width }, (_, x) => x).filter((x) => data[(y * width + x) * 4] < 128);
          if (!dark.length) continue;
          if (bands.at(-1)?.y1 === y) Object.assign(bands.at(-1), { y1: y + 1, x0: Math.min(bands.at(-1).x0, dark[0]), x1: Math.max(bands.at(-1).x1, dark.at(-1) + 1) });
          else bands.push({ y0: y, y1: y + 1, x0: dark[0], x1: dark.at(-1) + 1 });
        }
        return bands.map(({ x0, x1, y1 }) => {
          asked.push(x1 - x0);
          const words = answers[x1 - x0] ?? [['?', 0]], step = (x1 - x0 + 10) / words.length;
          return line(y1, words.map(([text, confidence], i) => [text, x0 + i * step, x0 + (i + 1) * step - 10, confidence]));
        });
      };
      let first = lines;
      lib.tesseract = async () => ({ createWorker: async () => ({ recognize: async (canvas) => ({ data: { lines: canvas === c ? first : look(canvas) } }), terminate() {} }) });
      const drawn = [[376, 404, [120, 150], [155, 190]], [280, 302, [100, 150]], [319, 343, [100, 130], [135, 160]], [319, 343, [260, 285], [290, 318]], [58, 63, [20, 44]]].map(([y, bottom, ...ink]) => ({ y, bottom, ink: ink.map(([x0, x1]) => ({ x0, x1 })) }));
      const textOf = (read) => read.map((pieces) => [Math.round(pieces[0].base), ...pieces.map(({ str, x0, x1, twice }) => `${str}${twice ? '?' : ''}:${Math.round(x0)}-${Math.round(x1)}`)].join(' '));
      const read = textOf(await scanReader('eng', () => {}, null).read(c, drawn)), sizes = asked.splice(0).sort((a, b) => a - b);
      // The letters of a scan are smaller, so they come larger there.
      first = [line(300, [['4&7', 20, 53, 40], ['1,204', 100, 150]])];
      answers[50] = [['소계', 97]];
      return { sizes, read, scan: textOf(await scanReader('eng', () => {}, null).read(c)), asked };
    });
    assert.deepEqual(rows.sizes, [22, 33, 56, 60, 62, 63, 70, 72, 85, 90]);
    assert.deepEqual(rows.read, ['60 34:20-44 정답:60-100 ,:300-304', '142 -:180-188 6:196-208 -:216-224', '220 영어:20-60 바탕으로:200-262', '223 지문:100-140', '300 소계:20-53 1,204:100-150 3,:200-222 17:00:300-356', '350 교시:20-60 시작:200-240', '440 2026년:4-60 3월부터:70-140',
      '398 절차를:10-82 15:20:120-190', '338 12:34:100-170 5678:260-320', '77 이상:200-240 없음:250-290']);
    assert.deepEqual(rows.asked, [50]);
    assert.deepEqual(rows.scan, ['300 소계:20-53 1,204:100-150']);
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
