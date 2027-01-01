// Files and settings of the merged tools, over a change of tab and back.
// node tests/merged-tabs.cjs http://127.0.0.1:4173/ [part of a case's name]
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const url = process.argv[2] || 'http://127.0.0.1:4173/';
const only = process.argv[3] || '';

const tab = (p, label) => p.locator('.tool-modes a').getByText(label, { exact: true }).click();
const field = (p, label) => p.locator('.field:visible', { hasText: label }).first();
const slide = (p, label, value) => field(p, label).locator('input[type=range]').evaluate((input, value) => {
  input.value = value;
  for (const type of ['input', 'change']) input.dispatchEvent(new Event(type, { bubbles: true }));
}, value);
const slid = (p, label) => field(p, label).locator('input[type=range]').inputValue();
const choose = (p, label) => p.locator('.seg:visible button').getByText(label, { exact: true }).click();
const chosen = (p, label) => p.locator('.seg:visible .on').getByText(label, { exact: true }).waitFor();
const files = (p, n) => p.locator('.fileitem').nth(n - 1).waitFor();
const photos = (p, id, sizes) => p.evaluate(async ({ id, sizes }) => {
  PS.go(id, await Promise.all(sizes.map(([w, h], i) => PS.sample.image(w, h, { name: `photo ${i + 1}.jpg` }))));
}, { id, sizes });
const give = async (p, make) => {
  const { name, bytes } = await p.evaluate(make);
  await p.locator('.dropzone input[type=file]').setInputFiles({ name, mimeType: '', buffer: Buffer.from(bytes) });
};
const pdf = async p => give(p, async () => ({ name: 'paper.pdf', bytes: [...new Uint8Array(await (await PS.sample.pdf(3)).arrayBuffer())] }));

