// The page for opened photos. Run with Chrome and playwright-core:
// node tests/desk-photo.cjs http://localhost:4173/
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');

// A photo as phones take it, 64 by 48, the left half red and the right half blue. Chrome cannot open it by itself.
const heic = 'AAAAHGZ0eXBoZWljAAAAAG1pZjFoZWljbWlhZgAAAX1tZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAACJpbG9jAAAAAERAAAEAAQAAAAABoQABAAAAAAAAAFUAAAAjaW' +
  'luZgAAAAAAAQAAABVpbmZlAgAAAAABAABodmMxAAAAAA5waXRtAAAAAAABAAAA/WlwcnAAAADdaXBjbwAAAHZodmNDAQNwAAAAkAAAAAAAHvAA/P34+AAADwNgAAEAGEABDAH//wNwAAADAJAAAAMA' +
  'AAMAHroCQGEAAQAqQgEBA3AAAAMAkAAAAwAAAwAeoCCBBZbq5Ka5uAhoMCAAAAMDIAAAAwAhYgABAAZEAcFzwIkAAAATY29scm5jbHgAAQANAAaAAAAAFGlzcGUAAAAAAAAAQAAAAEAAAAAoY2xhcA' +
  'AAAEAAAAABAAAAMAAAAAEAAAAAAAAAAv////AAAAACAAAAEHBpeGkAAAAAAwgICAAAABhpcG1hAAAAAAAAAAEAAQWBAgMFhAAAAF1tZGF0AAAAUSgBrxOA9SeBP//gpUf/utZ4fg8NMT/9qRaP5pLn' +
  '/5P/HbgMaZ9YTF+Xit2cQC1mXcSql5cJlCcwq6kI6M2A5fPbMZneT1yMiZ9WeWoNvxu1gA==';
