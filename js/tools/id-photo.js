import { density, sheetHints } from '../core/photo-specs.js';
import { english, uiText } from '../lang.js';
// 증명사진 인쇄판 — 사진 한 장을 규격에 맞게 잘라 A4·사진 용지에 여러 장 배치
import { h, fill, icon, toast, debounce, clamp } from '../core/dom.js';
import { ACCEPT, baseName, filterAccept, describeError, UserError } from '../core/files.js';
import { fileToCanvas, newCanvas, scaleCanvas, fitCanvas, cloneCanvas, canvasBlob } from '../core/image.js';
import { newPdf, savePdf, mm, color } from '../core/pdf.js';
import { dropzone, optionsForm, showResult, withProgress } from '../core/ui.js';
import { boxEditor } from '../core/boxes.js';
import { free } from './_im-util.js';

const SIZES = { '3x4': [30, 40], '3.5x4.5': [35, 45], '4x5': [40, 50], '5x7': [50, 70] };
const PAPERS = { A4: [210, 297, 'A4'], '4x6': [102, 152, uiText('4×6인치')], '5x7': [127, 178, uiText('5×7인치')] };
const DPI = 300, MARGIN = 5;                       // 인쇄 해상도, 용지 가장자리 여백(mm)
const isCustom = o => o.size === 'custom';

const FIELDS = [
  { id: 'size', type: 'select', label: uiText('사진 규격'), default: '3x4', choices: [['3x4', uiText('반명함 3×4cm')], ['3.5x4.5', uiText('증명·여권 3.5×4.5cm')], ['4x5', '4×5 cm'], ['5x7', uiText('명함 5×7cm')], ['custom', uiText('직접 입력')]] },
  { id: 'cw', type: 'number', label: uiText('사진 너비'), default: 30, min: 10, max: 200, unit: 'mm', showIf: isCustom },
  { id: 'ch', type: 'number', label: uiText('사진 높이'), default: 40, min: 10, max: 250, unit: 'mm', showIf: isCustom },
  { id: 'paper', type: 'select', label: uiText('인쇄 용지'), default: 'A4', choices: [['A4', 'A4 (210×297mm)'], ['4x6', uiText('4×6인치 사진 용지 (102×152mm)')], ['5x7', uiText('5×7인치 사진 용지 (127×178mm)')]] },
  { id: 'countMode', type: 'seg', label: uiText('장수'), default: 'max', choices: [['max', uiText('최대한 많이')], ['custom', uiText('직접 입력')]] },
  { id: 'count', type: 'number', label: uiText('몇 장'), default: 8, min: 1, max: 200, unit: uiText('장'), showIf: o => o.countMode === 'custom' },
  { id: 'gap', type: 'number', label: uiText('사진 사이 간격'), default: 2, min: 0, max: 20, step: 0.5, unit: 'mm' },
  { id: 'cut', type: 'check', label: uiText('재단선 표시'), hint: uiText('사진 둘레에 가는 회색 선을 넣어 자르기 쉽게 합니다.'), default: true },
];

/** 사진 한 장의 크기(mm) */
function photoSize(o) {
  const [w, hh] = isCustom(o) ? [+o.cw, +o.ch] : SIZES[o.size] || SIZES['3x4'];
  if (!(w >= 10 && hh >= 10)) throw new UserError(uiText('사진 크기를 10mm 이상으로 적어 주세요.'));
  return [w, hh];
}

/** 용지에 사진을 늘어놓는 자리(mm, 왼쪽 위 기준). 세로·가로 가운데 더 많이 들어가는 쪽을 고릅니다. */
function sheetLayout(o) {
  const [w, hh] = photoSize(o);
  const [pw, ph, label] = PAPERS[o.paper] || PAPERS.A4;
  const gap = Math.max(0, +o.gap || 0);
  const fit = (W, H) => ({ W, H, cols: Math.floor((W - MARGIN * 2 + gap) / (w + gap)), rows: Math.floor((H - MARGIN * 2 + gap) / (hh + gap)) });
  const a = fit(pw, ph), b = fit(ph, pw);
  const n = s => Math.max(0, s.cols) * Math.max(0, s.rows);
  const s = n(b) > n(a) ? b : a;
  const max = n(s);
  if (!max) throw new UserError(uiText('사진이 용지보다 큽니다. 사진 규격이나 용지를 바꿔 주세요.'));
  const count = o.countMode === 'custom' ? clamp(Math.round(+o.count || 1), 1, max) : max;
  const uc = Math.min(count, s.cols), ur = Math.ceil(count / s.cols);
  const x0 = (s.W - (uc * w + (uc - 1) * gap)) / 2, y0 = (s.H - (ur * hh + (ur - 1) * gap)) / 2;
  const cells = Array.from({ length: count }, (_, i) => ({ x: x0 + (i % s.cols) * (w + gap), y: y0 + Math.floor(i / s.cols) * (hh + gap) }));
  return { W: s.W, H: s.H, w, h: hh, cells, count, max, label: `${label} ${s === b ? uiText('가로') : uiText('세로')}` };
}