const cases = {
  async 'photos to document'(p) {
    await photos(p, 'image-to-pdf', [[100, 120], [110, 180], [90, 90]]);
    await files(p, 3);
    await choose(p, '한글 (HWPX)');
    await tab(p, '사진대지'); await files(p, 3);
    assert.match(p.url(), /#\/photo-report$/);
    const caption = p.locator('input.inp[maxlength]:visible').first();
    await caption.fill('첫째 사진'); await caption.press('Tab');
    await tab(p, '사진만'); await files(p, 3); await chosen(p, '한글 (HWPX)');
    await tab(p, '사진대지'); await files(p, 3);
    await p.waitForFunction(() => [...document.querySelectorAll('input.inp[maxlength]')].some(e => e.value === '첫째 사진'));
    // The address of the former separate tool opens the same page with its format.
    await photos(p, 'image-to-hwpx', [[100, 120]]); await files(p, 1); await chosen(p, '한글 (HWPX)');
    assert.equal(await p.innerText('.tool-modes [aria-current]'), '사진만');
  },
  async 'adjust and enhance'(p) {
    await photos(p, 'image-adjust', [[200, 150], [150, 200], [120, 120]]);
    await p.locator('.ix-th').nth(2).waitFor();
    await slide(p, '밝기', 40); await p.locator('.ix-th-b').nth(1).click(); await p.click('button:has-text("자동 보정")');
    await tab(p, 'AI 화질 개선');
    // One photo fits here: the one on the screen.
    await p.locator('.ix-bar strong', { hasText: '150 × 200 px' }).waitFor();
    await p.locator('.toast', { hasText: '나머지는 ‘밝기·색’ 탭에' }).waitFor();
    await p.locator('.ix-side input[type=checkbox]').uncheck();
    await tab(p, '밝기·색'); await p.locator('.ix-th').nth(2).waitFor();
    assert.equal(await slid(p, '밝기'), '40');
    assert.equal(await p.locator('.ix-th.on').evaluate(e => [...e.parentNode.children].indexOf(e)), 1);
    await p.locator('button.on:has-text("자동 보정")').waitFor();
    await tab(p, 'AI 화질 개선'); await p.locator('.ix-bar strong').waitFor();
    assert.equal(await p.locator('.ix-side input[type=checkbox]').isChecked(), false);
  },
  async 'remove background'(p) {
    await photos(p, 'image-remove-bg', [[200, 150]]);
    await p.locator('.ix-bgrow').waitFor(); await slide(p, '허용 범위', 33);
    await tab(p, '인물·사물만 남기기'); await p.locator('.ix-bar strong', { hasText: '200 × 150 px' }).waitFor();
    await tab(p, '흰색·단색 배경'); await p.locator('.ix-bgrow').waitFor();
    assert.equal(await slid(p, '허용 범위'), '33');
    // A photo that was put away does not come back.
    await p.click('button:has-text("다른 이미지")'); await p.locator('.dropzone').waitFor();
    await tab(p, '인물·사물만 남기기'); await p.locator('.dropzone').waitFor();
    assert.equal(await p.locator('.ix-bar').count(), 0);
  },
  async 'redact and blur'(p) {
    await photos(p, 'image-mosaic', [[200, 150], [150, 200]]);
    await p.locator('.ix-th').nth(1).waitFor(); await p.locator('.ix-th-b').nth(1).click();
    const draw = async (stage, [x, y, w, h]) => {
      const box = await p.locator(stage).first().boundingBox();
      await p.mouse.move(box.x + x, box.y + y); await p.mouse.down();
      await p.mouse.move(box.x + x + w, box.y + y + h, { steps: 5 }); await p.mouse.up();
    };
    await draw('.ix-stage canvas', [20, 20, 100, 70]); await choose(p, '흐림');
    const tip = await p.locator('.ix-tip').innerText();
    assert.match(tip, /1곳/);
    await tab(p, 'PDF'); await p.locator('.dropzone').waitFor(); await pdf(p);
    await p.locator('.ed-rd-stage canvas').first().waitFor();
    await p.click('button[title="뒤쪽"]');
    await p.waitForFunction(() => document.querySelector('.ed-rd')._redact.st.pageNo === 2 && document.querySelector('.ed-rd-stage canvas'));
    await draw('.ed-rd-stage canvas', [40, 40, 120, 50]); await choose(p, '흰색');
    await tab(p, '사진'); await p.locator('.ix-th').nth(1).waitFor();
    assert.equal(await p.locator('.ix-tip').innerText(), tip); await chosen(p, '흐림');
    await tab(p, 'PDF'); await p.locator('.ed-rd-stage canvas').first().waitFor();
    assert.deepEqual(await p.evaluate(() => { const { st } = document.querySelector('.ed-rd')._redact; return [st.pageNo, st.color, ...st.boxes.map(l => l.length)]; }), [2, 'white', 0, 1, 0]);
  },
  async 'compare'(p) {
    await p.evaluate(async () => PS.go('compare', [await PS.sample.pdf(2, { name: 'a.pdf' }), await PS.sample.pdf(3, { name: 'b.pdf' })]));
    await p.locator('.vw-cmp-item').first().waitFor(); await choose(p, '글자 차이');
    await tab(p, '다른 파일·글'); await p.locator('.diff-initial').nth(1).waitFor();
    assert.deepEqual(await p.locator('.diff-initial').allInnerTexts(), ['a.pdf', 'b.pdf']);
    await p.locator('input[type=number]').fill('25'); await p.locator('.tool-body input[type=checkbox]').check();
    await p.locator('.diff-switch').first().click(); await p.locator('textarea').first().fill('붙여 넣은 글');
    await tab(p, 'PDF'); await p.locator('.vw-cmp-item').first().waitFor();
    assert.deepEqual(await p.locator('.vw-cmp-head b').allInnerTexts(), ['a.pdf', 'b.pdf']); await chosen(p, '글자 차이');
    await tab(p, '다른 파일·글'); await p.locator('textarea:visible').first().waitFor();
    assert.equal(await p.locator('textarea').first().inputValue(), '붙여 넣은 글');
    assert.equal(await p.locator('textarea').nth(1).isVisible(), false);
    assert.equal(await p.locator('input[type=number]').inputValue(), '25');
    assert.ok(await p.locator('.tool-body input[type=checkbox]').isChecked());
  },
  async 'compare the files chosen on the other tab'(p) {
    await p.evaluate(() => PS.go('file-diff'));
    const text = p.locator('.tool-body textarea'), press = () => p.getByRole('button', { name: '비교하기', exact: true }).click();
    const result = p.locator('.tool-body [aria-live=polite]').last();
    await text.first().waitFor();
    // Two empty boxes are not the same file.
    await press();
    await result.getByText('양쪽에 파일을 고르거나 글을 붙여넣으세요.').waitFor();
    await tab(p, 'PDF'); await p.locator('.dropzone input[type=file]').first().waitFor({ state: 'attached' });
    const files = await p.evaluate(() => Promise.all(['100', '900'].map(async (price, i) => {
      const { StandardFonts } = await PS.lib.pdflib(), pdf = await (await import('./js/core/pdf.js')).newPdf();
      pdf.addPage([400, 300]).drawText('The price is ' + price, { x: 40, y: 200, size: 18, font: await pdf.embedFont(StandardFonts.Helvetica) });
      return { name: 'ab'[i] + '.pdf', bytes: [...await pdf.save()] };
    })));
    await p.locator('.tool-body input[type=file]').first().setInputFiles(files.map(({ name, bytes }) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from(bytes) })));
    await p.locator('.vw-cmp-item').first().waitFor();
    await tab(p, '다른 파일·글'); await p.locator('.diff-initial').nth(1).waitFor();
    assert.deepEqual(await p.locator('.diff-initial').allInnerTexts(), ['a.pdf', 'b.pdf']);
    await press();
    await result.getByText(/\+ 1\s+− 1/).waitFor();
  },
  async 'metadata'(p) {
    await p.evaluate(async () => PS.go('metadata', [await PS.sample.pdf(2)]));
    const title = p.locator('input[aria-label="제목"]');
    await title.fill('새 제목');
    await tab(p, '사진'); await p.locator('.dropzone').waitFor();
    await tab(p, 'PDF'); await title.waitFor();
    assert.equal(await title.inputValue(), '새 제목');
    await p.evaluate(async () => PS.go('remove-metadata', [await PS.sample.pdf(2)]));
    await p.locator('button:has-text("문서 정보 모두 지우기")').waitFor();
    assert.equal(await p.innerText('.tool-modes [aria-current]'), 'PDF');
  },
  async 'edit the text of a PDF'(p) {
    await p.evaluate(async () => PS.go('pdf-text-edit', [await PS.sample.pdf(2)]));
    await p.locator('.po-line').first().waitFor(); await p.locator('.po-value').fill('바뀐 글');
    const ask = p.locator('.modal-box');
    await tab(p, '편집'); await ask.waitFor();
    await p.keyboard.press('Escape'); await ask.waitFor({ state: 'detached' });
    assert.match(p.url(), /#\/pdf-text-edit$/); assert.equal(await p.locator('.po-value').inputValue(), '바뀐 글');
    await tab(p, '편집'); await ask.locator('button', { hasText: '다른 탭으로 이동' }).click();
    await p.locator('.ed-stage').waitFor(); assert.match(p.url(), /#\/edit$/);
  },
  async 'GIF'(p) {
    await photos(p, 'image-gif', [[200, 150], [150, 200]]);
    await p.locator('.ig-frame').nth(1).waitFor();
    await p.locator('select[name=effect]').selectOption('fade'); await p.locator('select[name=size]').selectOption('320');
    await tab(p, '동영상으로'); await p.locator('.vg .dropzone').waitFor();
    await give(p, async () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 320, height: 180 }), x = canvas.getContext('2d');
      const chunks = [], recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: 'video/webm;codecs=vp8' });
      recorder.ondataavailable = e => chunks.push(e.data);
      const stopped = new Promise(resolve => { recorder.onstop = resolve; });
      recorder.start();
      for (const start = performance.now(); performance.now() - start < 1600;) {
        x.fillStyle = `hsl(${performance.now() / 5},80%,50%)`; x.fillRect(0, 0, 320, 180);
        await new Promise(requestAnimationFrame);
      }
      recorder.stop(); await stopped;
      return { name: 'clip.webm', bytes: [...new Uint8Array(await new Blob(chunks).arrayBuffer())] };
    });
    await p.locator('.vg video:visible').waitFor();
    const clip = () => p.locator('.vg select:visible, .vg input[type=number]:visible').evaluateAll(list => list.map(e => e.value));
    await p.waitForFunction(() => [...document.querySelectorAll('.vg input[type=number]')].some(e => +e.value > 1));
    await p.locator('.vg select[name=fps]').selectOption('15');
    const before = await clip();
    await tab(p, '사진으로'); await p.locator('.ig-frame').nth(1).waitFor();
    assert.equal(await p.locator('select[name=size]').inputValue(), '320');
    assert.equal(await p.locator('select[name=effect]').inputValue(), 'fade');
    await tab(p, '동영상으로'); await p.locator('.vg video:visible').waitFor();
    await p.waitForFunction(() => [...document.querySelectorAll('.vg input[type=number]')].some(e => +e.value > 1));
    assert.deepEqual(await clip(), before);
  },
  async 'file names'(p) {
    await p.evaluate(() => PS.go('official-rename', ['총무과_현장학습 안내(총무과-12 (본문)).hwpx', '총무과_신청서(총무과-12 (첨부)).hwpx']
      .map(name => new File(['x'], name))));
    const changed = () => p.locator('.tool-body, .tool-page').first().innerText();
    await p.locator('.of-keep select').selectOption('attachments');
    await p.waitForFunction(() => document.body.innerText.includes('신청서(첨부).hwpx') || document.body.innerText.includes('신청서 (첨부).hwpx') || document.body.innerText.includes('(첨부) 신청서.hwpx'));
    const names = await changed();
    await tab(p, '일괄 이름 변경');
    const own = p.locator('.rn-mode', { hasText: '직접 설정' }), first = p.locator('.rn-pane input:visible').first();
    await own.click(); await first.fill('_');
    await tab(p, '공문 파일명 정리'); await p.locator('.of-keep select').waitFor();
    assert.equal(await p.locator('.of-keep select').inputValue(), 'attachments'); assert.equal(await changed(), names);
    await tab(p, '일괄 이름 변경'); await first.waitFor();
    assert.equal(await own.getAttribute('aria-pressed'), 'true'); assert.equal(await first.inputValue(), '_');
  },
  async 'watermark and overlay'(p) {
    await p.evaluate(async () => PS.go('watermark', [await PS.sample.pdf(2)])); await files(p, 1);
    const text = p.locator('.form textarea:visible');
    await text.fill('사본'); await slide(p, '진하기', 35);
    await tab(p, '사진'); await p.locator('.dropzone').waitFor();
    await give(p, async () => ({ name: 'photo.jpg', bytes: [...new Uint8Array(await (await PS.sample.image(200, 150)).arrayBuffer())] }));
    await files(p, 1);
    // Text means the same in both. Its strength does not.
    assert.equal(await text.inputValue(), '사본'); assert.equal(await slid(p, '진하기'), '60');
    await tab(p, 'PDF 겹치기'); await files(p, 1); assert.match(await p.locator('.fileitem').innerText(), /\.pdf/);
    await tab(p, 'PDF'); await files(p, 1);
    assert.equal(await text.inputValue(), '사본'); assert.equal(await slid(p, '진하기'), '35');
    await tab(p, '사진'); await files(p, 1); assert.match(await p.locator('.fileitem').innerText(), /photo/);
  },
  async 'recognize text'(p) {
    await p.evaluate(async () => PS.go('ocr', [await PS.sample.pdf(2)])); await files(p, 1);
    const language = p.locator('.form select:visible').first();
    const other = await language.evaluate(e => [...e.options].find(o => !o.selected && !o.disabled).value);
    await language.selectOption(other);
    await tab(p, '사진 속 글자'); await p.locator('.dropzone').waitFor();
    await give(p, async () => ({ name: 'photo.jpg', bytes: [...new Uint8Array(await (await PS.sample.image(200, 150)).arrayBuffer())] }));
    await files(p, 1);
    assert.equal(await language.inputValue(), other);
    await tab(p, '스캔한 PDF'); await files(p, 1);
    assert.match(await p.locator('.fileitem').innerText(), /\.pdf/); assert.equal(await language.inputValue(), other);
  },
  async 'Hangul forms'(p) {
    await p.evaluate(async () => {
      const { samples, makeFile } = await import('./tests/hwp-samples.js');
      const { HwpDocument } = await PS.lib.rhwp();
      PS.go('hwp-copies', [makeFile(HwpDocument, samples[0], 'hwpx')]);
    });
    await files(p, 1);
    await field(p, '원본의 표시 문구').locator('input').fill('{{반}}'); await field(p, '사본마다 넣을 내용').locator('textarea').fill('1반\n2반');
    await tab(p, '명단으로 채우기'); await files(p, 1);
    await p.locator('.tool-body input[type=file]').first().waitFor({ state: 'attached' });
    await p.locator('.doc-report input[type=file]').setInputFiles({ name: '명단.csv', mimeType: 'text/csv', buffer: Buffer.from('이름,반\n김민준,1반\n') });
    await files(p, 2);
    await tab(p, '직접 입력'); await files(p, 1);
    assert.equal(await field(p, '원본의 표시 문구').locator('input').inputValue(), '{{반}}');
    assert.equal(await field(p, '사본마다 넣을 내용').locator('textarea').inputValue(), '1반\n2반');
    assert.equal(await p.locator('.fileitem').count(), 1);
    await tab(p, '명단으로 채우기'); await files(p, 2);
  },
};

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const failed = [];
  const run = async name => {
    const context = await browser.newContext({ viewport: { width: 1240, height: 900 }, serviceWorkers: 'block' });
    const p = await context.newPage(), errors = [];
    p.setDefaultTimeout(15000);
    p.on('pageerror', e => errors.push(e.message));
    try {
      await p.goto(url + '?dev&lang=ko#/tools'); await p.waitForFunction(() => window.PS);
      await cases[name](p);
      assert.deepEqual(errors, []);
      console.log('ok', name);
    } catch (error) {
      failed.push(name);
      console.error('FAILED', name, '\n ', error.message.split('\n').slice(0, 8).join('\n  '), errors);
      if (process.env.VIEWER_OUTPUT) await p.screenshot({ path: `${process.env.VIEWER_OUTPUT}/${name.replace(/\W+/g, '-')}.png` }).catch(() => {});
    } finally { await context.close(); }
  };
  try {
    const names = Object.keys(cases).filter(name => name.includes(only));
    await Promise.all([1, 2, 3, 4].map(async () => { while (names.length) await run(names.shift()); }));
  } finally { await browser.close(); }
  assert.deepEqual(failed, []);
})().catch(error => { console.error(error.message); process.exitCode = 1; });