// How each format begins. TGA has no mark of its own, but the size of the picture follows at a fixed place.
const starts = {
  jpg: /^\xff\xd8\xff/, png: /^\x89PNG/, webp: /^RIFF.{4}WEBP/s, pdf: /^%PDF-/, hwpx: /^PK.*mimetypeapplication\/hwp/s, gif: /^GIF8/,
  tiff: /^(II\*\0|MM\0\*)/, bmp: /^BM/, pptx: /^PK/, ico: /^\0\0\x01\0/, avif: /^.{4}ftypavif/s, psd: /^8BPS/, jxl: /^(\xff\x0a|\0\0\0\x0cJXL )/,
  jp2: /^\0\0\0\x0cjP {2}/, tga: /^.{12}\x40\0\x30\0/s, hdr: /^#\?R/, exr: /^\x76\x2f\x31\x01/, dds: /^DDS /, pcx: /^\x0a\x05/, qoi: /^qoif/,
  ppm: /^P6/, pbm: /^P4/,
};

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const url = process.argv[2] || 'http://localhost:4173/';
  const errors = [];
  async function open(options = {}, query = '?dev&lang=ko') {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true, ...options });
    const p = await context.newPage();
    p.setDefaultTimeout(30000);
    p.on('pageerror', error => errors.push(error.message));
    p.saved = [];
    p.on('download', download => p.saved.push(download));
    await p.goto(url + query);
    await p.waitForFunction(() => window.PS);
    // Each entry is [name, width, height, look]. The left half is red and the right half blue or, in a
    // picture that is 'clear', transparent. One full of 'noise' takes long to save.
    // No width stands for a damaged file, unless the name ends in .heic.
    p.drop = list => p.evaluate(async ([list, heic]) => {
      const dataTransfer = new DataTransfer();
      for (const [name, width, height, look] of list) {
        if (!width) {
          const bytes = name.endsWith('.heic') ? Uint8Array.from(atob(heic), letter => letter.charCodeAt(0)) : 'damaged';
          dataTransfer.items.add(new File([bytes], name));
          continue;
        }
        const canvas = document.createElement('canvas');
        Object.assign(canvas, { width, height });
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#c81e1e';
        ctx.fillRect(0, 0, width / 2, height);
        ctx.fillStyle = '#1e3cc8';
        if (look !== 'clear') ctx.fillRect(width / 2, 0, width / 2, height);
        if (look === 'noise') {
          const picture = ctx.createImageData(width, height), pixels = new Uint32Array(picture.data.buffer);
          for (let i = 0, value = 1; i < pixels.length; i++) pixels[i] = (value = Math.imul(value, 48271) >>> 0) | 0xff000000;
          ctx.putImageData(picture, 0, 0);
        }
        const type = name.endsWith('.png') ? 'image/png' : name.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
        dataTransfer.items.add(new File([await new Promise(done => canvas.toBlob(done, type, .9))], name));
      }
      document.querySelector('.studio-hero').dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
    }, [list, heic]);
    p.line = () => p.locator('.desk-note').innerText();
    p.save = async format => {
      const count = p.saved.length;
      await p.click(`[data-format=${format}]`);
      await p.locator(`[data-format=${format}].done`).waitFor();
      return last(p, count + 1);
    };
    // The size of a picture, and what is a quarter and three quarters along its middle.
    p.open = ({ name, bytes }) => p.evaluate(async ([name, bytes]) => {
      const { fileToCanvas } = await import('./js/core/image.js');
      const canvas = await fileToCanvas(new File([new Uint8Array(bytes)], name)), { width, height } = canvas;
      const colour = x => {
        const [red, green, blue, alpha] = canvas.getContext('2d').getImageData(Math.floor(width * x), Math.floor(height / 2), 1, 1).data;
        return alpha < 9 ? 'clear' : red > 120 && blue < 90 && green < 90 ? 'red' : blue > 120 && red < 90 ? 'blue'
          : Math.min(red, green, blue) > 230 ? 'white' : Math.max(red, green, blue) < 25 ? 'black' : [red, green, blue].join();
      };
      return [width, height, colour(.25), colour(.75)];
    }, [name, [...bytes]]);
    p.entries = ({ bytes }) => p.evaluate(async bytes => Object.keys((await (await PS.lib.jszip()).loadAsync(new Uint8Array(bytes))).files), [...bytes]);
    p.pages = ({ bytes }) => p.evaluate(async bytes => (await (await PS.lib.pdflib()).PDFDocument.load(new Uint8Array(bytes))).getPageCount(), [...bytes]);
    p.fits = async () => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    return p;
  }
  // The name of a saved file and its bytes.
  async function last(p, count) {
    for (let i = 0; i < 100 && p.saved.length < count; i++) await p.waitForTimeout(50);
    assert.equal(p.saved.length, count);
    const download = p.saved.at(-1);
    return { name: download.suggestedFilename(), bytes: await readFile(await download.path()) };
  }

  async function onePhoto() {
    const p = await open();
    await p.drop([['바다.jpg', 640, 480]]);
    await p.locator('.desk-page canvas').waitFor();
    assert.match(await p.locator('.desk-facts').innerText(), /^640×480 · /);
    // Photos are opened to change their format, so the formats come first, and all of them are in view.
    assert.deepEqual(await p.locator('.desk-main h2').allInnerTexts(), ['무엇으로 바꿀까요?', '사진 작업']);
    assert.ok(await p.locator('.desk-more').isVisible());
    assert.equal(await p.locator('[data-format]').count(), 21);
    assert.equal(await p.locator('[data-format=jpg]').count(), 0, 'it is a JPG already');
    assert.deepEqual(await p.locator('.desk-tasks button').evaluateAll(all => all.map(el => el.dataset.tool)),
      ['image-compress', 'image-crop', 'image-resize', 'ai-cutout']);
    assert.equal(await p.locator('.desk-hero').count(), 0);
    assert.deepEqual(await p.locator('.desk-lists h3').allInnerTexts(), ['보정', '만들기', '내용', '파일']);
    await p.click('[aria-controls=desk-more]');
    assert.ok(await p.locator('.desk-more').isHidden());
    await p.click('[aria-controls=desk-more]');

    const png = await p.save('png');
    assert.equal(png.name, '바다.png');
    assert.deepEqual(await p.open(png), [640, 480, 'red', 'blue']);
    const book = await p.save('pdf');
    assert.deepEqual([book.name, await p.pages(book)], ['바다.pdf', 1]);
    // Pages mean nothing to a photo. The quality applies to the next file.
    await p.click('.desk-set');
    assert.equal(await p.locator('.desk-options input').count(), 0);
    const small = await p.save('webp');
    await p.getByRole('button', { name: '선명하게' }).click();
    assert.equal(await p.locator('.done').count(), 0);
    const fine = await p.save('webp');
    assert.notDeepEqual(fine.bytes, small.bytes);
    assert.ok(fine.bytes.includes('VP8 '), 'a photo never becomes a lossless WebP many times its size');

    await p.getByRole('button', { name: '이 파일로 계속' }).click();
    await p.locator('.desk h1', { hasText: '바다.webp' }).waitFor();
    assert.equal(await p.locator('[data-format=webp]').count(), 0);
    assert.equal(await p.locator('[data-format=jpg]').count(), 1);
    await p.click('[data-tool=image-crop]');
    await p.waitForFunction(() => location.hash === '#/image-crop');
    console.log('One photo: formats first, settings, tasks and carrying on passed');
  }

  async function everyFormat() {
    const p = await open();
    await p.drop([['IMG_0412.heic']]);
    await p.locator('.desk-page canvas').waitFor();
    assert.match(await p.locator('.desk-facts').innerText(), /^64×48 · /);
    const formats = await p.locator('[data-format]').evaluateAll(all => all.map(el => el.dataset.format));
    assert.deepEqual(formats.toSorted(), Object.keys(starts).toSorted());
    for (const format of formats) {
      const file = await p.save(format);
      assert.equal(file.name, 'IMG_0412.' + format);
      assert.match(file.bytes.subarray(0, 300).toString('latin1'), starts[format], format);
      if (format === 'pdf') assert.equal(await p.pages(file), 1);
      else if (format === 'pptx') assert.equal((await p.entries(file)).filter(name => /slides\/slide\d+\.xml$/.test(name)).length, 1);
      else if (format === 'hwpx') assert.equal((await p.entries(file)).filter(name => /^BinData\/./.test(name)).length, 1);
      // An icon is a square. PBM knows black and white only, and red is the lighter colour.
      else if (format === 'ico') assert.deepEqual((await p.open(file)).slice(2), ['red', 'blue']);
      else assert.deepEqual(await p.open(file), [64, 48, ...format === 'pbm' ? ['white', 'black'] : ['red', 'blue']], format);
    }
    console.log('A photo from an iPhone in all 22 formats, each opened again, passed');
  }

  async function transparent() {
    const p = await open();
    await p.drop([['로고.png', 200, 100, 'clear']]);
    await p.locator('.desk-page canvas.checker').waitFor();
    // Where a format has no transparency, the picture lies on white and not on black.
    for (const [format, right] of [['webp', 'clear'], ['tiff', 'clear'], ['gif', 'clear'], ['psd', 'clear'], ['jpg', 'white'], ['pcx', 'white'], ['ppm', 'white'], ['pbm', 'white'], ['hdr', 'white']]) {
      const [width, height, , found] = await p.open(await p.save(format));
      assert.deepEqual([width, height, found], [200, 100, right], format);
    }
    console.log('A transparent picture: kept clear, or put on white, passed');
  }

  async function severalPhotos() {
    const p = await open();
    await p.drop([['바다.jpg', 640, 480], ['망가진.jpg'], ['산.png', 300, 900], ['IMG_0412.heic']]);
    await p.locator('.desk-file').nth(3).waitFor();
    assert.equal(await p.locator('.start-row').count(), 4);
    assert.equal(await p.locator('.desk h1').innerText(), '사진 4장');
    assert.equal(await p.locator('.desk-convert h2').innerText(), '4장을 무엇으로 바꿀까요?');
    assert.equal(await p.locator('.desk-tasks button').count(), 8);
    // One document holds them all. The damaged photo is left out and named.
    const book = await p.save('pdf');
    assert.deepEqual([book.name, await p.pages(book)], ['바다_외2장.pdf', 3]);
    assert.match(await p.line(), /망가진\.jpg — /);
    const slides = await p.save('pptx');
    assert.equal(slides.name, '바다_외2장.pptx');
    assert.equal((await p.entries(slides)).filter(name => /slides\/slide\d+\.xml$/.test(name)).length, 3);
    // What the photos are called is seen in the name of the file, and nowhere in it.
    const inside = await p.evaluate(async bytes => {
      const { files } = await (await PS.lib.jszip()).loadAsync(new Uint8Array(bytes));
      return (await Promise.all(Object.values(files).filter(file => /\.(xml|rels)$/.test(file.name)).map(file => file.async('string')))).join('\n');
    }, [...slides.bytes]);
    assert.match(inside, /descr="사진 3"/);
    assert.doesNotMatch(inside, /바다|IMG_0412/);
    const letter = await p.save('hwpx');
    assert.equal(letter.name, '바다_외2장.hwpx');
    assert.equal((await p.entries(letter)).filter(name => /^BinData\/./.test(name)).length, 3);
    // As pictures they stay one file each.
    const zip = await p.save('webp');
    assert.equal(zip.name, '바다_WEBP.zip');
    assert.deepEqual((await p.entries(zip)).toSorted(), ['IMG_0412.webp', '바다.webp', '산.webp']);
    assert.match(await p.line(), /WEBP 3개/);
    assert.match(await p.line(), /망가진\.jpg — /);

    await p.locator('.desk-remove').nth(1).click();
    await p.locator('.desk h1', { hasText: '사진 3장' }).waitFor();
    assert.equal((await p.save('pdf')).name, '바다_외2장.pdf');
    assert.doesNotMatch(await p.line(), /망가진/);
    await p.click('.desk-tasks [data-tool=image-merge]');
    await p.waitForFunction(() => location.hash === '#/image-merge');
    console.log('Several photos: one document, one ZIP, a damaged photo named passed');
  }

  async function largeView() {
    const p = await open();
    await p.drop([['바다.jpg', 640, 480], ['망가진.jpg'], ['IMG_0412.heic'], ['긴 캡처.png', 300, 2400]]);
    await p.locator('.desk-open').nth(3).waitFor();
    for (const [i, tag] of [[0, 'IMG'], [2, 'CANVAS'], [3, 'IMG']]) {
      await p.locator('.desk-open').nth(i).click();
      await p.locator('.desk-large').waitFor();
      assert.equal(await p.locator('.desk-large').evaluate(el => el.tagName), tag);
      const [across, down] = await p.locator('.desk-large').evaluate(el => {
        const box = el.getBoundingClientRect(), room = document.querySelector('.modal-body').getBoundingClientRect();
        return [box.left >= room.left && box.right <= room.right, box.bottom <= room.bottom + 1];
      });
      assert.deepEqual([across, down], [true, i !== 3], 'only a very long capture is scrolled');
      await p.keyboard.press('Escape');
      await p.locator('.desk-large').waitFor({ state: 'detached' });
      assert.ok(await p.locator('.desk-open').nth(i).evaluate(el => el === document.activeElement));
    }
    await p.locator('.desk-open').nth(1).click();
    await p.locator('.desk-stage p').waitFor();
    assert.match(await p.locator('.desk-stage').innerText(), /열 수 없습니다/);
    console.log('Large view: photos, a long capture and a damaged file passed');
  }

  async function comparing() {
    const p = await open();
    await p.drop([['바다.jpg', 640, 480], ['산.png', 300, 900]]);
    const shown = async (button, names) => {
      await p.getByRole('button', { name: button }).click();
      await p.locator('.vc-stage canvas').nth(1).waitFor();
      for (const name of names) assert.ok((await p.locator('.vc-labels').innerText()).includes(name), name);
      await p.keyboard.press('Escape');
      await p.locator('.visual-compare').waitFor({ state: 'detached' });
    };
    await shown(/^두 사진 비교/, ['바다.jpg', '산.png']);
    await p.locator('.desk-remove').last().click();
    assert.equal(await p.getByRole('button', { name: '원본과 비교' }).count(), 0, 'an opened photo is the original');
    await p.save('webp');
    await p.getByRole('button', { name: '이 파일로 계속' }).click();
    await shown('원본과 비교', ['바다.jpg', '바다.webp']);
    console.log('Comparing two photos, and a result with its original, passed');
  }

  async function stopping() {
    const p = await open();
    await p.drop([['잡음.jpg', 2400, 1800, 'noise']]);
    await p.locator('.desk-page canvas').waitFor();
    const converters = () => p.workers().filter(worker => worker.url().includes('raster-worker')).length;
    const started = p.waitForEvent('worker', worker => worker.url().includes('raster-worker'));
    await p.click('[data-format=avif]');
    await started;
    await p.evaluate(() => {
      const end = Worker.prototype.terminate;
      window.ended = 0;
      Worker.prototype.terminate = function () { window.ended++; end.call(this); };
    });
    await p.locator('.desk-note button', { hasText: '취소' }).click();
    assert.equal(await p.evaluate(() => window.ended), 1, 'the converter is told to stop at once');
    // A busy computer takes a few seconds to clear it away.
    for (let i = 0; i < 200 && converters(); i++) await p.waitForTimeout(50);
    assert.equal(converters(), 0, 'nothing goes on in the background');
    assert.equal(await p.line(), '누르면 바로 바꿔서 저장합니다.');
    assert.equal((await p.save('png')).name, '잡음.png', 'only the second format was saved');
    assert.equal(await p.locator('[data-format=avif].done').count(), 0);
    console.log('Stopping a slow format passed');
  }

  async function narrow() {
    for (const [width, lang, saved] of [[390, 'ko', '저장됨'], [320, 'ja', '保存済み']]) {
      const p = await open({ viewport: { width, height: 740 }, isMobile: true, hasTouch: true }, '?dev&lang=' + lang);
      await p.drop([['바다.jpg', 640, 480], ['산.png', 300, 900]]);
      await p.locator('.desk h1').waitFor();
      await p.fits();
      await p.tap('[data-format=gif]');
      await p.locator('[data-format=gif].done').waitFor();
      assert.equal((await last(p, 1)).name, '바다_GIF.zip');
      assert.match(await p.line(), new RegExp(saved));
      await p.waitForFunction(() => {
        const box = document.querySelector('.desk-note').getBoundingClientRect();
        return box.top >= 0 && box.bottom <= innerHeight;
      });
      await p.fits();
    }
    console.log('Phone widths: result in view, nothing wider than the screen passed');
  }

  async function languages() {
    await Promise.all(['en', 'ja', 'zh-CN', 'zh-TW'].map(async lang => {
      for (const files of [[['sea.heic']], [['sea.jpg', 640, 480], ['hill.png', 300, 900]]]) {
        const p = await open({}, '?dev&lang=' + lang);
        await p.drop(files);
        await p.locator('.desk h1').waitFor();
        await p.click('.desk-set');
        assert.doesNotMatch(await p.locator('.desk').innerText(), /[가-힣]/, lang);
        for (const width of [1440, 1021, 820, 761, 390, 320]) {
          await p.setViewportSize({ width, height: 800 });
          await p.fits();
          assert.deepEqual(await p.evaluate(() => {
            const right = (node, range = document.createRange()) => (range.selectNodeContents(node), range.getBoundingClientRect().right);
            return [...document.querySelectorAll('.desk-lists button, .desk-copy > *, .desk-acts, .desk-format > span, .desk-more button')]
              .filter(node => right(node) > node.closest('section > ul, .desk-tile, .desk-side, .desk-formats').getBoundingClientRect().right + 1)
              .map(node => node.innerText);
          }), [], `${lang} at ${width}: every name stays in its place`);
        }
        await p.context().close();
      }
    }));
    console.log('Other languages: translated, in place from PC to phone passed');
  }

  try {
    await Promise.all([onePhoto(), everyFormat(), transparent(), severalPhotos(), largeView(), comparing(), stopping(), narrow(), languages()]);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