/** 규격 비율에 맞는 처음 상자(비율값 0~1). imgAspect: 사진의 가로÷세로 */
function defaultBox(aspect, imgAspect) {
  let hf = 0.86, wf = hf * aspect / imgAspect;
  if (wf > 0.94) { wf = 0.94; hf = wf * imgAspect / aspect; }
  return { x: (1 - wf) / 2, y: (1 - hf) * 0.35, w: wf, h: hf };
}

/** 상자 부분을 잘라 규격 크기(300dpi)의 사진으로 만듭니다. */
function cropPhoto(src, b, w, hh) {
  const tw = Math.round(w / 25.4 * DPI), th = Math.round(hh / 25.4 * DPI);
  const sw = Math.max(1, Math.round(b.w * src.width)), sh = Math.max(1, Math.round(b.h * src.height));
  const cut = newCanvas(sw, sh);
  const ctx = cut.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, sw, sh);
  ctx.drawImage(src, Math.round(b.x * src.width), Math.round(b.y * src.height), sw, sh, 0, 0, sw, sh);
  const out = scaleCanvas(cut, tw, th);
  out._srcW = sw;
  free(cut);
  return out;
}

/** 용지 한 장을 그립니다. ppm: 1mm 당 화소 수 */
function drawSheet(canvas, L, photo, ppm, cut) {
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  const pw = Math.round(L.w * ppm), ph = Math.round(L.h * ppm);
  for (const c of L.cells) {
    const x = Math.round(c.x * ppm), y = Math.round(c.y * ppm);
    ctx.drawImage(photo, x, y, pw, ph);
    if (cut) { ctx.strokeStyle = '#9aa5b5'; ctx.lineWidth = Math.max(1, ppm * 0.1); ctx.strokeRect(x, y, pw, ph); }
  }
}

/** 결과 세 가지(인쇄용 PDF · 용지 JPG · 규격 사진 한 장)를 만듭니다. */
async function build(src, box, o, name, progress = () => {}, submitted) {
  const L = sheetLayout(o);
  progress(0.1, uiText('사진을 규격에 맞게 자르는 중'));
  const photo = cropPhoto(src, box, L.w, L.h);
  // The PDF can embed the exact exported JPEG while the layout still uses the full crop.
  const unchanged = submitted && sheetHints.get(submitted) === o.size &&
    box.x === 0 && box.y === 0 && box.w === 1 && box.h === 1;
  const photoBlob = unchanged ? submitted : await density(await canvasBlob(photo, 'image/jpeg', 0.95), DPI);

  progress(0.35, uiText('인쇄용 PDF 만드는 중'));
  const doc = await newPdf();
  const page = doc.addPage([mm(L.W), mm(L.H)]);
  const img = await doc.embedJpg(new Uint8Array(await photoBlob.arrayBuffer()));
  for (const c of L.cells) {
    const r = { x: mm(c.x), y: mm(L.H - c.y - L.h), width: mm(L.w), height: mm(L.h) };
    page.drawImage(img, r);
    if (o.cut) page.drawRectangle({ ...r, borderColor: color('#9aa5b5'), borderWidth: 0.3 });
  }
  const pdf = await savePdf(doc);

  progress(0.7, uiText('용지 한 장 그림 만드는 중'));
  const ppm = DPI / 25.4;
  const sheet = newCanvas(L.W * ppm, L.H * ppm);
  drawSheet(sheet, L, photo, ppm, o.cut);
  const sheetBlob = await density(await canvasBlob(sheet, 'image/jpeg', 0.92), DPI);
  const single = unchanged ? src : photo;
  const dims = [`${sheet.width}×${sheet.height}`, `${single.width}×${single.height}`];
  free(sheet, photo);
  const base = baseName(name), cm = `${L.w / 10}x${L.h / 10}cm`;
  return [
    { name: uiText`${base}_인쇄판.pdf`, bytes: pdf, note: uiText`인쇄용 PDF · ${L.label} · ${cm.replace('x', '×')} ${L.count}장` },
    { name: uiText`${base}_인쇄판.jpg`, blob: sheetBlob, note: uiText`JPG 한 장 (300dpi) · ${dims[0]}px · 사진 인화용` },
    { name: `${base}_${cm}.jpg`, blob: photoBlob, note: uiText`규격 사진 한 장 · ${dims[1]}px · 온라인 제출용` },
  ];
}

