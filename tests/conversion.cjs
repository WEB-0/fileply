// Run with playwright-core and Chrome after starting the development server.
const { chromium } = require('playwright-core');
(async () => {
  const browser = await chromium.launch({ channel: process.argv[3] || 'chrome' });
  try {
    const page = await browser.newPage();
    page.on('console', (m) => console.log(m.text()));
    await page.goto((process.argv[2] || 'http://localhost:4173/') + '?dev&lang=ko');
    await page.waitForFunction(() => window.PS?.run);
    const checks = await page.evaluate(() => PS.checkAll());
    console.log('Tool metadata', checks);
    if (checks.bad.length) process.exitCode = 1; // Still exercise conversions and report both failures.
    await page.evaluate(async allowNoIce => {
      function ok(condition, label) {
        if (!condition) throw Error(label);
        console.log('✓', label);
      }
      const file = (o) => new File([o.blob], o.name, { type: o.blob.type });
      const triangle = new File(['v 0 0 0\nv 3 0 0\nv 0 3 0\nf 1 2 3\n'], 'p.obj');
      let model = triangle;
      for (const format of ['stl', 'ply', 'obj']) {
        const [out] = await PS.run('model-convert', [model], { format });
        ok(out.blob.size > 18 && out.note.includes('1'), model.name + ' → ' + out.name);
        model = file(out);
      }
      const dxf = [
        '0',
        'SECTION',
        '2',
        'ENTITIES',
        '0',
        'LINE',
        '8',
        '0',
        '10',
        '0',
        '20',
        '0',
        '11',
        '100',
        '21',
        '50',
        '0',
        'CIRCLE',
        '8',
        '0',
        '10',
        '50',
        '20',
        '25',
        '40',
        '12',
        '0',
        'ENDSEC',
        '0',
        'EOF',
        '',
      ];
      const dx = new File([dxf.join('\n')], 'drawing.dxf');
      const [drawing] = await PS.run('drawing-convert', [dx], { format: 'svg' });
      ok(drawing.text.includes('L1950') && drawing.text.split('M').length === 3, 'DXF → SVG');

      {
        const Pptx = await PS.lib.pptx();
        const ppt = new Pptx();
        const red = ppt.addSlide();
        red.background = { color: 'F00000' };
        red.addText('한글 수업', { x: 1, y: 1, w: 4, h: 1, fontSize: 34 });
        const blue = ppt.addSlide();
        blue.background = { color: '0000FF' };
        const tile = document.createElement('canvas');
        tile.width = tile.height = 50;
        tile.getContext('2d').fillStyle = 'lime';
        tile.getContext('2d').fillRect(0, 0, 50, 50);
        blue.addImage({ data: tile.toDataURL(), x: 0, y: 0, w: 1, h: 1 });
        const deck = new File([await ppt.write({ outputType: 'blob' })], '수업.pptx');
        const slides = await PS.run('slides-export', [deck], { format: 'png', pages: '2-1', width: 1280 });
        ok(slides.length === 2 && slides[0].name.endsWith('2.png'), 'reverse slides');
        const colors = [];
        for (const out of slides) {
          const im = await createImageBitmap(out.blob);
          const ctx = document.createElement('canvas').getContext('2d');
          ctx.drawImage(im, 0, 0);
          colors.push(...ctx.getImageData(3, 3, 1, 1).data, ...ctx.getImageData(269, 3, 1, 1).data);
          im.close();
        }
        ok(colors[1] > 210 && colors[6] > 210 && colors[8] > 210, 'slide colors & picture ' + colors.join());
        const slidePDF = await PS.run('slides-export', [deck]);
        ok((await PS.inspect(slidePDF))[0].pages === 2, 'two-slide PDF');
        const oneSlide = await PS.run('slides-export', [deck], { format: 'jpg', pages: '1' });
        ok(oneSlide.length === 1 && oneSlide[0].blob.type === 'image/jpeg', 'one JPEG');
        let rangeFailed = false;
        try {
          await PS.run('slides-export', [deck], { pages: '3' });
        } catch {
          rangeFailed = true;
        }
        ok(rangeFailed, 'reject out-of-range slide');
      }

      {
        const wav = new ArrayBuffer(32044),
          dv = new DataView(wav);
        for (const [i, s] of [
          [0, 'RIFF'],
          [8, 'WAVEfmt '],
          [36, 'data'],
        ])
          new Uint8Array(wav, i, s.length).set(new TextEncoder().encode(s));
        for (const [i, v] of [
          [4, 32036],
          [16, 16],
          [24, 16000],
          [28, 32000],
          [40, 32000],
        ])
          dv.setUint32(i, v, true);
        for (const [i, v] of [
          [20, 1],
          [22, 1],
          [32, 2],
          [34, 16],
        ])
          dv.setUint16(i, v, true);
        const silence = new File([wav], 'silence.wav');
        const media = async (input, format) => file((await PS.run('media-convert', [input], { format }))[0]);
        const mp3 = await media(silence, 'mp3');
        ok(mp3.size > 500 && (await media(mp3, 'wav')).size > 30000, 'WAV → MP3 → WAV');
      }

      {
        const { HwpDocument } = await PS.lib.rhwp();
        const hw = HwpDocument.createEmpty();
        hw.createBlankDocument();
        hw.insertText(0, 0, 0, '안내문 <b>안녕</b> & 수업');
        const docs = [new File([hw.exportHwp()], 'test.hwp'), new File([hw.exportHwpx()], 'test.hwpx')];
        hw.free();
        const Z = await PS.lib.jszip();
        const { convert, createJob } = await import('./js/tools/_batch.js');
        for (const doc of docs) {
          const [word] = await PS.run('hwp-batch', [doc], { output: 'docx' });
          const xml = await (await Z.loadAsync(word.blob)).file('word/document.xml').async('string');
          ok(xml.includes('안내문') && xml.includes('&lt;b&gt;'), doc.name + ' → DOCX');
          for (const target of ['md', 'html']) {
            const [o] = PS.files.normOutputs(await convert({ ...createJob(doc), target }, 150, () => {}));
            const markup = await o.blob.text();
            ok(markup.includes('안녕') && !markup.includes('<b>'), doc.name + ' → ' + target);
          }
        }
      }

      {
        const pdf = await PS.sample.pdf(3);
        const image = await PS.sample.image(320, 160);
        const planned = await PS.run('workflow', [pdf, image], { per: 2 });
        const [info] = await PS.inspect(planned);
        ok(info.pages === 2 && info.text1.includes('1'), 'combined + 2-up + page numbers + compress');
        const [deck] = await PS.run('workflow', [pdf], { per: 2, format: 'pptx', gray: true });
        const pages = await PS.run('workflow', [file(deck), image], {
          format: 'jpg',
          number: false,
          compress: false,
        });
        ok(pages.length === 3 && (await createImageBitmap(pages[1].blob)).width > 300, 'PPTX + photo → JPG');
      }

      {
        let font = new File([await (await fetch('./assets/studio-headings.woff2')).blob()], 'Heading.woff2');
        for (const format of ['native', 'woff', 'woff2', 'native']) {
          const [out] = await PS.run('font-convert', [font], { format });
          const face = await new FontFace('Header', await out.blob.arrayBuffer()).load();
          ok(face.status === 'loaded', font.name + ' → ' + out.name);
          font = file(out);
        }
      }

      {
        const txt = new File(['과학 <수업> & 오늘'], '1장.txt'),
          end = new File(['다음 시간'], '2장.txt');
        const [book] = await PS.run('ebook-create', [txt, end], { title: '실험 & 관찰' });
        const arr = new Uint8Array(await book.blob.arrayBuffer());
        ok(
          !arr[8] && new TextDecoder().decode(arr.slice(30, 58)) === 'mimetypeapplication/epub+zip',
          'EPUB mimetype stored first',
        );
        const [plain] = await PS.run('ebook-export', [file(book)], { format: 'txt' });
        ok(
          plain.text.includes('과학 <수업> & 오늘') &&
            plain.text.indexOf('다음 시간') > plain.text.indexOf('과학'),
          'EPUB spine order and literal text',
        );
        const [word] = await PS.run('ebook-export', [file(book)], { format: 'docx' });
        const [again] = await PS.run('ebook-create', [file(word), await PS.sample.pdf(1)]);
        const [html] = await PS.run('ebook-export', [file(again)], { format: 'html' });
        ok(html.text.includes('다음 시간') && html.text.includes('Page 1'), 'DOCX and PDF → EPUB → HTML');
        const Zip = await PS.lib.jszip();
        const protectedBook = await Zip.loadAsync(book.blob);
        protectedBook.file('META-INF/encryption.xml', '<encryption/>');
        let rejected = false;
        try {
          await PS.run('ebook-export', [
            new File([await protectedBook.generateAsync({ type: 'blob' })], 'locked.epub'),
          ]);
        } catch {
          rejected = true;
        }
        ok(rejected, 'skip protected book');
      }

      {
        const { extraImages } = await import('./js/core/files.js');
        const { convert, createJob, original } = await import('./js/tools/_batch.js');
        const input = await PS.sample.image(122, 89, { type: 'image/png' });
        for (const format of extraImages) {
          const [out] = await PS.run('image-convert', [input], { format });
          const src = file(out);
          ok(out.blob.size > 32 && original(src, format), out.name);
          const [png] = PS.files.normOutputs(await convert({ ...createJob(src), target: 'png' }, 150, () => {}));
          const bm = await createImageBitmap(png.blob);
          ok(bm.width === 122 && bm.height === 89, format + ' → PNG');
          bm.close();
        }
      }

      {
        const docs = [new File(['one'], '과제.txt'), new File(['two'], '과제.txt')];
        for (const format of ['7z', 'zip', 'tar']) {
          const [packed] = await PS.run('archive-create', docs, { format });
          const outputs = await PS.run('archive-open', [file(packed)]);
          const content = await Promise.all(outputs.map((o) => o.blob.text()));
          ok(
            content.sort().join(',') === 'one,two' && outputs.some((o) => o.name === '과제 (2).txt'),
            format + ' round trip',
          );
        }
        const Zip = await PS.lib.jszip();
        const original = new Zip();
        original.file('a/file.txt', 'first');
        original.file('b/file.txt', 'second');
        const input = new File([await original.generateAsync({ type: 'blob' })], 'folder.zip');
        const [repacked] = await PS.run('archive-open', [input], { format: '7z' });
        const [back] = await PS.run('archive-open', [file(repacked)], { format: 'zip' });
        const z = await Zip.loadAsync(back.blob);
        ok(
          (await z.file('a/file.txt').async('string')) === 'first' && z.file('b/file.txt'),
          'ZIP → 7Z → ZIP paths',
        );
        let refused = false;
        try {
          await PS.run('archive-create', Array(1001).fill(docs[0]));
        } catch (e) {
          refused = e.name === 'UserError';
        }
        ok(refused, 'entry limit');
      }

      {
        const obj = new File(['v 0 0 0\nv 10 0 0\nv 0 10 0\nf 1 2 3\n'], 'face.obj');
        async function cycle(model, count) {
          for (const format of ['glb', '3mf', 'stl']) {
            const [out] = await PS.run('model-convert', [model], { format });
            model = file(out);
            ok(out.note.startsWith(String(count)), model.name + ' triangles');
          }
          const d = new DataView(await model.arrayBuffer());
          const coords = [];
          for (let i = 0; i < count; i++)
            for (let k = 0; k < 9; k++) coords.push(d.getFloat32(96 + i * 50 + k * 4, true));
          const spans = [0, 1, 2]
            .map((i) => coords.filter((_, j) => j % 3 === i))
            .map((v) => Math.max(...v) - Math.min(...v));
          console.log('bounds', spans.join(' / '));
          ok(
            spans.every((v, i) => Math.abs(v - (count === 1 && i === 2 ? 0 : 10)) < 0.001),
            '10 mm round trip',
          );
        }
        await cycle(obj, 1);
      }

      {
        const { HwpDocument } = await PS.lib.rhwp();
        const hw = HwpDocument.createEmpty();
        hw.createBlankDocument();
        hw.createTable(0, 0, 0, 2, 2);
        hw.insertTextInCell(0, 0, 2, 0, 0, 0, '금요일');
        const img = await PS.sample.image(120, 60);
        hw.insertPicture(
          0,
          0,
          0,
          '[]',
          new Uint8Array(await img.arrayBuffer()),
          9000,
          4500,
          120,
          60,
          'png',
          'sample',
        );
        for (const doc of [new File([hw.exportHwp()], 'grid.hwp'), new File([hw.exportHwpx()], 'grid.hwpx')]) {
          for (const output of ['docx', 'word-image']) {
            const [result] = await PS.run('hwp-batch', [doc], { output });
            const zip = await (await PS.lib.jszip()).loadAsync(result.blob),
              xml = await zip.file('word/document.xml').async('string');
            ok(
              xml.includes('w:drawing') &&
                (output === 'word-image' || (xml.includes('<w:tbl>') && xml.includes('금요일'))),
              doc.name + ' ' + output,
            );
          }
        }
        hw.free();
      }

      {
        const c = document.createElement('canvas');
        c.width = 200;
        c.height = 122;
        const stream = c.captureStream(15),
          rec = new MediaRecorder(stream, { mimeType: 'video/webm' });
        const clips = [];
        rec.ondataavailable = (e) => clips.push(e.data);
        const done = new Promise((r) => (rec.onstop = r));
        rec.start();
        for (let i = 0; i < 10; i++) {
          c.getContext('2d').fillStyle = i % 2 ? 'red' : 'blue';
          c.getContext('2d').fillRect(0, 0, 200, 122);
          await new Promise((r) => setTimeout(r, 75));
        }
        rec.stop();
        await done;
        const v = new File(clips, 'clip.webm');
        const [edited] = await PS.run('video-edit', [v], { caption: '서울', mask: true, codec: 'vp8', fps: 30 });
        ok(edited.blob.size > 300, 'caption and mask');
        const pieces = await PS.run('video-edit', [v], { split: true, seconds: 0.4 });
        ok(pieces.length >= 2 && pieces.every((p) => p.blob.size > 300), 'split MP4');
      }

      {
        const { DxfWriter, point3d } = await import(
          'https://cdn.jsdelivr.net/npm/@tarikjabiri/dxf@2.10.1/lib/index.mjs'
        );
        const writer = new DxfWriter();
        writer.addLine(point3d(0, 0, 0), point3d(100, 50, 0));
        writer.addCircle(point3d(50, 25, 0), 12);
        const dx = new File([writer.stringify()], 'drawing.dxf');
        const [dwg] = await PS.run('drawing-convert', [dx], { format: 'dwg' });
        ok((await dwg.blob.slice(0, 6).text()) === 'AC1015', 'DWG R2000 header');
        const [back] = await PS.run('dwg-convert', [file(dwg)], { format: 'dxf' });
        const text = await back.blob.text();
        ok(text.includes('LINE') && text.includes('CIRCLE'), 'DXF → DWG → DXF retains entities');
      }

      {
        const { loadScript } = await import('./js/core/libs.js');
        await loadScript('https://cdn.jsdelivr.net/npm/ag-psd@34.4.1/dist/bundle.js');
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 16;
        canvas.getContext('2d').fillRect(0, 0, 16, 16);
        const data = window.agPsd.writePsd({
          width: 32,
          height: 32,
          children: [
            { name: '1', canvas },
            { name: '둘', canvas, left: 4, top: 6, opacity: 0.6 },
          ],
        });
        const [ora] = await PS.run('psd-layers', [new File([data], 'test.psd')]);
        const z = await (await PS.lib.jszip()).loadAsync(ora.blob);
        ok(
          (await z.file('stack.xml').async('string')).includes('x="4" y="6"') && z.file('data/0002.png'),
          'PSD → ORA layers',
        );
        const frame = (i) => [33, 249, 4, 0, 12, 0, 0, 0, 44, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 68 + i * 8, 1, 0];
        let gif = new File(
          [
            new Uint8Array([
              71,
              73,
              70,
              56,
              57,
              97,
              1,
              0,
              1,
              0,
              128,
              0,
              0,
              255,
              0,
              0,
              0,
              0,
              255,
              ...frame(0),
              ...frame(1),
              59,
            ]),
          ],
          'test.gif',
          { type: 'image/gif' },
        );
        for (const format of ['webp', 'gif']) {
          const [o] = await PS.run('image-convert', [gif], { format });
          gif = file(o);
          const d = new ImageDecoder({ data: await gif.arrayBuffer(), type: gif.type });
          await d.tracks.ready;
          const { image } = await d.decode({ frameIndex: 0 });
          ok(image.duration === 120000, format + ' 120ms');
          image.close();
          ok(d.tracks.selectedTrack.frameCount === 2, '2 frames → ' + format);
          d.close();
        }
      }

      {
        const fb = new File(
          ['<FictionBook><body><section><p>과학 &amp; 그림</p></section></body></FictionBook>'],
          'test.fb2',
        );
        const [epub] = await PS.run('ebook-export', [fb], { format: 'epub' });
        const [back] = await PS.run('ebook-export', [file(epub)], { format: 'fb2' });
        ok(back.text.includes('과학 &amp; 그림'), 'FB2 → EPUB → FB2');
        const Z = await PS.lib.jszip(),
          z = new Z();
        z.file('10.png', await PS.sample.image(30, 40));
        z.file('2.png', await PS.sample.image(60, 80));
        const cbz = new File([await z.generateAsync({ type: 'blob' })], 'comic.cbz');
        const pages = await PS.run('comic-book', [cbz], { format: 'images' });
        ok((await createImageBitmap(pages[0].blob)).width === 60, 'CBZ numeric order');
        const pdf = await PS.run('comic-book', [cbz], { format: 'pdf' });
        ok((await PS.inspect(pdf))[0].pages === 2, 'CBZ to PDF');
        const body = new TextEncoder().encode('<html><body><p>simple text</p></body></html>');
        const out = new Uint8Array(392 + body.length),
          v = new DataView(out.buffer);
        out.set(new TextEncoder().encode('BOOKMOBI'), 60);
        out.set(new TextEncoder().encode('MOBI'), 112);
        out.set(new TextEncoder().encode('Book'), 368);
        for (const [i, n] of [
          [76, 2],
          [96, 1],
          [104, 1],
          [106, 4096],
        ])
          v.setUint16(i, n);
        for (const [i, n] of [
          [78, 96],
          [86, 392],
          [100, body.length],
          [116, 232],
          [120, 2],
          [124, 65001],
          [128, 1],
          [132, 6],
          [180, 272],
          [184, 4],
          [204, 0xffffffff],
          [208, 0xffffffff],
          [224, 0xffffffff],
          [228, 0xffffffff],
          [240, 64],
          [348, 12],
          [244, 0xffffffff],
          [340, 0xffffffff],
        ])
          v.setUint32(i, n);
        out.set(new TextEncoder().encode('EXTH'), 344);
        out.set(body, 392);
        const [r] = await PS.run('ebook-export', [new File([out], 'simple.mobi')], { format: 'txt' });
        ok(r.text.includes('simple text'), 'MOBI 6 text');
      }

      {
        const pdf = await PS.sample.pdf(3);
        const [res] = await PS.run('pdf-ask', [pdf], { question: 'Page 2' });
        ok(res.text.split('\n')[0].includes('Page 2'), 'page 2 cited first');
        const { subtitles } = await import('./js/tools/subtitles.js');
        ok(
          subtitles([{ text: '테스트', timestamp: [0.9998, null] }], 2, false).includes(
            '00:00:01,000 --> 00:00:02,000',
          ),
          'SRT rounding',
        );
      }

      {
        const wav = new ArrayBuffer(32044),
          dv = new DataView(wav);
        for (const [i, s] of [
          [0, 'RIFF'],
          [8, 'WAVEfmt '],
          [36, 'data'],
        ])
          new Uint8Array(wav, i, s.length).set(new TextEncoder().encode(s));
        for (const [i, v] of [
          [4, 32036],
          [16, 16],
          [24, 16000],
          [28, 32000],
          [40, 32000],
        ])
          dv.setUint32(i, v, true);
        for (const [i, v] of [
          [20, 1],
          [22, 1],
          [32, 2],
          [34, 16],
        ])
          dv.setUint16(i, v, true);
        const silence = new File([wav], 'silence.wav');
        for (let i = 0; i < 16000; i++)
          dv.setInt16(44 + i * 2, i > 3900 && i < 11200 ? 0 : Math.sin(i * 0.1) * 8000, true);
        const input = new File([wav], 'voice.wav');
        const [out] = await PS.run('audio-edit', [input], { silence: true, equalize: true, band250: 3, gain: 80 });
        ok(out.blob.size < 27000 && out.blob.size > 8000, 'remove middle silence');
      }

      {
        const { default: recorder } = await import('./js/tools/screen-record.js');
        const root = document.createElement('div');
        document.body.append(root);
        const c = document.createElement('canvas'),
          stream = c.captureStream(20);
        const devices = navigator.mediaDevices;
        const previous = Object.getOwnPropertyDescriptor(devices, 'getDisplayMedia');
        Object.defineProperty(devices, 'getDisplayMedia', { value: async () => stream, configurable: true });
        let close;
        try {
          recorder.mount(root, { onCleanup: (f) => (close = f) });
          const get = (pattern) => [...root.querySelectorAll('button')].find((b) => pattern.test(b.textContent));
          get(/화면 선택|Choose screen/).click();
          const paint = async () => {
            c.getContext('2d').fillRect(0, 0, 100, 100);
            await new Promise((r) => setTimeout(r, 110));
          };
          for (let i = 0; i < 8 && get(/녹화 시작|Record/).disabled; i++) await paint();
          get(/녹화 시작|Record/).click();
          await paint();
          await paint();
          get(/공유·녹화 종료|Stop sharing/).click();
          await paint();
          ok(
            get(/녹화 저장|Save recording/) && stream.getTracks()[0].readyState === 'ended',
            'screen recording from simulated stream',
          );
        } finally {
          close?.();
          root.remove();
          if (previous) Object.defineProperty(devices, 'getDisplayMedia', previous);
          else delete devices.getDisplayMedia;
        }
        const { default: player } = await import('./js/tools/media-player.js');
        player.mount(root, { onCleanup: (f) => (close = f) });
        ok(
          root.querySelector('video') && root.querySelectorAll('input[type=range]').length === 14,
          'volume, speed and tone',
        );
        close();
      }

      pairing: {
        const tool = (await import('./js/tools/device-link.js')).default;
        const cleanup = [];
        const mount = () => {
          const root = document.createElement('div');
          tool.mount(root, { onCleanup: (f) => cleanup.push(f) });
          return {
            root,
            click: (pattern) =>
              [...root.querySelectorAll('button')].find((b) => pattern.test(b.textContent)).click(),
            fields: root.querySelectorAll('textarea'),
          };
        };
        const a = mount(),
          b = mount();
        async function until(f) {
          for (let i = 0; i < 100; i++) {
            if (f()) return;
            await new Promise((r) => setTimeout(r, 100));
          }
          throw Error('Timeout ' + f);
        }
        try {
          a.click(/A ·/);
          await until(() => a.fields[0].value && a.root.querySelector('canvas'));
          const { scanCanvas } = await import('./js/tools/qr-read.js');
          const [scanned] = await scanCanvas(a.root.querySelector('canvas'));
          ok(scanned === a.fields[0].value, 'QR round trip');
          b.fields[1].value = scanned;
          b.click(/코드 적용|Apply peer/);
          const noRoute = () => /연결 경로를 찾지 못|No connection path/.test(
            b.root.querySelector('[role=status]')?.textContent || '');
          await until(() => b.fields[0].value || noRoute());
          if (noRoute()) {
            if (!allowNoIce) throw Error('WebRTC could not gather ICE candidates');
            ok(!b.fields[0].value && b.root.querySelector('fieldset').disabled, 'Unavailable WebRTC route reported');
            console.log('SKIP WebRTC text and file transfer (no ICE candidates)');
            break pairing;
          }
          a.fields[1].value = b.fields[0].value;
          a.click(/코드 적용|Apply peer/);
          await until(() => !a.root.querySelector('fieldset').disabled);
          a.fields[2].value = '수업 자료';
          a.click(/글 보내기|Send text/);
          await until(() => b.root.textContent.includes('수업 자료'));
          ok(true, 'WebRTC text');
          const dt = new DataTransfer();
          dt.items.add(new File([new Uint8Array(58000)], 'report.txt'));
          b.root.querySelector('fieldset input[type=file]').files = dt.files;
          b.click(/파일 보내기|Send file/);
          await until(() => a.root.textContent.includes('report.txt'));
          ok(true, 'WebRTC file chunks');
        } finally {
          cleanup.forEach((f) => f());
        }
      }

      {
        const img = await PS.sample.image(640, 320);
        for (const mode of ['photo', 'sign']) {
          const [out] = await PS.run('photo-form', [img], { mode, name: 'Hong', date: '2026-01-01', limit: 12 });
          const bmp = await createImageBitmap(out.blob);
          ok(bmp.width === 200 && bmp.height === 230 && out.blob.size <= 12288, 'application ' + mode);
          bmp.close();
        }
        const tiles = await PS.run('social-grid', [img]);
        ok(tiles.length === 9, '3x3');
        const [collage] = await PS.run('collage', [img, img, img], { lead: 'top' });
        ok((await createImageBitmap(collage.blob)).height === 1080, 'collage');
      }

      {
        const { PDFDocument } = await PS.lib.pdflib(),
          d = await PDFDocument.create(),
          p = d.addPage([600, 800]);
        for (const [i, text] of ['A', 'B', 'C', 'D'].entries())
          p.drawText(text, { x: 45 + (i % 2) * 200, y: 750 - Math.floor(i / 2) * 26, size: 12 });
        const bmp = await d.embedJpg(await (await PS.sample.image(144, 72)).arrayBuffer());
        p.drawImage(bmp, { x: 45, y: 300, width: 72, height: 36 });
        const doc = new File([await d.save()], 'drawing.pdf');
        const [report] = await PS.run('pdf-dpi', [doc]);
        ok(report.text.includes('144,72,144,144'), 'effective DPI');
        const [raster] = await PS.run('pdf-dpi', [doc], { report: false, dpi: 96 });
        ok(raster.blob.size > 200, 'resample');
        const words = await PS.run('pdf-to-docx', [doc, doc], { mode: 'rich' });
        const xml = await (await (await PS.lib.jszip()).loadAsync(words[0].blob))
          .file('word/document.xml')
          .async('string');
        ok(
          words.length === 2 && xml.includes('<w:tbl>') && xml.includes('<w:drawing>'),
          'Word native tables and images',
        );
        const pdf = await PS.run('word-batch', [file(words[0]), doc]);
        ok((await PS.inspect(pdf))[0].pages === 2, 'Word + PDF');
        const [text] = await PS.run('pdf-to-text', [file(pdf[0])], { pages: '1' });
        ok(text.text.includes('A'), 'selectable Word text');
      }

      {
        const Zip = await PS.lib.jszip(),
          zip = new Zip();
        const dex = new Uint8Array(112);
        dex.set([100, 101, 120, 10]);
        dex[88] = 8;
        zip.file('base/manifest/AndroidManifest.xml', 'stub');
        zip.file('base/dex/classes.dex', dex);
        zip.file('base/lib/arm64-v8a/libsample.so', 'test');
        const aab = new File([await zip.generateAsync({ type: 'blob' })], 'test.aab');
        const [report, helper] = await PS.run('android-package', [aab], { helper: true });
        const info = JSON.parse(report.text);
        ok(
          info.abis[0] === 'arm64-v8a' && info.dex[0].methods === 8 && helper.text.includes('build-apks'),
          'AAB package and helper',
        );
        const originalFetch = window.fetch;
        try {
          window.fetch = () => Promise.resolve(new Response('Not found', { status: 404 }));
          const [fallback, missing] = await PS.run('android-package', [aab], { helper: true });
          ok(fallback.text === report.text && fallback.note && !missing, 'AAB report without optional helper');
        } finally { window.fetch = originalFetch; }
        const { measure } = await import('./js/tools/network-check.js');
        const stats = await measure(
          new AbortController().signal,
          () => {},
          async (url) => new Response(new Uint8Array(Number(new URL(url).searchParams.get('bytes')))),
        );
        ok(stats.length === 4 && stats.every(Number.isFinite), 'simulated speed test');
      }

      {
        const { compareText, diffImage } = await import('./js/tools/file-diff.js');
        const edits = await compareText('A\n한글\n', 'A\n수정\n', false);
        ok(edits.some((e) => e.added) && edits.some((e) => e.removed), 'text diff');
        const a = document.createElement('canvas'),
          b = document.createElement('canvas');
        b.getContext('2d').fillRect(0, 0, 1, 1);
        ok(diffImage(a, b, 0).count === 1, 'one changed pixel');
        const tool = (await import('./js/tools/notebook.js')).default,
          box = document.createElement('div');
        const cleanup = [];
        const mount = () => tool.mount(box, { onCleanup: (f) => cleanup.push(f) });
        await mount();
        box.querySelector('[contenteditable]').textContent = '나의 메모 <script>';
        box.querySelector('input[type=text],input:not([type])').value = 'Manual';
        [...box.querySelectorAll('button')].find((b) => /^(Save|저장)$/.test(b.textContent)).click();
        await new Promise((r) => setTimeout(r, 180));
        await mount();
        [...box.querySelectorAll('button')].find((b) => b.textContent === 'Manual').click();
        ok(
          box.querySelector('[contenteditable]').textContent === '나의 메모 <script>' &&
            !box.querySelector('script'),
          'local note persists, markup stays literal',
        );
        cleanup.forEach((f) => f());
      }

      {
        const { generate } = await import('./js/tools/blog-theme.js');
        for (const style of ['Journal', 'Column', 'Gallery', 'Gazette', 'Notebook']) {
          const data = generate({
            style,
            ink: '#232323',
            paper: '#ffffff',
            accent: '#232323',
            font: 'Georgia, serif',
          });
          const xml = new DOMParser().parseFromString(data.xml, 'application/xml');
          ok(
            !xml.querySelector('parsererror') && xml.getElementsByTagNameNS('*', 'widget').length === 2,
            style + ' XML',
          );
        }
      }

      {
        const { repair } = await import('./js/tools/video-edit.js');
        const canvas = document.createElement('canvas'),
          g = canvas.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, 100, 100);
        g.fillStyle = 'red';
        g.fillRect(5, 5, 60, 8);
        repair(g, 5, 5, 60, 8);
        ok(g.getImageData(6, 7, 1, 1).data[1] === 255, 'repair on a flat background');
        const wav = new ArrayBuffer(32044),
          dv = new DataView(wav);
        for (const [i, s] of [
          [0, 'RIFF'],
          [8, 'WAVEfmt '],
          [36, 'data'],
        ])
          new Uint8Array(wav, i, s.length).set(new TextEncoder().encode(s));
        for (const [i, v] of [
          [4, 32036],
          [16, 16],
          [24, 16000],
          [28, 32000],
          [40, 32000],
        ])
          dv.setUint32(i, v, true);
        for (const [i, v] of [
          [20, 1],
          [22, 1],
          [32, 2],
          [34, 16],
        ])
          dv.setUint16(i, v, true);
        const silence = new File([wav], 'silence.wav');
        for (let i = 0; i < 16000; i++) dv.setInt16(44 + i * 2, 12000, true);
        const [faded] = await PS.run('audio-edit', [new File([wav], 'test.wav')], {
          fadeIn: 0.2,
          fadeStart: 0.6,
          fadeOut: 0.25,
        });
        const buffer = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await faded.blob.arrayBuffer());
        const data = buffer.getChannelData(0);
        ok(Math.abs(data[0]) < 0.01 && data[5000] > 0.3 && Math.abs(data.at(-1)) < 0.01, 'both audio fades');
      }

      {
        const tool = (await import('./js/tools/notebook.js')).default,
          box = document.createElement('div');
        const cleanup = [];
        const mount = () => tool.mount(box, { onCleanup: (f) => cleanup.push(f) });
        await mount();
        box.querySelector('[contenteditable]').textContent = '나의 메모 <script>';
        box.querySelector('input[type=text],input:not([type])').value = 'Checklist21';
        const click = (re) => [...box.querySelectorAll('button')].find((b) => re.test(b.textContent)).click();
        click(/^(할 일|Checklist)$/);
        click(/표 넣기|Insert table/);
        box.querySelector('input[type=checkbox]').checked = true;
        box.querySelector('td').textContent = 'Korea';
        [...box.querySelectorAll('button')].find((b) => /^(Save|저장)$/.test(b.textContent)).click();
        await new Promise((r) => setTimeout(r, 180));
        await mount();
        [...box.querySelectorAll('button')].find((b) => b.textContent === 'Checklist21').click();
        ok(
          box.querySelector('input[type=checkbox]').checked &&
            box.querySelectorAll('td').length === 9 &&
            box.querySelector('td').textContent === 'Korea',
          'checklist and table survive reload',
        );
        cleanup.forEach((f) => f());
      }

      {
        const c = document.createElement('canvas');
        c.width = 200;
        c.height = 122;
        const stream = c.captureStream(15),
          rec = new MediaRecorder(stream, { mimeType: 'video/webm' });
        const clips = [];
        rec.ondataavailable = (e) => clips.push(e.data);
        const done = new Promise((r) => (rec.onstop = r));
        rec.start();
        for (let i = 0; i < 10; i++) {
          c.getContext('2d').fillStyle = i % 2 ? 'red' : 'blue';
          c.getContext('2d').fillRect(0, 0, 200, 122);
          await new Promise((r) => setTimeout(r, 75));
        }
        rec.stop();
        await done;
        const [clip] = await PS.run('video-edit', [new File(clips, 'test.webm')], { codec: 'avc' });
        const tool = (await import('./js/tools/video-edit.js')).default;
        const hooks = [],
          opts = { start: 0, end: 0, caption: 'Hello' };
        const ctx = { onCleanup: (f) => hooks.push(f) };
        const args = { files: [file(clip)], ctx, opts, setOption: (key, v) => (opts[key] = v) };
        const panel = tool.preview(args),
          media = panel.querySelector('video');
        document.body.append(panel);
        try {
          await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(Error('preview timeout')), 5000);
            media.addEventListener('loadeddata', () => {
              clearTimeout(timer);
              resolve();
            });
          });
          media.currentTime = 0.22;
          await new Promise((r) => media.addEventListener('seeked', r, { once: true }));
          panel.querySelector('button').click();
          ok(
            panel.querySelector('canvas') && opts.start === 0.22 && tool.preview(args) === panel,
            'preview, seek and set start',
          );
        } finally {
          panel.remove();
          hooks.forEach((f) => f());
        }
      }
    }, process.env.FILEPLY_ALLOW_NO_ICE === '1');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
