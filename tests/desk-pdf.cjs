// The page for opened PDF files. Run with Chrome and playwright-core:
// node tests/desk-pdf.cjs http://localhost:4173/
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const url = process.argv[2] || 'http://localhost:4173/';
  const errors = [];
  async function open(options = {}, query = '?dev&lang=ko') {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true, ...options });
    const p = await context.newPage();
    p.setDefaultTimeout(20000);
    p.on('pageerror', error => errors.push(error.message));
    p.saved = [];
    p.on('download', download => p.saved.push(download));
    await p.goto(url + query);
    await p.waitForFunction(() => window.PS);
    // Each entry is [name, pages, password]. A page is its text, a table as rows of words, a
    // picture of its text for { scan }, over which the text may lie { hidden } or a { mark } be printed, { typed } values of
    // which some are cropped away or a password, a { list }, { printed } lines, one { line }
    // of bold digits and Hangul letters that stand close together, lines whose { numbers } are pictures (on a page that may
    // be { turned }) or, below a { title }, all of whose letters are, an { outlined } heading below a stamp that lies across
    // the edge of the cropped page, or a name with a seal on it that is { sealed }.
    // No pages stands for a damaged file.
    p.drop = list => p.evaluate(async list => {
      const { StandardFonts, degrees } = await PS.lib.pdflib();
      const { newPdf, savePdf, qpdf } = await import('./js/core/pdf.js');
      // A stand-in for the recognition engine: every picture shows the same two words, or the lines with { numbers }.
      let numbered = null;
      PS.lib.tesseract = async () => ({ createWorker: async () => ({
        async recognize({ width, height }) {
          // It is not sure of an upright page that is tried upside down.
          if (!numbered && Math.abs(width / height - 595 / 842) > .01) return { data: { lines: [] } };
          window.pagesRead = (window.pagesRead ?? 0) + 1;
          if (numbered) return { data: { lines: numbered.map(({ y, words }) => {
            const px = value => Math.round(value * width / 595), at = (x0, x1) => ({ x0: px(x0), x1: px(x1), y0: px(842 - y - 9), y1: px(842 - y + 3) });
            return { text: words.map(([text]) => text).join(' ') + '\n', bbox: at(words[0][1], words.at(-1)[2]), baseline: { y0: px(842 - y), y1: px(842 - y) },
              words: words.map(([text, x0, x1]) => ({ text, bbox: at(x0, x1), confidence: 95 })) };
          }) } };
          // Ending the engine within a page leaves that page without an answer.
          if (window.longPage) await new Promise(() => {});
          const px = value => Math.round(value * width / 595), at = (x0, x1) => ({ x0: px(x0), x1: px(x1), y0: px(92), y1: px(111) }), confidence = window.sure?.[window.pagesRead - 1] ?? 95;
          return { data: { lines: [{ text: 'SCANNED LETTER\n', bbox: at(60, 238), baseline: { y0: px(110), y1: px(110) },
            words: [{ text: 'SCANNED', bbox: at(60, 156), confidence }, { text: 'LETTER', bbox: at(163, 238), confidence }] }] } };
        },
        async terminate() { window.engineEnded = true; },
      }) });
      const dataTransfer = window.dropped = new DataTransfer();
      for (const [name, pages, password] of list) {
        if (!pages) { dataTransfer.items.add(new File(['damaged'], name)); continue; }
        const pdf = await newPdf(), font = await pdf.embedFont(StandardFonts.Helvetica);
        for (const content of pages) {
          const page = pdf.addPage([595, 842]);
          if (content.scan) {
            const canvas = document.createElement('canvas');
            Object.assign(canvas, { width: 595, height: 842 });
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = 'white';
            ctx.fillRect(0, 0, 595, 842);
            ctx.fillStyle = 'black';
            ctx.font = '24px sans-serif';
            ctx.fillText(content.scan, 60, 110);
            page.drawImage(await pdf.embedPng(canvas.toDataURL()), { x: 0, y: 0, width: 595, height: 842 });
            if (content.mark) page.drawText(content.mark, { x: 440, y: 20, size: 9, font });
            if (content.hidden) {
              const { setTextRenderingMode, TextRenderingMode } = await PS.lib.pdflib();
              page.pushOperators(setTextRenderingMode(TextRenderingMode.Invisible));
              page.drawText(content.hidden, { x: 60, y: 732, size: 24, font });
            }
          } else if (content.typed) {
            const { PDFHexString } = await PS.lib.pdflib();
            page.drawText('Application', { x: 60, y: 780, size: 14, font });
            for (const [name, value, y] of content.typed) {
              const field = pdf.getForm().createTextField(name), isPassword = name === 'password';
              field.setText(isPassword ? '******' : value);
              field.addToPage(page, { x: 60, y, width: 260, height: 24, font });
              // The page shows asterisks, and the password itself is kept beside them.
              if (isPassword) { field.enablePassword(); field.acroField.setValue(PDFHexString.fromText(value)); }
            }
            page.setCropBox(0, 421, 595, 421);
          } else if (content.list) {
            // Word takes bullets from a symbol font, whose letters have no code but U+F0B7 and the like.
            const { PDFName, PDFHexString, beginText, setFontAndSize, moveText, showText, endText } = await PS.lib.pdflib();
            const codes = pdf.context.register(pdf.context.flateStream('begincmap 1 begincodespacerange <00> <FF> endcodespacerange 1 beginbfchar <B7> <F0B7> endbfchar endcmap'));
            page.node.setFontDictionary(PDFName.of('Marks'), pdf.context.obj({ Type: 'Font', Subtype: 'TrueType', BaseFont: 'SymbolMT', FirstChar: 183, LastChar: 183, Widths: [460], ToUnicode: codes }));
            content.list.forEach((text, i) => {
              page.pushOperators(beginText(), setFontAndSize('Marks', 12), moveText(60, 740 - i * 18), showText(PDFHexString.of('B7')), endText());
              page.drawText(text, { x: 78, y: 740 - i * 18, size: 12, font });
            });
          } else if (content.printed) {
            // Chrome calls the space of some fonts U+0001 and says beside every one that it is a space.
            const { PDFName, PDFHexString, PDFOperator, beginText, setFontAndSize, moveText, showText, endText } = await PS.lib.pdflib();
            const codes = pdf.context.register(pdf.context.flateStream('begincmap 1 begincodespacerange <00> <FF> endcodespacerange 1 beginbfchar <20> <0001> endbfchar 1 beginbfrange <21> <7E> <0021> endbfrange endcmap'));
            const width = text => font.widthOfTextAtSize(text, 12), hex = text => PDFHexString.of([...text].map(char => char.charCodeAt(0).toString(16)).join(''));
            page.node.setFontDictionary(PDFName.of('Print'), pdf.context.obj({ Type: 'Font', Subtype: 'TrueType', BaseFont: 'Arial', FirstChar: 32, LastChar: 126,
              Widths: Array.from({ length: 95 }, (_, i) => font.widthOfTextAtSize(String.fromCharCode(32 + i), 1000)), ToUnicode: codes }));
            content.printed.forEach((text, i) => {
              page.pushOperators(beginText(), setFontAndSize('Print', 12), moveText(60, 740 - i * 40));
              text.split(/( )/).forEach((part, k, parts) => {
                if (k) page.pushOperators(moveText(width(parts[k - 1]), 0));
                if (part === ' ') page.pushOperators(PDFOperator.of('BDC', ['/Span<</ActualText ( ) >>']), showText(hex(part)), PDFOperator.of('EMC'));
                else page.pushOperators(showText(hex(part)));
              });
              page.pushOperators(endText());
            });
          } else if (content.line) {
            // Hangul prints digits in another font than its own letters, and often sets them closer than the font has them.
            const { PDFName, PDFHexString, beginText, setFontAndSize, moveText, showText, endText, setCharacterSpacing } = await PS.lib.pdflib();
            const [digits, letters] = content.line, bold = await pdf.embedFont(StandardFonts.HelveticaBold), code = i => (65 + i).toString(16);
            const codes = pdf.context.register(pdf.context.flateStream(`begincmap 1 begincodespacerange <00> <FF> endcodespacerange ${letters.length} beginbfchar ` +
              [...letters].map((char, i) => `<${code(i)}> <${char.charCodeAt(0).toString(16)}> `).join('') + 'endbfchar endcmap'));
            page.node.setFontDictionary(PDFName.of('Letters'), pdf.context.obj({ Type: 'Font', Subtype: 'TrueType', BaseFont: 'Arial', FirstChar: 65, LastChar: 64 + letters.length,
              Widths: [...letters].map(() => 1000), ToUnicode: codes }));
            page.pushOperators(setCharacterSpacing(-1));
            page.drawText(digits, { x: 60, y: 742, size: 20, font: bold });
            page.pushOperators(beginText(), setFontAndSize('Letters', 20), moveText(60 + bold.widthOfTextAtSize(digits, 20) - digits.length, 742),
              showText(PDFHexString.of([...letters].map((_, i) => code(i)).join(''))), endText());
          } else if (content.numbers) {
            // Windows prints the letters of a font that it cannot embed as one clear picture for each line, over the words.
            const wide = (text, size = 12) => font.widthOfTextAtSize(text, size);
            numbered = content.title ? [{ y: 780, words: [[content.title, 60, 60 + wide(content.title, 18)]] }] : [];
            if (content.title) page.drawText(content.title, { x: 60, y: 780, size: 18, font });
            if (content.turned) page.setRotation(degrees(90));
            for (const [i, parts] of content.numbers.entries()) {
              const y = 740 - i * 30, words = [['[0', 61, 69]], canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
              Object.assign(canvas, { width: 475 * 4, height: 16 * 4 });
              ctx.scale(4, 4);
              ctx.font = '12px Arial';
              ctx.strokeRect(1, 4, 8, 8);
              let x = 78;
              for (const text of parts) {
                if (content.title || /\d/.test(text)) ctx.fillText(text, x - 60, 12, wide(text));
                else page.drawText(text, { x, y, size: 12, font });
                for (const word of text.split(' ')) {
                  // The engine does not read every word right.
                  words.push([word.replace('i', 'l'), x, x + wide(word)]);
                  x += wide(word + ' ');
                }
              }
              page.drawImage(await pdf.embedPng(canvas.toDataURL()), { x: 60, y: y - 4, width: 475, height: 16 });
              numbered.push({ y, words });
            }
          } else if (content.sealed) {
            // Hangul has some signs drawn as pictures, on the letter that stands for them. A seal is larger than a letter.
            const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
            Object.assign(canvas, { width: 120, height: 120 });
            Object.assign(ctx, { strokeStyle: 'red', lineWidth: 12 });
            ctx.arc(60, 60, 50, 0, 7);
            ctx.stroke();
            const ring = await pdf.embedPng(canvas.toDataURL()), end = 60 + font.widthOfTextAtSize(content.sealed, 16);
            page.drawText(content.sealed, { x: 60, y: 740, size: 16, font });
            page.drawImage(ring, { x: end - 28, y: 730, width: 32, height: 32 });
            page.drawText('O', { x: 60, y: 600, size: 12, font });
            page.drawText('A sign before the text', { x: 80, y: 600, size: 12, font });
            page.drawImage(ring, { x: 58, y: 597, width: 13, height: 15 });
          } else if (content.outlined) {
            // Hangul has an outline drawn around bold letters, on a scale that is not quite the same both ways.
            const { PDFName, PDFHexString, beginText, setFontAndSize, moveText, showText, endText, pushGraphicsState, popGraphicsState,
              concatTransformationMatrix, setTextRenderingMode, setLineWidth, TextRenderingMode } = await PS.lib.pdflib();
            const bold = await pdf.embedFont('Helvetica-Bold');
            page.setCropBox(20, 20, 555, 802);
            page.drawText('Stamp 2026', { x: 560, y: 815, size: 9, font: bold });
            page.pushOperators(pushGraphicsState(), concatTransformationMatrix(.119935, 0, 0, .119869, 0, 0), setTextRenderingMode(TextRenderingMode.FillAndOutline), setLineWidth(2.34));
            page.drawText(content.outlined, { x: 500, y: 6000, size: 117, font: bold });
            page.pushOperators(popGraphicsState());
            // The letters of its own fonts are shapes. Some of them are signs without a code of their own.
            const shape = pdf.context.register(pdf.context.flateStream('600 0 0 0 600 700 d1 100 0 400 700 re f'));
            page.node.setFontDictionary(PDFName.of('Own'), pdf.context.obj({ Type: 'Font', Subtype: 'Type3', FontBBox: [0, 0, 1000, 1000], FontMatrix: [.001, 0, 0, .001, 0, 0],
              FirstChar: 65, LastChar: 66, Widths: [600, 600], Encoding: { Type: 'Encoding', Differences: [65, 'A', 'uniE123'] }, CharProcs: { A: shape, uniE123: shape }, Resources: {} }));
            for (const [codes, x] of [['41414141', 60], ['42', 200]]) page.pushOperators(beginText(), setFontAndSize('Own', 12), moveText(x, 650), showText(PDFHexString.of(codes)), endText());
            // Some printers list all the characters there are for every font.
            await pdf.flush();
            pdf.context.lookup(bold.ref).set(PDFName.of('ToUnicode'), pdf.context.register(pdf.context.flateStream(
              'begincmap 1 begincodespacerange <00> <FF> endcodespacerange 400 beginbfrange ' + '<00> <FF> <0000> '.repeat(400) + 'endbfrange endcmap')));
          } else if (Array.isArray(content)) {
            const line = (x0, y0, x1, y1) => page.drawLine({ start: { x: x0, y: y0 }, end: { x: x1, y: y1 } });
            for (let i = 0; i <= content.length; i++) line(60, 700 - i * 30, 360, 700 - i * 30);
            for (let i = 0; i <= content[0].length; i++) line(60 + i * 150, 700, 60 + i * 150, 700 - content.length * 30);
            content.forEach((row, r) => row.forEach((text, c) => page.drawText(text, { x: 70 + c * 150, y: 680 - r * 30, size: 12, font })));
          } else page.drawText(content, { x: 60, y: 740, size: 12, font });
        }
        let bytes = await savePdf(pdf, { updateFieldAppearances: false });
        if (password) bytes = await qpdf(bytes, ['--encrypt', password, password, '256', '--']);
        dataTransfer.items.add(new File([bytes], name));
      }
      document.querySelector('.studio-hero').dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
    }, list);
    p.line = () => p.locator('.desk-note').innerText();
    p.done = format => p.locator(`[data-format=${format}].done`).waitFor();
    p.act = label => p.locator('.desk-note button', { hasText: label }).click();
    p.fits = async () => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    // The parts of a saved archive or Office file: one of them as text, or all their names.
    p.inside = ({ bytes }, part) => p.evaluate(async ([bytes, part]) => {
      const zip = await (await PS.lib.jszip()).loadAsync(new Uint8Array(bytes));
      return part ? zip.file(part).async('string') : Object.keys(zip.files);
    }, [[...bytes], part]);
    // The tool that opened, and the files it was given.
    p.tool = async hash => {
      await p.waitForFunction(hash => location.hash === hash, hash);
      await p.locator('.fi-name').first().waitFor();
      return p.locator('.fi-name').allInnerTexts();
    };
    return p;
  }
  // The name of a saved file and its bytes. Reading a page takes a while on a busy computer.
  async function last(p, count) {
    for (let i = 0; i < 400 && p.saved.length < count; i++) await p.waitForTimeout(50);
    assert.equal(p.saved.length, count);
    const download = p.saved.at(-1);
    return { name: download.suggestedFilename(), bytes: await readFile(await download.path()) };
  }

  const report = ['report.pdf', ['First page', [['Item', 'Price'], ['Pencil', '1200']], 'Last page']];

  async function oneFile() {
    const p = await open();
    await p.drop([report]);
    await p.locator('.desk h1').waitFor();
    assert.equal(await p.locator('.desk h1').innerText(), 'report.pdf');
    assert.equal(await p.locator('.desk-work h2').innerText(), 'PDF 작업');
    assert.equal(await p.locator('.desk-tasks button').count(), 7);
    assert.equal(await p.locator('.desk-format').count(), 8);
    assert.equal(await p.locator('.desk-lists button').count(), 14);
    assert.ok(await p.locator('.catalog').isHidden(), 'one page, without the list of every tool below it');
    await p.locator('.desk-page canvas').waitFor();
    assert.match(await p.locator('.desk-facts').innerText(), /^3쪽 · /);

    let count = 0;
    const save = async format => {
      await p.click(`[data-format=${format}]`);
      await p.done(format);
      return last(p, ++count);
    };
    const word = await save('docx');
    assert.equal(word.name, 'report.docx');
    assert.match(await p.inside(word, 'word/document.xml'), /First page.*<w:tbl>.*Item.*Price.*Pencil.*1200.*<\/w:tbl>.*Last page/s);
    const sheet = await save('xlsx');
    assert.equal(sheet.name, 'report.xlsx');
    assert.match(await p.inside(sheet, 'xl/worksheets/sheet2.xml'), /1200/);
    assert.match((await save('txt')).bytes.toString(), /First page\s+Item\tPrice\s+Pencil\t1200\s+Last page/);
    assert.equal((await save('hwpx')).bytes.subarray(0, 2).toString(), 'PK');
    const slides = await save('pptx');
    assert.equal((await p.inside(slides)).filter(name => /slides\/slide\d+\.xml$/.test(name)).length, 3);
    await p.click('[aria-controls=desk-more]');
    const book = await save('epub');
    assert.equal(book.name, 'report.epub');
    assert.match(await p.inside(book, 'c0.xhtml'), /<td><p>Item<\/p><\/td>/);
    const pictures = await save('jpg');
    assert.equal(pictures.name, 'report_JPG.zip');
    assert.deepEqual((await p.inside(pictures)).sort(), ['report_1.jpg', 'report_2.jpg', 'report_3.jpg']);

    await p.click('.desk-set');
    await p.fill('.desk-options input[type=text]', '3');
    assert.equal((await save('txt')).bytes.toString().trim(), 'Last page');

    await p.locator('.desk-lists button', { hasText: '쪽 번호' }).click();
    assert.deepEqual(await p.tool('#/page-numbers'), ['report.pdf']);
    console.log('One document: tasks, lists, eight formats and a page range passed');
  }

  async function line() {
    const p = await open();
    await p.drop([['line.pdf', [{ line: ['2027', '학년도'] }]]]);
    await p.locator('.desk-page canvas').waitFor();
    await p.click('[data-format=pptx]');
    await p.done('pptx');
    const boxes = (await p.inside(await last(p, 1), 'ppt/slides/slide1.xml')).split('<p:sp>').slice(1).map(box => {
      const [x, y, w, h] = box.match(/<a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"/).slice(1).map(value => value / 12700);
      return { text: box.match(/<a:t>([^<]*)/)[1], font: box.match(/<a:latin typeface="([^"]*)/)[1], isBold: / b="1"/.test(box),
        size: box.match(/ sz="(\d+)/)[1] / 100, space: box.match(/ spc="(-?\d+)/)[1] / 100, isCentred: / anchor="ctr"/.test(box), x, w, middle: y + h / 2 };
    });
    // In two fonts the digits and the letters would stand on two heights.
    assert.deepEqual(boxes.map(({ text, font, isBold, size }) => [text, font, isBold, size]), [['2027', 'Malgun Gothic', true, 20], ['학년도', 'Malgun Gothic', false, 20]]);
    // Every letter stands where it stood on the page, though it is wider or narrower there: in points, where the first one
    // begins, from one to the next, and its width on the page and on the slide.
    for (const [{ text, x, w, space, middle, isCentred }, [start, step, before, now]] of [[boxes[0], [60, 10.12, 11.12, 11.12]], [boxes[1], [100.48, 19, 20, 18.4]]]) {
      for (let i = 0; i < text.length; i++) {
        const [was, is] = [start + i * step + before / 2, x + i * (now + space) + now / 2];
        assert.ok(Math.abs(was - is) < .6, `letter ${i} of ${text} at ${is}, not ${was}`);
      }
      assert.ok(Math.abs(w - text.length * now - (text.length - 1) * space) < .1, 'the box is as wide as its text');
      // PowerPoint and LibreOffice put the baseline this far below the middle of a line.
      assert.ok(isCentred && Math.abs(middle + .43 * 20 - (842 - 742)) < .2, `middle ${middle}`);
    }
    console.log('PowerPoint: the pieces of a line keep the places and the weight of their letters passed');
  }

  async function bullets() {
    const p = await open();
    await p.drop([['list.pdf', [{ list: ['First point', 'Second point'] }]]]);
    await p.locator('.desk-page canvas').waitFor();
    const save = async (format, count, part) => {
      await p.click(`[data-format=${format}]`);
      await p.done(format);
      return p.inside(await last(p, count), part);
    };
    const words = xml => xml.replace(/<\/\w+:p>/g, '|').replace(/<[^>]*>/g, '');
    assert.match(words(await save('docx', 1, 'word/document.xml')), /^• First point\|• Second point\|/);
    assert.match(words(await save('pptx', 2, 'ppt/slides/slide1.xml')), /•\|First point\|•\|Second point/);
    const hangul = await save('hwpx', 3, 'Contents/section0.xml');
    assert.match(words(hangul), /•\s*First point\|•\s*Second point/);
    // Nor may the bullet stay in the symbol font, which has no letter for it.
    assert.doesNotMatch(await p.inside(await last(p, 3), 'Contents/header.xml'), /face="Symbol/);
    console.log('Bullets of a symbol font: ordinary characters in Word, PowerPoint and Hangul passed');
  }

  // A text that fills its cell needs all of the room. The other cells keep a margin, so that no letter lies on a line.
  async function cells() {
    const p = await open();
    await p.drop([['cells.pdf', [[['Item', 'Price'], ['Twenty sheets of paper', '1200']]]]]);
    await p.locator('.desk-page canvas').waitFor();
    await p.click('[data-format=docx]');
    await p.done('docx');
    const xml = await p.inside(await last(p, 1), 'word/document.xml');
    const margins = [...xml.matchAll(/<w:tc>.*?<\/w:tc>/gs)].map(([cell]) => [cell.replace(/<[^>]*>/g, ''), Number(cell.match(/<w:tcMar><w:left [^>]*w:w="(\d+)"/)[1])]);
    assert.deepEqual(margins.map(([text]) => text), ['Item', 'Price', 'Twenty sheets of paper', '1200']);
    assert.deepEqual(margins.map(([, left]) => left < 30), [false, false, true, false], JSON.stringify(margins));
    console.log('Cells: one that is full does not take the margins of the others passed');
  }

  async function printed() {
    const p = await open();
    await p.drop([['printed.pdf', [{ printed: ['Bring a warm coat', 'and some water'] }]]]);
    await p.locator('.desk-page canvas').waitFor();
    const save = async (format, count) => {
      await p.click(`[data-format=${format}]`);
      await p.done(format);
      return last(p, count);
    };
    const words = xml => xml.replace(/<\/\w+:p>/g, '|').replace(/<[^>]*>/g, '');
    assert.match(words(await p.inside(await save('docx', 1), 'word/document.xml')), /^Bring a warm coat/);
    assert.match((await save('txt', 2)).bytes.toString(), /^Bring a warm coat\s+and some water/);
    // PowerPoint calls a file damaged for a single control character.
    const notes = await p.inside(await save('pptx', 3), 'ppt/notesSlides/notesSlide1.xml');
    assert.ok(await p.evaluate(xml => !new DOMParser().parseFromString(xml, 'application/xml').querySelector('parsererror'), notes), 'the notes can be read');
    assert.match(words(notes), /Bring a warm coat/);
    // The engine would put every letter into a box of its own.
    assert.match(words(await p.inside(await save('hwpx', 4), 'Contents/section0.xml')), /Bring a warm coat/);
    console.log('A page printed by a browser: the spaces stay, and every file can be read passed');
  }

  async function seals() {
    const p = await open();
    await p.drop([['contract.pdf', [{ sealed: 'Signed by the head of the office (seal)' }]]]);
    await p.locator('.desk-page canvas').waitFor();
    await p.click('[data-format=docx]');
    await p.done('docx');
    const xml = await p.inside(await last(p, 1), 'word/document.xml'), sizes = [...xml.matchAll(/<wp:extent cx="(\d+)"/g)].map(([, cx]) => Math.round(cx / 12700));
    assert.deepEqual(sizes, [32], 'the seal is there, and the sign only once, as a letter');
    assert.match(xml, /Signed by the head.*O.*A sign before the text/s);
    console.log('A seal on a name stays in Word, and a sign does not come twice passed');
  }

  async function refused() {
    const p = await open();
    // The engine turns down a whole document for a cropped page, for a stamp across its edge, for the outline, and for
    // the long table.
    await p.drop([['notice.pdf', ['First page', { outlined: 'A bold heading, which Hangul draws with an outline' }, { scan: 'Third page', hidden: 'Third page' }]]]);
    await p.locator('.desk-page canvas').waitFor();
    await p.click('[data-format=hwpx]');
    await p.done('hwpx');
    const saved = await last(p, 1), section = i => p.inside(saved, `Contents/section${i}.xml`), text = async i => (await section(i)).replace(/<[^>]*>/g, '');
    assert.match(await text(0), /First page/);
    // Of the stamp one sees the first letters only. The page stays text, and the rest of the stamp is not in the file.
    const notice = await text(1);
    for (const part of ['A bold heading', 'Sta']) assert.ok(notice.includes(part), part);
    for (const name of (await p.inside(saved)).filter(name => /\.(xml|txt)$/.test(name))) assert.doesNotMatch((await p.inside(saved, name)).replace(/<[^>]*>/g, ''), /Stam|2026/, name);
    assert.match(await section(1), /<hp:pagePr [^>]*width="55500" height="80200"/);
    // Letters that lie unseen over a scan do not reach Hangul. The picture does.
    assert.equal((await text(2)).trim(), '');
    assert.match(await p.line(), /3쪽은 글자가 없어 그림으로 넣었습니다\./);
    // In PowerPoint the letters can be edited. The stamp and the sign, which no other font has, stay in the picture.
    await p.click('[data-format=pptx]');
    await p.done('pptx');
    const slide = await p.inside(await last(p, 2), 'ppt/slides/slide2.xml');
    for (const part of ['A bold heading', 'AAAA']) assert.ok(slide.includes(`<a:t>${part}`), part);
    assert.doesNotMatch(slide, /Stamp|\uE123/);
    console.log('What the Hangul engine refuses is put right first, and a page that comes as a picture is named passed');
  }

  async function scans() {
    const p = await open();
    await p.drop([['scan.pdf', [{ scan: 'Scanned letter' }]]]);
    await p.locator('.desk-page canvas').waitFor();
    // Text cannot be made of a scan. The same line offers to read it.
    await p.click('[data-format=txt]');
    await p.locator('.desk-note.warn').waitFor();
    assert.match(await p.line(), /글자가 없는 스캔 문서입니다/);
    assert.equal(p.saved.length, 0);
    await p.act('글자 읽고 바꾸기');
    await p.done('txt');
    assert.equal((await last(p, 1)).bytes.toString().trim(), 'SCANNED LETTER');
    // Later formats use what was read, without reading the page again.
    await p.click('[data-format=docx]');
    await p.done('docx');
    assert.match(await p.inside(await last(p, 2), 'word/document.xml'), /SCANNED LETTER/);
    assert.equal(await p.evaluate(() => window.pagesRead), 1);

    await p.goto(url + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    p.saved.length = 0;
    await p.drop([['mixed.pdf', ['Typed page', { scan: 'Scanned letter' }]]]);
    await p.click('[data-format=docx]');
    await p.done('docx');
    assert.match(await p.line(), /2쪽은 글자가 없어 그림으로 넣었습니다/);
    await p.click('[data-format=txt]');
    await p.done('txt');
    assert.match(await p.line(), /2쪽은 글자가 없어 빠졌습니다/);
    assert.doesNotMatch((await last(p, 2)).bytes.toString(), /SCANNED/);
    await p.act('글자 읽고 바꾸기');
    await p.locator('.desk-note.saved').waitFor();
    assert.match((await last(p, 3)).bytes.toString(), /Typed page\s+SCANNED LETTER/);

    // Most letters of a page that is hard to read are wrong. Word shows the page instead.
    await p.goto(url + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    p.saved.length = 0;
    await p.evaluate(() => { window.sure = [95, 60]; });
    await p.drop([['blurred.pdf', [{ scan: 'Scanned letter' }, { scan: 'Blurred letter' }]]]);
    await p.locator('.desk-page canvas').waitFor();
    await p.click('[data-format=docx]');
    await p.act('글자 읽고 바꾸기');
    await p.done('docx');
    const read = await p.inside(await last(p, 1), 'word/document.xml');
    assert.deepEqual([read.match(/SCANNED LETTER/g).length, read.match(/<w:drawing>/g).length], [1, 1]);
    assert.match(await p.line(), /2쪽은 글자를 제대로 읽지 못해 그림으로 넣었습니다/);
    // Hangul keeps every page as it looks and does not read any.
    await p.click('[data-format=hwpx]');
    await p.done('hwpx');
    assert.match(await p.line(), /1-2쪽은 글자가 없어 그림으로 넣었습니다/);

    // Stopping ends the engine within a page and saves nothing. The next format starts right away.
    await p.goto(url + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    p.saved.length = 0;
    await p.evaluate(() => { window.longPage = true; });
    await p.drop([['long.pdf', [{ scan: 'Scanned letter' }]]]);
    await p.locator('.desk-page canvas').waitFor();
    await p.click('[data-format=txt]');
    await p.act('글자 읽고 바꾸기');
    await p.waitForFunction(() => window.pagesRead === 1);
    await p.act('취소');
    assert.match(await p.line(), /누르면 바로 바꿔서 저장합니다/);
    assert.equal(await p.locator('.desk .run').count(), 0);
    assert.ok(await p.evaluate(() => window.engineEnded));
    await p.click('[data-format=jpg]');
    await p.done('jpg');
    assert.equal((await last(p, 1)).name, 'long.jpg');
    await p.evaluate(() => { window.longPage = false; });
    await p.click('[data-format=txt]');
    await p.done('txt');
    assert.equal((await last(p, 2)).bytes.toString().trim(), 'SCANNED LETTER');
    console.log('Scans: the reason, reading the text once, mixed documents and stopping passed');
  }

  async function marked() {
    const p = await open();
    // The app that made a scan, or a page number, leaves a line of text on it. What one reads there is a picture all the same.
    const mark = 'Made with a scanner app', blocked = async format => {
      await p.click(`[data-format=${format}]`);
      await p.locator('.desk-note.warn').waitFor();
      assert.match(await p.line(), /글자 일부가 그림으로 들어 있는 PDF입니다/, format);
    };
    await p.drop([['marked.pdf', [{ scan: 'Scanned letter', mark }]]]);
    await p.locator('.desk-page canvas').waitFor();
    await p.click('[aria-controls=desk-more]');
    for (const format of ['txt', 'xlsx', 'epub']) await blocked(format);
    assert.equal(p.saved.length, 0, 'no file that holds the mark alone');
    let count = 0;
    for (const format of ['docx', 'hwpx', 'pptx']) {
      await p.click(`[data-format=${format}]`);
      await p.done(format);
      assert.match(await p.line(), /1쪽은 글자 일부가 그림이라 쪽 전체를 그림으로 넣었습니다/, format);
      await last(p, ++count);
    }
    // Reading adds the letters of the picture to the text that was there.
    await blocked('txt');
    await p.act('글자 읽고 바꾸기');
    await p.done('txt');
    assert.match((await last(p, ++count)).bytes.toString(), /^SCANNED LETTER\s+Made with a scanner app\s*$/);
    for (const [format, part] of [['docx', 'word/document.xml'], ['xlsx', 'xl/worksheets/sheet1.xml'], ['pptx', 'ppt/slides/slide1.xml'], ['epub', 'c0.xhtml']]) {
      await p.click(`[data-format=${format}]`);
      await p.done(format);
      const file = await last(p, ++count), names = await p.inside(file);
      const text = (await p.inside(file, part)) + (names.includes('xl/sharedStrings.xml') ? await p.inside(file, 'xl/sharedStrings.xml') : '');
      const words = text.replace(/<[^>]*>/g, ' ');
      // For PowerPoint the engine reads the page with all that is on it, and this one knows two words only.
      for (const word of ['SCANNED', 'LETTER', ...format === 'pptx' ? [] : ['scanner']]) assert.equal(words.split(word).length, 2, `${word} once in ${format}`);
    }

    // Among other pages nothing is lost without a word. Text on a picture without letters is all there is.
    await p.goto(url + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    p.saved.length = 0;
    await p.drop([['mixed.pdf', ['Typed page', { scan: 'Scanned letter', mark }, { scan: ' ', mark }]]]);
    await p.locator('.desk-page canvas').waitFor();
    await p.click('[data-format=txt]');
    await p.done('txt');
    assert.match(await p.line(), /(?<![\d-])2쪽은 글자 일부가 그림이라 빠졌습니다/);
    assert.deepEqual((await last(p, 1)).bytes.toString().trim().split(/\s*\n\s*/), ['Typed page', mark, mark]);
    // The page of a tool has a note instead. Word without the pictures of a page gets such a page as a picture.
    const [word, ...notes] = await p.evaluate(async () => {
      const files = [...window.dropped.files], run = async (id, opts) => (await import(`./js/tools/${id}.js`)).default.run({ files, opts: { pages: '', ...opts }, progress() {} });
      const { blob } = await run('pdf-to-docx', { mode: 'text' }), xml = await (await (await PS.lib.jszip()).loadAsync(blob)).file('word/document.xml').async('string');
      return [[/Typed page/, /scanner/, /<w:drawing>/].map(part => xml.split(part).length - 1),
        (await run('pdf-to-text', {})).note, (await run('pdf-to-xlsx', { sheets: 'page', format: 'xlsx', rules: true })).note, (await run('ebook-create', { title: '', language: 'ko' })).note];
    });
    assert.deepEqual(word, [1, 1, 1]);
    for (const note of notes) assert.match(note, /그림 속 글자가 빠진 쪽: 2쪽$/);
    console.log('Scans with a line of text on them: refused, kept as pictures or read, and never taken for that line alone passed');
  }

  async function typed() {
    const p = await open();
    await p.drop([['form.pdf', [{ typed: [['name', 'SHOWN-VALUE', 700], ['password', 'SECRET-VALUE', 640], ['below', 'CROPPED-VALUE', 120]] }]]]);
    await p.locator('.desk-page canvas').waitFor();
    let count = 0;
    for (const format of ['txt', 'docx', 'hwpx', 'xlsx', 'pptx']) {
      await p.click(`[data-format=${format}]`);
      await p.done(format);
      const file = await last(p, ++count);
      const parts = format === 'txt' ? [file.bytes.toString()] : await Promise.all((await p.inside(file)).filter(name => name.endsWith('.xml')).map(name => p.inside(file, name)));
      const text = parts.join(' ').replace(/<[^>]*>/g, '');
      assert.match(text, /Application/, format);
      if (format !== 'pptx') assert.match(text, /SHOWN-VALUE/, format);
      assert.doesNotMatch(text, /SECRET-VALUE|CROPPED-VALUE/, format);
    }
    console.log('Forms: only what the page shows gets into the text passed');
  }

  async function numbers() {
    const p = await open();
    const numbers = [['Students in total', '515,900', 'this time'], ['Exam in', '2026', 'and later']];
    await p.drop([['printed.pdf', ['First page', { numbers }, { numbers, turned: true }]]]);
    await p.locator('.desk-page canvas').waitFor();
    // Without its numbers a text would be wrong, so nobody gets it unless the page is read.
    await p.click('[data-format=txt]');
    await p.done('txt');
    assert.match(await p.line(), /2-3쪽은 글자 일부가 그림이라 빠졌습니다/);
    assert.equal((await last(p, 1)).bytes.toString().trim(), 'First page');
    await p.click('[data-format=docx]');
    await p.done('docx');
    assert.match(await p.line(), /2-3쪽은 글자 일부가 그림이라 쪽 전체를 그림으로 넣었습니다/);
    assert.doesNotMatch(await p.inside(await last(p, 2), 'word/document.xml'), /Students/);
    // The words of the text stay as they are, and what was read only fills the gaps. A hollow box is no letter. A page
    // whose text lies on its side is read upright.
    await p.act('글자 읽고 바꾸기');
    await p.locator('.desk-note.saved').waitFor();
    const words = xml => xml.replace(/<\/\w+:p>/g, '|').replace(/<[^>]*>/g, '');
    assert.match(words(await p.inside(await last(p, 3), 'word/document.xml')), /^First page\|(□ Students in total 515,900 this time\|□ Exam in 2026 and later\|){2}$/);
    await p.click('[data-format=pptx]');
    await p.done('pptx');
    assert.match(words(await p.inside(await last(p, 4), 'ppt/slides/slide2.xml')), /^\s*Students\|in\|total\|515,900\|this\|time\|Exam\|in\|2026\|and\|later\|$/);
    assert.equal(await p.evaluate(() => window.pagesRead), 2, 'PowerPoint uses what was read for Word');

    // If only the title is text, the page would be nearly empty. The letters below it are not as large as the title.
    await p.goto(url + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    p.saved.length = 0;
    const subjects = ['Korean', 'French', 'Maths', 'Law', 'Art'].map(name => [name, '45 tasks', '100 marks']);
    await p.drop([['table.pdf', ['First page', { title: 'Questions by subject', numbers: subjects }]]]);
    await p.locator('.desk-page canvas').waitFor();
    await p.click('[data-format=docx]');
    await p.done('docx');
    assert.match(await p.line(), /2쪽은 글자 일부가 그림이라 쪽 전체를 그림으로 넣었습니다/);
    await p.act('글자 읽고 바꾸기');
    await p.locator('.desk-note.saved').waitFor();
    const table = await p.inside(await last(p, 2), 'word/document.xml');
    assert.equal(words(table), 'First page|Questions by subject|' + subjects.map(line => `□ ${line.join(' ')}|`).join(''));
    assert.deepEqual([...new Set(table.match(/(?<=<w:sz w:val=")\d+/g))].map(Number).filter(size => size > 28), [36]);
    console.log('Numbers printed as pictures: named, and put between the words of their lines by reading passed');
  }

  async function locked() {
    const p = await open();
    await p.drop([['locked.pdf', ['Secret page'], '1234']]);
    await p.locator('.desk-note.lock').waitFor();
    assert.match(await p.line(), /암호가 걸린 PDF입니다/);
    assert.equal(await p.locator('.desk-page canvas').count(), 0);
    await p.act('암호 입력');
    const answer = async (question, password) => {
      const field = p.getByRole('textbox', { name: question });
      await field.fill(password);
      await field.press('Enter');
    };
    await answer(/파일을 열려면/, 'wrong');
    await answer(/암호가 맞지 않습니다/, '1234');
    await p.locator('.desk-page canvas').waitFor();
    assert.match(await p.locator('.desk-facts').innerText(), /^1쪽 · /);
    await p.click('[data-format=txt]');
    await p.done('txt');
    assert.equal((await last(p, 1)).bytes.toString().trim(), 'Secret page');
    assert.equal(await p.locator('input[type=password]').count(), 0, 'the password is asked for once');
    console.log('Locked document: the reason, a wrong password and the first page passed');
  }

  async function severalFiles() {
    const p = await open();
    await p.drop([['a.pdf', ['First file']], ['broken.pdf', 0], ['b.pdf', ['Second file']]]);
    await p.locator('.desk-file').nth(2).waitFor();
    assert.equal(await p.locator('.desk h1').innerText(), '파일 3개');
    assert.equal(await p.locator('.desk-lists').count(), 0);
    assert.equal(await p.locator('[data-tool=share-check]').count(), 1);
    await p.click('[data-format=txt]');
    await p.done('txt');
    const zip = await last(p, 1);
    assert.equal(zip.name, 'a_TXT.zip');
    assert.deepEqual((await p.inside(zip)).sort(), ['a.txt', 'b.txt']);
    assert.match(await p.line(), /broken\.pdf — PDF가 손상되었거나 PDF 형식이 아닙니다/);
    await p.act('PDF 복구');
    assert.deepEqual(await p.tool('#/repair'), ['broken.pdf']);

    await p.goto(url + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    await p.drop([['a.pdf', ['First file']], ['b.pdf', ['Second file']]]);
    await p.locator('.desk-file').nth(1).waitFor();
    assert.equal(await p.locator('[data-tool=compare]').count(), 1);
    await p.click('[data-tool=workflow]');
    assert.deepEqual(await p.tool('#/workflow'), ['a.pdf', 'b.pdf']);
    assert.equal(await p.locator('.seg-b.on', { hasText: 'PDF 한 개로' }).count(), 1);
    assert.equal(await p.getByRole('spinbutton', { name: '최종 PDF 최대 용량' }).inputValue(), '5');
    console.log('Several documents: one ZIP, repairing the damaged one and merging within a limit passed');
  }

  async function narrow() {
    for (const [width, lang, saved] of [[390, 'ko', '저장됨'], [320, 'en', 'saved']]) {
      const p = await open({ viewport: { width, height: 740 }, isMobile: true, hasTouch: true }, '?dev&lang=' + lang);
      await p.drop([report]);
      await p.locator('.desk h1').waitFor();
      await p.fits();
      await p.tap('[data-format=txt]');
      await p.done('txt');
      assert.match(await p.line(), new RegExp(saved, 'i'));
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
      const p = await open({}, '?dev&lang=' + lang);
      await p.drop([report]);
      await p.locator('.desk h1').waitFor();
      for (const width of [1440, 1021, 820, 761, 390, 320]) {
        await p.setViewportSize({ width, height: 800 });
        await p.fits();
        assert.deepEqual(await p.evaluate(() => {
          const right = (node, range = document.createRange()) => (range.selectNodeContents(node), range.getBoundingClientRect().right);
          return [...document.querySelectorAll('.desk-lists button, .desk-copy > *, .desk-acts')]
            .filter(node => right(node) > node.closest('section > ul, .desk-tile, .desk-hero, .desk-side').getBoundingClientRect().right + 1)
            .map(node => node.innerText);
        }), [], `${lang} at ${width}: every name stays in its column`);
      }
    }));
    console.log('Other languages: names stay in their columns from PC to phone passed');
  }

  try {
    await Promise.all([oneFile(), line(), bullets(), cells(), printed(), seals(), refused(), scans(), marked(), typed(), numbers(), locked(), severalFiles(), narrow(), languages()]);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
