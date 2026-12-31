// Tables of scanned pages: lines are found on a tilted page and taken out before the text is read.
// Dark headings and photos are no lines.
// node tests/scan-tables.cjs http://localhost:4173/
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage();
    await p.goto(base + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    const results = await p.evaluate(async () => {
      const { lib } = await import('./js/core/libs.js');
      const { newPdf, savePdf, openDoc } = await import('./js/core/pdf.js');
      const { readPdf, plainBlocks } = await import('./js/tools/_pdf-text.js');
      // Points from the top left of an A4 page. The heading is large enough for strokes as long as a short line.
      const cells = [['Item', 90, 225], ['Count', 240, 225], ['Pencil', 90, 265], ['12', 240, 265], ['Paper', 90, 305], ['3', 240, 305]];
      const lines = [...[200, 240, 280, 320].map(y => [80, y, 380, y]), ...[80, 230, 380].map(x => [x, 200, x, 320])];
      const seen = [], random = (seed => () => (seed = seed * 16807 % 2147483647) / 2147483647)(7);
      lib.tesseract = async () => ({ createWorker: async () => ({
        async recognize(canvas) {
          // The page comes at 200 DPI. Look for what the engine would see of the lines and of the heading.
          const scale = canvas.width / 595, { data, width } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
          const dark = (x, y) => data[(Math.round(y * scale) * width + Math.round(x * scale)) * 4] < 160;
          const along = ([x0, y0, x1, y1]) => {
            let count = 0;
            for (let i = 0; i <= 200; i++) {
              const x = x0 + (x1 - x0) * i / 200, y = y0 + (y1 - y0) * i / 200;
              if ([-1, -.5, 0, .5, 1].some(d => dark(x + (x0 === x1 ? d : 0), y + (x0 === x1 ? 0 : d)))) count++;
            }
            return count / 201;
          };
          // How much of the heading row is dark: only its letters.
          let heading = 0;
          for (let y = 206; y < 235; y++) for (let x = 85; x < 375; x++) if (dark(x, y)) heading++;
          seen.push({ lines: Math.max(...lines.map(along)), stem: along([90, 105, 90, 145]), heading: heading / 29 / 290 });
          const word = (str, x, y, size, height = size * .75) => {
            const box = { x0: x * scale, x1: (x + str.length * size * .55) * scale, y0: (y - height) * scale, y1: y * scale };
            return { text: str + '\n', bbox: box, baseline: { y0: box.y1, y1: box.y1 }, words: [{ text: str, bbox: box, confidence: 95 }] };
          };
          // The engine can read the top of large letters once more, and give a word the height of two lines.
          return { data: { lines: [word('Hnll', 85, 120, 45, 15), word('Hall', 85, 150, 60), ...cells.map(([str, x, y], i) => word(str, x, y, 14, i === 2 ? 28 : undefined))] } };
        },
        async terminate() {},
      }) });
      const out = [];
      for (const [degrees, extra] of [[0], [.4], [-1], [0, 'dark'], [.7, 'dark'], [0, 'photo'], [-.6, 'photo']]) {
        const c = document.createElement('canvas'), k = 200 / 72;
        c.width = Math.round(595 * k);
        c.height = Math.round(842 * k);
        const g = c.getContext('2d');
        g.fillStyle = 'white';
        g.fillRect(0, 0, c.width, c.height);
        g.rotate(degrees * Math.PI / 180);
        g.scale(k, k);
        g.fillStyle = 'black';
        // The upright stroke of a letter, and a frame of thin lines.
        g.fillRect(88, 100, 4, 50);
        g.fillRect(88, 123, 30, 4);
        g.fillRect(114, 100, 4, 50);
        for (const [x0, y0, x1, y1] of lines) g.fillRect(x0 - .4, y0 - .4, x1 - x0 + .8, y1 - y0 + .8);
        if (extra === 'dark') {
          g.fillStyle = '#1f3864';
          g.fillRect(80, 200, 300, 40);
        }
        g.font = '14px Arial';
        for (const [str, x, y] of cells) {
          g.fillStyle = extra === 'dark' && y < 240 ? 'white' : 'black';
          g.fillText(str, x, y);
        }
        if (extra === 'photo') {
          // One below the table, and one that nearly touches it.
          g.beginPath();
          g.rect(100, 340, 390, 260);
          g.rect(381.5, 190, 150, 135);
          g.clip();
          for (let i = 0; i < 260; i++) {
            g.fillStyle = `hsl(0 0% ${10 + random() * 75}%)`;
            g.beginPath();
            g.ellipse(100 + random() * 430, 190 + random() * 410, 15 + random() * 60, 15 + random() * 45, 0, 0, 7);
            g.fill();
          }
        }
        const pdf = await newPdf(), png = await pdf.embedPng(c.toDataURL());
        pdf.addPage([595, 842]).drawImage(png, { width: 595, height: 842 });
        const doc = await openDoc(new File([await savePdf(pdf)], 'scan.pdf'));
        const { pages } = await readPdf(doc, [0], { recognize: 'eng' });
        const [title, table] = pages[0].blocks;
        out.push({ name: `${degrees}° ${extra ?? ''}`, ...seen.pop(), sizes: [title, table?.rows?.[1][0].blocks[0]].map(p => p?.lines?.[0].size),
          blocks: plainBlocks(pages[0].blocks).map(block => typeof block === 'string' ? block : block.rows.map(row => row.map(cell => cell.blocks.join(' ')))) });
        await doc.destroy();
      }
      return out;
    });
    for (const { name, lines, stem, heading, sizes, blocks } of results) {
      console.log(name, { lines: +lines.toFixed(2), stem: +stem.toFixed(2), heading: +heading.toFixed(3), sizes });
      assert.deepEqual(blocks, ['Hall', [['Item', 'Count'], ['Pencil', '12'], ['Paper', '3']]], name);
      assert.ok(lines < .3, 'the engine sees no table lines');
      assert.ok(stem > .9, 'strokes of large letters stay');
      assert.ok(heading > .01 && heading < .15, 'the engine sees the heading as dark letters on white');
      assert.ok(sizes[0] > 40 && sizes[1] < 20, 'a word two lines high does not make its letters larger');
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
