// Local browser test. The real Fileply OCR worker loads its normal language
// files, but the only input is an image-only scan generated here in memory.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage({ viewport: { width: 1100, height: 800 } });
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(base + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    const result = await p.evaluate(async () => {
      const { recognizePage } = await import('./js/tools/_ed-ocr.js');
      const pdf = await PS.pdf.newPdf();
      const c = document.createElement('canvas');
      c.width = 2090; c.height = 1540;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fffcf5'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.font = 'bold 72px "Apple SD Gothic Neo", sans-serif';
      ctx.fillStyle = '#18325a'; ctx.fillText('과학 실험실 안전 안내문', 100, 175);
      ctx.fillStyle = '#262626'; ctx.font = '50px "Apple SD Gothic Neo", sans-serif';
      ctx.fillText('실험실에서는 반드시 보호 안경을 착용하세요.', 100, 310);
      ctx.fillText('제출 기한 2026년 12월 31일', 100, 410); ctx.fillText('평가 기준 100점', 1230, 410);
      ctx.fillText('보호자 서명', 100, 535); ctx.fillText('담당 교사 확인', 1230, 535);
      ctx.fillText('Complete the safety checklist before class.', 100, 650);
      const blob = await new Promise(resolve => c.toBlob(resolve, 'image/jpeg', 0.93));
      const image = await pdf.embedJpg(await blob.arrayBuffer());
      const page = pdf.addPage([c.width * 72 / 300, c.height * 72 / 300]);
      page.drawImage(image, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
      pdf.addPage([4000, 1000]);
      const doc = await PS.pdf.openDoc(new File([await PS.pdf.savePdf(pdf)], 'scan.pdf', { type: 'application/pdf' }));
      const original = await doc.getPage(1);
      const render = original.render.bind(original);
      let annotationMode;
      original.render = opts => { annotationMode = opts.annotationMode; return render(opts); };
      const status = [];
      const rows = await recognizePage(doc, 1, { lang: 'kor+eng', progress: (...args) => status.push(args) });
      const text = await PS.pdf.pageText(doc, 1);
      window.ocrTest = { doc, recognizePage };
      return { rows, status, text, noAnnotations: annotationMode === window.pdfjsLib.AnnotationMode.DISABLE };
    });
    const { rows, status } = result;
    console.log(rows);
    assert.equal(result.noAnnotations, true);
    assert.equal(result.text.trim(), '');
    assert.ok(status.every(([fraction, label]) => (fraction === null || (fraction >= 0 && fraction <= 1)) && label));
    assert.equal(status.at(-1)[0], 1);
    const title = rows.find(row => row.text.includes('과학 실험실'));
    assert.ok(title && Math.abs(title.x - 24) < 2 && title.y > 22 && title.y < 33);
    assert.ok(title.size > 14 && title.size < 21);
    assert.ok(parseInt(title.color.slice(1, 3), 16) < 60 && parseInt(title.color.slice(5), 16) >= 70);
    assert.ok(parseInt(title.fill.slice(1, 3), 16) > 245 && parseInt(title.fill.slice(5), 16) < 252);
    assert.ok(rows.every(r => r.confidence >= 0 && r.confidence <= 100 && r.w > 0 && r.h > 0));
    assert.ok(rows.some(r => r.text.includes('실험실에서는 반드시')));
    assert.ok(rows.some(r => r.text.includes('safety checklist before class')));
    const left = rows.find(r => r.text.includes('보호자'));
    const right = rows.find(r => r.text.includes('교사'));
    assert.ok(left && right && left.x + left.w < right.x && Math.abs(left.y - right.y) < 2);
    const lifecycle = await p.evaluate(async () => {
      const { doc, recognizePage } = window.ocrTest;
      const original = PS.lib.tesseract;
      let stopped = 0, canvas, width, height;
      try {
        const first = new AbortController();
        PS.lib.tesseract = async () => ({
          async createWorker() {
            first.abort();
            return { terminate() { stopped++; } };
          },
        });
        const startup = await recognizePage(doc, 1, { signal: first.signal }).catch(e => e.name);
        const second = new AbortController();
        PS.lib.tesseract = async () => ({
          async createWorker() {
            return {
              recognize(c) { canvas = c; second.abort(); return new Promise(() => {}); },
              terminate() { stopped++; },
            };
          },
        });
        const active = await recognizePage(doc, 1, { signal: second.signal }).catch(e => e.name);
        PS.lib.tesseract = async () => ({
          async createWorker() {
            return {
              recognize(c) { width = c.width; height = c.height; return { data: { lines: [] } }; },
              terminate() { stopped++; },
            };
          },
        });
        const empty = await recognizePage(doc, 2);
        return { startup, active, stopped, released: canvas.width === 0, empty, width, height };
      } finally {
        PS.lib.tesseract = original;
        await doc.destroy();
      }
    });
    assert.equal(lifecycle.startup, 'AbortError');
    assert.equal(lifecycle.active, 'AbortError');
    assert.equal(lifecycle.stopped, 3);
    assert.equal(lifecycle.released, true);
    assert.deepEqual(lifecycle.empty, []);
    assert.ok(lifecycle.width <= 9000 && lifecycle.width * lifecycle.height <= 12010000);
    assert.deepEqual(errors, []);
    console.log('Editor OCR engine passed – mixed-language scan, columns, colors, cancellation and memory limits.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
