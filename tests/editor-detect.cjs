// Browser-only raster fixtures. No third-party scripts, fonts or sample PDFs.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage();
    await p.route('**/blank-form-fixture', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    await p.goto(base + 'blank-form-fixture');
    const results = await p.evaluate(async () => {
      const { detectFields } = await import('./js/tools/_ed-detect.js');
      const W = 600, H = 850;
      const textItems = [
        { text: '이름 :', x: 42, y: 53, w: 32, h: 12 },
        { text: '학번：', x: 42, y: 98, w: 32, h: 12 },
        { text: '동의', x: 109, y: 142, w: 30, h: 11 },
        { text: '전화번호 *', x: 90, y: 170, w: 39, h: 12 },
      ];
      function create(scale, scan) {
        const canvas = document.createElement('canvas');
        canvas.width = W * scale;
        canvas.height = H * scale;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.scale(scale, scale);
        if (scan) {
          const paper = ctx.createLinearGradient(0, 0, W, H);
          paper.addColorStop(0, '#e4e4e4');
          paper.addColorStop(1, '#fafafa');
          ctx.fillStyle = paper;
          ctx.fillRect(0, 0, W, H);
          ctx.filter = 'blur(0.8px)';
        }
        ctx.strokeStyle = ctx.fillStyle = scan ? '#a0a0a0' : '#222';
        ctx.lineWidth = 1;
        ctx.font = '11px sans-serif';
        return { canvas, ctx };
      }
      function form(scale, scan) {
        const { canvas, ctx } = create(scale, scan);
        for (const item of textItems) ctx.fillText(item.text, item.x, item.y + item.h * 0.87);
        ctx.strokeRect(90, 50, 150, 18);
        ctx.fillRect(90, 110, 120, 1);
        ctx.strokeRect(90, 141, 12, 12);
        ctx.strokeRect(90, 190, 200, 21);
        if (scan) {
          ctx.filter = 'none';
          ctx.fillRect(157, 62, 0.5, 0.5);
          ctx.fillRect(491, 391, 0.5, 0.5);
        }
        const before = canvas.toDataURL();
        const fields = detectFields(canvas, { W, H, textItems });
        const unlabeled = detectFields(canvas, { W, H });
        return { scale, scan, fields, unlabeled, unchanged: canvas.toDataURL() === before };
      }
      function nonFields(scan) {
        const { canvas, ctx } = create(2, scan);
        ctx.strokeRect(42, 35, 210, 22);
        ctx.fillText('already filled', 50, 50);
        ctx.strokeRect(42, 70, 14, 14);
        ctx.beginPath(); ctx.moveTo(45, 73); ctx.lineTo(53, 81); ctx.stroke();
        ctx.fillText('underlined text', 43, 118);
        ctx.fillRect(42, 120, 99, 1);
        ctx.fillRect(20, 160, 560, 1);
        ctx.strokeRect(42, 190, 240, 100);
        for (let i = 0; i < 5; i++) {
          for (let j = 0; j < 3; j++) ctx.strokeRect(45 + 40 * j, 315 + 20 * i, 40, 20);
          ctx.strokeRect(45, 430 + 20 * i, 120, 20);
        }
        ctx.font = '14px sans-serif';
        ctx.fillText('학번 성명 학교명 안내문 주소 전화번호 보호자 이름', 41, 570);
        ctx.fillText('The quick brown fox jumps over the lazy dog. COOOOD 0880', 41, 592);
        ctx.fillText('학교를 선택하세요. 010 0000 0000 / 1111 2222 3333', 41, 617);
        ctx.font = '16px Nanum Gothic, sans-serif';
        ctx.fillText('결과 확인서 · 사무실 열람 · 이미 등록한 분', 28, 661);
        return detectFields(canvas, { W, H });
      }
      const skewed = create(2, true);
      skewed.ctx.rotate(0.7 * Math.PI / 180);
      skewed.ctx.strokeRect(50, 50, 150, 22);
      skewed.ctx.strokeRect(50, 100, 12, 12);
      skewed.ctx.fillRect(50, 180, 140, 1);
      const broken = create(2, false);
      broken.ctx.strokeRect(90, 50, 140, 20);
      broken.ctx.clearRect(130, 49, 0.5, 2);
      broken.ctx.clearRect(89, 59, 2, 0.5);
      const crowded = create(2, false);
      for (let i = 0; i < 40; i++) {
        for (let j = 0; j < 24; j++) crowded.ctx.strokeRect(10 + j * 22, 10 + i * 20, 12, 12);
      }
      return {
        forms: [form(1, false), form(2, false), form(2, true), form(3, false)],
        nonFields: [nonFields(false), nonFields(true)],
        broken: detectFields(broken.canvas, { W, H }),
        splitLabel: detectFields(broken.canvas, { W, H, textItems: [
          { text:'이', x:54, y:53, w:11, h:12 }, { text:'름', x:65.1, y:53, w:11, h:12 },
        ] }),
        skewed: detectFields(skewed.canvas, { W, H }),
        crowded: detectFields(crowded.canvas, { W, H }).length,
        oversized: detectFields({ width: 100000, height: 100000 }, { W, H }),
      };
    });
    for (const { fields, unlabeled, scale, scan, unchanged } of results.forms) {
      const where = JSON.stringify({ scale, scan, fields, unlabeled });
      assert.equal(unchanged, true, where);
      assert.equal(unlabeled.length, 4, where);
      assert.deepEqual(fields.map(f => f.name), ['이름', '학번', '동의', '전화번호'], where);
      assert.deepEqual(fields.map(f => f.kind), ['text', 'text', 'checkbox', 'text'], where);
      const expected = [[90, 50, 150, 18], [90, 95, 120, 15], [90, 141, 12, 12], [90, 190, 200, 21]];
      fields.forEach((f, i) => ['x', 'y', 'w', 'h'].forEach((key, j) => {
        assert(Math.abs(f[key] - expected[i][j]) <= 2, where);
      }));
    }
    assert.deepEqual(results.nonFields, [[], []]);
    assert.equal(results.broken.length, 1);
    assert.equal(results.splitLabel[0].name, '이름');
    assert.deepEqual(results.skewed.map(f => f.kind), ['text', 'checkbox', 'text']);
    assert.equal(results.crowded, 250);
    assert.deepEqual(results.oversized, []);
    console.log('PDF raster field detection passed');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