export default {
  accept: ACCEPT.image,
  options: FIELDS,
  help: [
    uiText('얼굴 사진 한 장을 넣고 사진 규격(반명함·증명·명함)을 고릅니다.'),
    uiText('사진 위의 상자를 옮기거나 모서리를 끌어, 얼굴이 점선 타원 안에 오도록 맞춥니다.'),
    uiText('‘인쇄판 만들기’를 눌러 PDF를 받고, 인쇄할 때는 꼭 ‘실제 크기(100%)’로 인쇄합니다.'),
  ],
  // 화면 없이 실행(가운데를 자동으로 자름) — 점검용
  async run({ files, opts, progress }) {
    const src = await fileToCanvas(files[0], { maxSide: 5000 });
    const [w, hh] = photoSize(opts);
    return build(src, defaultBox(w / hh, src.width / src.height), opts, files[0].name, progress);
  },

  mount(root, ctx) {
    const st = { file: null, src: null, disp: null, ed: null };
    const stage = h('div', { class: 'im-id' });
    root.append(stage);

    const aspect = () => { try { const [w, hh] = photoSize(form.values); return w / hh; } catch { return 3 / 4; } };
    const keepCrop = () => sheetHints.get(st.file) === form.values.size;
    const resetBox = () => st.ed && st.ed.set([keepCrop() ? { x: 0, y: 0, w: 1, h: 1 }
      : defaultBox(aspect(), st.disp.width / st.disp.height)]);
    const box = () => {
      if (!st.ed.get().length) resetBox();           // 상자를 지웠으면 처음 상자로
      return st.ed.get()[0];
    };

    const form = optionsForm(FIELDS, ctx.preset || {}, (v, id) => {
      if (st.ed && (id === 'size' || id === 'cw' || id === 'ch')) { st.ed.setAspect(aspect()); if (!st.ed.get().length) resetBox(); }
      refresh();
    });

    const guide = h('div', { class: 'panel-h' });
    const photoBox = h('div', { class: 'im-id-stage' });
    const sheetCanvas = h('canvas');
    const info = h('div', { class: 'im-id-info' });
    const runBtn = h('button', { class: 'btn btn-primary btn-lg btn-block', onclick: run }, uiText('인쇄판 만들기'));
    const work = h('div', { class: 'work' },
      h('div', { class: 'work-main' },
        h('div', { class: 'panel' },
          h('div', { class: 'im-id-head' },
            guide,
            h('button', { class: 'btn btn-sm', onclick: () => { resetBox(); refresh(); } }, uiText('상자 처음으로')),
            dropzone({ accept: ACCEPT.image, title: uiText('다른 사진으로 바꾸기'), onFiles: load, compact: true })),
          photoBox),
        h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, uiText('인쇄판 미리 보기')), h('div', { class: 'im-id-sheet' }, sheetCanvas), info)),
      h('aside', { class: 'work-side' },
        h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, uiText('옵션')), form.el,
          h('p', { class: 'note' }, uiText('인쇄할 때 ‘실제 크기(100%)’를 고르세요. ‘용지에 맞춤’으로 인쇄하면 사진 크기가 달라집니다.')),
          runBtn)));
    const big = dropzone({ accept: ACCEPT.image, title: uiText('증명사진으로 쓸 사진을 골라 주세요'), hint: uiText('정면 얼굴 사진 한 장을 넣으세요. 여기로 끌어다 놓거나 눌러서 고릅니다.'), onFiles: load });

    const refresh = debounce(() => {
      if (!st.disp || !ctx.active) return;
      try {
        const L = sheetLayout(form.values);
        const b = box();
        const ppm = 4;
        sheetCanvas.width = Math.round(L.W * ppm); sheetCanvas.height = Math.round(L.H * ppm);
        const small = newCanvas(L.w * ppm, L.h * ppm);
        small.getContext('2d').drawImage(st.disp, b.x * st.disp.width, b.y * st.disp.height, b.w * st.disp.width, b.h * st.disp.height, 0, 0, small.width, small.height);
        drawSheet(sheetCanvas, L, small, ppm, form.values.cut);
        free(small);
        const need = Math.round(L.w / 25.4 * DPI), have = Math.round(b.w * st.src.width);
        fill(info, h('b', null, uiText`${L.label} · ${L.w / 10}×${L.h / 10}cm 사진 ${L.count}장`),
          L.count < L.max ? uiText` (최대 ${L.max}장)` : '',
          have < need * 0.6 ? h('div', { class: 'note warn', style: { marginTop: '8px' } }, uiText`고른 부분이 작아서(${have}px) 인쇄하면 흐릴 수 있습니다. 상자를 키우거나 더 큰 사진을 써 주세요.`) : null);
        runBtn.disabled = false;
      } catch (e) {
        fill(info, h('div', { class: 'note warn' }, describeError(e)));
        sheetCanvas.width = sheetCanvas.height = 1;
        runBtn.disabled = true;
      }
    }, 60);

    async function load(files) {
      const f = filterAccept(files, ACCEPT.image)[0];
      if (!f) return toast(uiText('이미지 파일을 넣어 주세요.'), 'warn');
      try {
        const src = await fileToCanvas(f, { maxSide: 5000 });
        if (!ctx.active) return free(src);
        st.ed?.destroy();
        st.ed = null;
        free(st.src, st.disp);
        const sheet = sheetHints.get(f);
        if (sheet) form.set('size', sheet);
        guide.textContent = sheet
          ? (english ? 'Check print size and framing before printing.'
            : '사진 비율에 맞춘 인쇄 크기예요. 구도와 실제 크기를 확인하세요.')
          : uiText('얼굴이 점선 타원 안에 오도록 상자를 맞추세요');
        st.file = f; st.src = src;
        st.disp = src.width > 1100 || src.height > 1100 ? fitCanvas(src, 1100) : cloneCanvas(src);
        // 화면에 보일 크기: 높이 520px 을 넘지 않게
        st.disp.style.width = Math.round(Math.min(st.disp.width, 520 * st.disp.width / st.disp.height)) + 'px';
        const holder = h('div', { class: 'box-stage' }, st.disp);
        fill(photoBox, holder);
        fill(stage, work);
        st.ed = boxEditor(holder, { multiple: false, aspect: aspect(), cls: 'dim', onChange: () => refresh() });
        resetBox();
        refresh();
      } catch (e) { toast(describeError(e), 'error', 5000); }
    }

    async function run() {
      if (!form.validate()) return;
      try {
        const b = box();
        const outputs = await withProgress(stage, p => build(st.src, b, { ...form.values }, st.file.name, p, st.file), uiText('인쇄판을 만들고 있어요…'));
        showResult(stage, {
          outputs, inputs: [st.file], ctx,
          note: uiText('PDF는 ‘실제 크기(100%)’로 인쇄하세요. JPG 한 장은 사진 인화(4×6 등)를 맡길 때, 규격 사진 한 장은 온라인 제출용으로 쓰기 좋습니다.'),
          onBack: () => { fill(stage, work); refresh(); },
          onReset: () => fill(stage, big),
        });
        ctx.done && ctx.done();
      } catch (e) { console.error(e); toast(describeError(e), 'error', 6000); }
    }

    // 화면 어디에 놓거나 붙여 넣어도 사진이 바뀌게
    root.addEventListener('dragover', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
    root.addEventListener('drop', e => { if (e.dataTransfer && e.dataTransfer.files.length) { e.preventDefault(); load([...e.dataTransfer.files]); } });
    const onPaste = e => { const fs = filterAccept([...(e.clipboardData?.files || [])], ACCEPT.image); if (fs.length) { e.preventDefault(); load(fs); } };
    document.addEventListener('paste', onPaste);
    ctx.onCleanup(() => { document.removeEventListener('paste', onPaste); free(st.src, st.disp); });

    fill(stage, big);
    if (ctx.initialFiles && ctx.initialFiles.length) load(ctx.initialFiles);
  },
};
