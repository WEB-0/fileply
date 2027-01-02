// What was covered on one page is covered on the others too, however a scanner took them in. All names here are made up.
// node tests/redact-repeat.cjs http://localhost:4173/
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage({ viewport: { width: 1300, height: 1250 } }), errors = [];
    p.setDefaultTimeout(20000);
    p.on('pageerror', error => errors.push(error.message));
    await p.goto(base + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    await p.evaluate(() => {
      const K = 2, NAMES = 'Amber Field,Basil Stone,Clover Hill,Dale Rivers,Elm Woods,Fern Banks,Grant Meadows,Hazel Brook,Iris Glenn,Jasper Lake,Kit Marsh,Linden Parks,Misty Vale,Nash Fields,Olive Groves,Penny Lane,Quill Waters,Rowan Cliffs,Sandy Shores,Tulip Gardens,Umber Plains,Violet Skye,Willow Bends,Yarrow Heath'.split(',');
      const WORDS = 'works well with friends and asks many questions in class reads a lot and writes down what was new likes sports and music keeps at a task until it is done speaks clearly in front of others'.split(' ');
      const words = (count, from) => Array.from({ length: count }, (_, i) => WORDS[(from + i * 5) % WORDS.length]).join(' ');

      // A sheet of paper, with the place of everything that was written on it: names, and what has to stay.
      function paper(w, h, draw) {
        const canvas = document.createElement('canvas'), g = canvas.getContext('2d'), marks = [];
        canvas.width = w * K;
        canvas.height = h * K;
        g.scale(K, K);
        g.fillStyle = 'white';
        g.fillRect(0, 0, w, h);
        g.fillStyle = '#111';
        draw({
          line: (x, y, x1, y1) => g.fillRect(x - .4, y - .4, x1 - x + .8, y1 - y + .8),
          write(str, x, y, { size = 10, isName = false, center = false } = {}) {
            g.font = `${size}px Arial, sans-serif`;
            const width = g.measureText(str).width, left = center ? x - width / 2 : x;
            g.fillText(str, left, y);
            marks.push({ str, isName, box: [left, y - size * .72, left + width, y] });
          },
        });
        return { canvas, marks, w, h };
      }
      // A list over several pages. Every row is as high as what is in it.
      const list = (page, from, count) => paper(842, 595, ({ line, write }) => {
        const X = [52, 100, 214, 262, 790], center = { center: true }, top = page === 1 ? 140 : 72;
        let y = top;
        if (page === 1) { write('School record of the year', 421, 80, { size: 18, center: true }); write('Class 9', 54, 130); }
        line(X[0], y, X[4], y);
        ['No.', 'Name', 'Year', 'What the teacher says'].forEach((str, i) => write(str, (X[i] + X[i + 1]) / 2, y + 14, center));
        line(X[0], y += 21, X[4], y);
        for (let i = from; i < from + count; i++) {
          const lines = 2 + i * 3 % 4, high = lines * 13 + 8, middle = y + high / 2 + 4;
          write(String(i), 76, middle, center);
          write(NAMES[i - 1], 157, middle, { center: true, isName: true });
          write('3', 238, middle, center);
          for (let k = 0; k < lines; k++) write(words(17, i * 7 + k * 3), 266, y + 13 + k * 13);
          line(X[0], y += high, X[4], y);
        }
        for (const x of X) line(x, top, x, y);
        write(`${page} / 4`, 421, 565, center);
        write('Blue Sky School', 700, 565);
      });
      // A table for each one, with the name above it. The rest of one goes on at the top of the next page, and the next name stands below it.
      const marks = (page, rest, rows) => paper(595, 842, ({ line, write }) => {
        const X = [60, 150, 470, 535], center = { center: true };
        let y = 60;
        const table = (count, from, top = y) => {
          line(X[0], y, X[3], y);
          ['Subject', 'What was done', 'Mark'].forEach((str, i) => write(str, (X[i] + X[i + 1]) / 2, y + 16, center));
          line(X[0], y += 24, X[3], y);
          for (let i = from; i < from + count; i++) {
            write(['Reading', 'Numbers', 'Nature', 'Music', 'Sports'][i % 5], 105, y + 22, center);
            write(words(8, page * 5 + i * 7), 158, y + 22);
            write(String(60 + (page * 7 + i * 11) % 40), 502, y + 22, center);
            line(X[0], y += 36, X[3], y);
          }
          for (const x of X) line(x, top, x, y);
          y += 40;
        };
        if (page === 1) { write('Marks of the class', 297, y, { size: 18, center: true }); y += 40; }
        if (rest) table(rest, 5 - rest);
        rows.forEach((count, i) => { write('Name', 64, y); write(NAMES[page * 5 + i], 104, y, { isName: true }); y += 10; table(count, 0); });
      });
      // Another table: the questions on the back of a form
      const back = () => paper(842, 595, ({ line, write }) => {
        write('Habits', 421, 70, { size: 18, center: true });
        for (let i = 0; i <= 10; i++) line(90, 100 + i * 40, 752, 100 + i * 40);
        for (const x of [90, 480, 616, 752]) line(x, 100, x, 500);
        for (let i = 0; i < 10; i++) { write(words(8, i * 4), 98, 124 + i * 40); write(i % 3 ? 'Yes' : 'No', i % 3 ? 548 : 684, 124 + i * 40, { center: true }); }
      });
      // What a scanner makes of it: turned clockwise, askew, to one side, a little larger, and gray
      function scan({ canvas, marks, w, h }, { turn = 0, lean = 0, shift = [0, 0], size = 1 } = {}) {
        const [W, H] = turn % 180 ? [h, w] : [w, h], out = document.createElement('canvas'), g = out.getContext('2d'), angle = (turn + lean) * Math.PI / 180, [cos, sin] = [Math.cos(angle), Math.sin(angle)];
        out.width = W * K;
        out.height = H * K;
        g.fillStyle = '#f6f4f0';
        g.fillRect(0, 0, out.width, out.height);
        g.translate((W / 2 + shift[0]) * K, (H / 2 + shift[1]) * K);
        g.rotate(angle);
        g.scale(size, size);
        g.globalAlpha = .9;
        g.filter = 'blur(.5px)';
        g.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
        const place = (x, y) => { const [u, v] = [(x - w / 2) * size, (y - h / 2) * size]; return [.5 + (shift[0] + u * cos - v * sin) / W, .5 + (shift[1] + u * sin + v * cos) / H]; };
        return { canvas: out, marks, W, H, place };
      }
      window.open = async (scans, name) => {
        window.pages = scans;
        const doc = await PS.pdf.newPdf();
        for (const { canvas, W, H } of scans) doc.addPage([W, H]).drawImage(await PS.pdf.embedCanvas(doc, canvas, { format: 'jpeg', quality: .8 }), { x: 0, y: 0, width: W, height: H });
        PS.go('redact', [new File([await PS.pdf.savePdf(doc)], name, { type: 'application/pdf' })]);
      };
      window.scanned = { first: () => scan(list(1, 1, 6), { lean: .3 }), turned: () => scan(list(2, 7, 8), { turn: 180, lean: .6, shift: [6, -5] }), askew: () => scan(list(3, 15, 6), { lean: -.7, shift: [-9, 4], size: 1.02 }),
        lying: () => scan(list(4, 21, 3), { turn: 90, lean: .4, shift: [5, 5] }), back: () => scan(back()), marks: () => [[1, 0, [5]], [2, 3, [5]], [3, 2, [3, 3]]].map((list, i) => scan(marks(...list), { turn: i % 2 * 180, lean: .4 * i, shift: [4 * i, -3 * i] })), blank: () => scan(paper(842, 595, () => {})) };

      // Where a place of the scan is after the tool turned its page
      const spun = ([x, y], turn) => (turn === 90 ? [1 - y, x] : turn === 180 ? [1 - x, 1 - y] : turn === 270 ? [y, 1 - x] : [x, y]);
      const spots = ([x, y, x1, y1]) => Array.from({ length: 60 }, (_, i) => [x + (x1 - x) * (i % 12 + .5) / 12, y + (y1 - y) * (Math.floor(i / 12) + .5) / 5]);
      window.look = () => document.querySelector('.ed-rd')?._redact.st;
      /** How much of each name is covered, and of everything else, on each page */
      window.covered = () => pages.map(({ marks, place }, i) => {
        const { turns, boxes } = look(), share = ({ box }) => spots(box).filter(at => { const [x, y] = spun(place(...at), turns[i]); return boxes[i].some(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h); }).length / 60;
        return { names: marks.filter(m => m.isName).map(share), others: marks.filter(m => !m.isName).map(share) };
      });
      /** The same in a saved file, where only the pixels count: how much of each name is black, and of everything else */
      window.saved = async bytes => {
        const doc = await PS.pdf.openDoc(new Uint8Array(bytes)), { turns } = look(), out = [];
        for (const [i, { marks, place }] of pages.entries()) {
          const canvas = await PS.pdf.renderPage(doc, i + 1, { dpi: 144 }), { width, height } = canvas, { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
          const share = ({ box }) => spots(box).filter(at => { const [x, y] = spun(place(...at), turns[i]); return data[(Math.floor(y * height) * width + Math.floor(x * width)) * 4] < 40; }).length / 60;
          out.push({ isWide: width > height, names: marks.filter(m => m.isName).map(share), others: marks.filter(m => !m.isName).map(share), ink: marks.filter(m => !m.isName && m.str.length > 30).map(({ box }) => spots(box).filter(at => { const [x, y] = spun(place(...at), turns[i]); return data[(Math.floor(y * height) * width + Math.floor(x * width)) * 4] < 200; }).length / 60) });
        }
        await doc.destroy();
        return out;
      };
    });
    // The page and all of the small ones are drawn. Until then, the page can still move.
    const shown = (key, value) => p.waitForFunction(([key, value]) => {
      const st = window.look(), drawn = [...document.querySelectorAll('.ed-th')];
      return st?.file && (key === 'name' ? st.file.name : key === 'turn' ? st.turns[0] : st.pageNo) === value && document.querySelector('.ed-rd-stage canvas') && drawn.every(el => el.querySelector('canvas'));
    }, [key, value]);
    const button = name => p.locator('.ed-rd').getByRole('button', { name });
    const state = key => p.evaluate(key => look()[key], key);
    const done = async () => { await p.waitForSelector('.ed-rd .cover', { state: 'attached' }); await p.waitForSelector('.ed-rd .cover', { state: 'detached' }); };
    // A box from one place of the paper to another one, drawn by hand on the page that is shown
    const draw = async (from, to) => {
      const ends = await p.evaluate(([n, ...ends]) => ends.map(at => pages[n - 1].place(...at)), [await state('pageNo'), from, to]), { x, y, width, height } = await p.locator('.box-layer').boundingBox();
      await p.mouse.move(x + ends[0][0] * width, y + ends[0][1] * height);
      await p.mouse.down();
      await p.mouse.move(x + ends[1][0] * width, y + ends[1][1] * height, { steps: 4 });
      await p.mouse.up();
    };
    const isCovered = async (found, isNameOpen = []) => found.forEach(({ names, others }, i) => {
      if (isNameOpen.includes(i + 1)) return;
      assert.ok(names.every(share => share > .99), `a name can be read on page ${i + 1}: ${names}`);
      assert.ok(others.every(share => share < .1), `more than the names is covered on page ${i + 1}`);
    });

    // Six names on the first page. The others were taken in upside down, askew and to one side, and lying. The last one is another form.
    await p.evaluate(() => open([scanned.first(), scanned.turned(), scanned.askew(), scanned.lying(), scanned.back()], 'list.pdf'));
    await shown('name', 'list.pdf');
    assert.equal(await button('다른 쪽에도 똑같이').evaluate(el => el.classList.contains('btn-primary')), false);
    await draw([101, 163], [213, 506]);
    assert.equal(await button('다른 쪽에도 똑같이').evaluate(el => el.classList.contains('btn-primary')), true);
    const before = await p.evaluate(() => JSON.stringify([look().boxes, look().turns]));
    await button('다른 쪽에도 똑같이').click();
    await done();
    assert.deepEqual(await state('turns'), [0, 180, 0, 270, 0]);
    assert.deepEqual(await state('doubt'), ['', '', '', '', 'none']);
    await isCovered(await p.evaluate(() => covered()));
    assert.equal((await state('boxes'))[4].length, 0);
    const said = await p.locator('.ed-rd-said').innerText();
    for (const part of ['2-4쪽도 똑같이 가렸어요.', '2, 4쪽은 방향이 달라서 돌려 맞췄어요.', '5쪽은 확실하지 않으니 꼭 확인하세요.']) assert.ok(said.includes(part), said);
    assert.equal(await p.locator('.ed-th-badge.warn').innerText(), '확인 필요');
    await p.waitForFunction(() => [0, 1, 2, 3].every(i => document.querySelectorAll('.ed-th')[i].querySelector('svg rect')));
    // A page that lay on its side stands in the strip, too.
    await p.waitForFunction(() => { const { width, height } = document.querySelectorAll('.ed-th canvas')[3]; return width > height; });

    // It can be taken back, and done again.
    await button('되돌리기').click();
    await p.waitForFunction(before => JSON.stringify([look().boxes, look().turns]) === before, before);
    assert.equal(await p.locator('.ed-rd-said').isVisible(), false);
    // What was drawn by hand on another page stays there, and lies where it did after the page was turned.
    await p.locator('.ed-th').nth(1).click();
    await shown('page', 2);
    await draw([698, 552], [782, 570]);
    await p.locator('.ed-th').first().click();
    await shown('page', 1);
    await button('다른 쪽에도 똑같이').click();
    await done();
    const second = (await p.evaluate(() => covered()))[1];
    assert.ok(second.names.every(share => share > .99));
    assert.deepEqual(second.others.map(share => Math.round(share)).filter(Boolean), [1]);
    // To do it once more changes nothing.
    const once = JSON.stringify(await state('boxes'));
    await button('다른 쪽에도 똑같이').click();
    await done();
    const again = await state('boxes');
    assert.deepEqual(again.map(list => list.length), JSON.parse(once).map(list => list.length));
    // From another page, the box that was drawn on the first one grows a little, and there is no second one on it.
    await p.locator('.ed-th').nth(2).click();
    await shown('page', 3);
    await button('다른 쪽에도 똑같이').click();
    await done();
    assert.deepEqual((await state('boxes')).map(list => list.length), again.map(list => list.length));
    assert.ok((await p.evaluate(() => covered())).every(({ names }) => names.every(share => share > .99)));

    // Nobody has looked at the last page yet. It says why it was left open.
    await p.locator('.ed-rd .work-side .btn-primary').click();
    await p.waitForSelector('.modal-box');
    assert.match(await p.innerText('.modal-body'), /5쪽은 가릴 자리가 확실하지 않아요/);
    await p.click('.modal-foot button:first-child');
    await shown('page', 5);
    assert.match(await p.locator('.ed-rd-panel .note.warn').innerText(), /같은 곳을 찾지 못해/);
    assert.equal(await p.locator('.ed-th-badge.warn').count(), 0);
    await p.locator('.ed-rd .work-side .btn-primary').click();
    await p.waitForSelector('.result-item');
    const [download] = await Promise.all([p.waitForEvent('download'), p.locator('.result-item .result-buttons button').first().click()]);
    const out = await p.evaluate(bytes => saved(bytes), [...require('node:fs').readFileSync(await download.path())]);
    assert.ok(out.every(({ isWide }) => isWide), 'all pages lie as the first one does');
    for (const [i, { names, ink }] of out.entries()) {
      assert.ok(names.every(share => share > .99), `a name can be read on page ${i + 1} of the saved file: ${names}`);
      assert.ok(ink.every(share => share > .05 && share < .8), `the text is gone from page ${i + 1} of the saved file`);
    }
    // Both sides of the comparison lie the same way.
    await p.click('.result-compare');
    await p.waitForSelector('.vc-pages select');
    await p.selectOption('.vc-pages select', '4');
    await p.waitForFunction(() => document.querySelector('.vc-pages span')?.textContent === '4 / 5' && document.querySelectorAll('.vc-pane canvas').length === 2);
    assert.ok(await p.evaluate(() => {
      const [a, b] = [...document.querySelectorAll('.vc-pane canvas')].map(canvas => { const small = document.createElement('canvas'), g = small.getContext('2d'); small.width = 84; small.height = 59; g.drawImage(canvas, 0, 0, 84, 59); return g.getImageData(0, 0, 84, 59).data; });
      let same = 0;
      for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) < 40) same++;
      return same / (a.length / 4);
    }) > .9);
    await p.keyboard.press('Escape');

    // A page that was set upright by hand takes the others along. A blank one stays as it is, and nothing is asked about it.
    await p.evaluate(() => open([scanned.lying(), scanned.blank(), scanned.turned()], 'lying.pdf'));
    await shown('name', 'lying.pdf');
    for (const turn of [90, 180, 270]) {
      await button('이 쪽 돌리기').click();
      await shown('turn', turn);
    }
    const [[x, y], [x1, y1]] = await p.evaluate(() => [[101, 95], [213, 271]].map(at => { const [x, y] = pages[0].place(...at); return [y, 1 - x]; })), layer = await p.locator('.box-layer').boundingBox();
    assert.ok(layer.width > layer.height);
    await p.mouse.move(layer.x + x * layer.width, layer.y + y * layer.height);
    await p.mouse.down();
    await p.mouse.move(layer.x + x1 * layer.width, layer.y + y1 * layer.height, { steps: 4 });
    await p.mouse.up();
    await button('다른 쪽에도 똑같이').click();
    await done();
    assert.deepEqual(await state('turns'), [270, 0, 180]);
    assert.deepEqual(await state('doubt'), ['', '', '']);
    await isCovered(await p.evaluate(() => covered()));
    assert.equal((await p.locator('.ed-rd-said').innerText()).includes('확실하지'), false);
    // To stop leaves everything as it was.
    const now = await p.evaluate(() => JSON.stringify([look().boxes, look().turns]));
    await p.evaluate(() => { [...document.querySelectorAll('.ed-rd .toolbar .btn')].find(el => el.textContent.includes('똑같이')).click(); document.querySelector('.ed-rd .stop-task').click(); });
    await p.waitForSelector('.ed-rd .cover', { state: 'detached' });
    assert.equal(await p.evaluate(() => JSON.stringify([look().boxes, look().turns])), now);

    // The class stands above the table on the first page only. There is nothing to cover at that place of the next one. The school is below it on both.
    await p.evaluate(() => open([scanned.first(), scanned.turned()], 'class.pdf'));
    await shown('name', 'class.pdf');
    for (const [from, to] of [[[101, 163], [213, 506]], [[48, 118], [104, 134]], [[696, 554], [778, 569]]]) await draw(from, to);
    await button('다른 쪽에도 똑같이').click();
    await done();
    const [drawn, repeated] = await state('boxes'), [, next] = await p.evaluate(() => covered());
    assert.equal(drawn.length, 3);
    assert.ok(repeated.every(({ y }) => y > .12), `a box above the table, where nothing is printed: ${JSON.stringify(repeated)}`);
    assert.deepEqual(await state('doubt'), ['', '']);
    assert.ok(next.names.every(share => share > .99));
    assert.deepEqual(next.others.filter(share => share > .1).map(share => share > .99), [true]);

    // One name is above the table of the first page. On the others, each table with a name above it is found.
    await p.evaluate(() => open(scanned.marks(), 'marks.pdf'));
    await shown('name', 'marks.pdf');
    await draw([100, 90], [180, 104]);
    await button('다른 쪽에도 똑같이').click();
    await done();
    assert.deepEqual([await state('turns'), await state('doubt')], [[0, 180, 0], ['', '', '']]);
    await isCovered(await p.evaluate(() => covered()));

    assert.deepEqual(errors, []);
    console.log('Names are covered on every page of a scan, however it was taken in.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
