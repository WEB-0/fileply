import { pageRanges } from '../core/pdf-report.js';
import { findMatches, hasText, reviewPatterns, verifyRasterPages } from '../core/pdf-review.js';
import { paintedGlyphs, runCorners } from '../core/pdf-glyphs.js';
import { recheckPdf, sourceLimit } from '../core/pdf-limit.js';
import { english, localize, uiText } from '../lang.js';
// 개인정보 가리기 — 상자로 가린 쪽은 통째로 이미지로 바꿔서, 가려진 글자가 파일에 남지 않게 합니다.
import { h, fill, icon, toast, confirmBox, clamp } from '../core/dom.js';
import { ACCEPT, UserError, baseName, describeError, filterAccept, isPdfFile, tick } from '../core/files.js';
import { openDoc, renderPage, loadPdf, newPdf, savePdf, embedCanvas } from '../core/pdf.js';
import { dropzone, withProgress, showResult } from '../core/ui.js';
import { boxEditor } from '../core/boxes.js';
import { thumbStrip } from './_ed-pages.js';

const t = (ko, en) => english ? localize(en) : ko;

// 자주 가리는 정보의 모양. g: 가릴 부분의 묶음 번호(없으면 전체)
const PATTERNS = [
  ...reviewPatterns().map(p => ({ ...p, label: uiText(p.label) })),
  { id: 'account', label: uiText('계좌번호'), re: /\d{2,6}-\d{2,6}-\d{2,8}(?:-\d{1,4})?(?!\d)/g, skip: m => /^(19|20)\d\d-(0?[1-9]|1[0-2])-(0?[1-9]|[12]\d|3[01])$/.test(m) },
];
const esc = c => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 한 쪽에서 정규식에 맞는 곳의 상자(0~1 비율)를 찾습니다. turn 은 쪽을 더 돌려 놓은 각도입니다. → { boxes, count, hasText } */
async function findOnPage(doc, n, regs, turn) {
  const page = await doc.getPage(n);
  try {
    const vp = page.getViewport({ scale: 1, rotation: (page.rotate + turn) % 360 });
    const { items, styles } = await page.getTextContent();
    const found = findMatches(items, regs).flat();
    // 글자 위치를 읽지 못하면 runCorners 가 그 글 조각 전체를 가립니다.
    const glyphs = found.length ? await paintedGlyphs(page, window.pdfjsLib).catch(() => []) : [];
    const boxes = [];
    for (const match of found) for (const [run, [first, last]] of match) {
      const pts = runCorners(run, first, last, glyphs, styles[run.fontName]?.vertical).map(p => vp.convertToViewportPoint(...p));
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      const x0 = clamp(Math.min(...xs) / vp.width, 0, 1), x1 = clamp(Math.max(...xs) / vp.width, 0, 1);
      const y0 = clamp(Math.min(...ys) / vp.height, 0, 1), y1 = clamp(Math.max(...ys) / vp.height, 0, 1);
      if (x1 - x0 > 0.001 && y1 - y0 > 0.001) boxes.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    }
    return { boxes: mergeBoxes(boxes), count: found.length, hasText: hasText(items) };
  } finally { page.cleanup(); }
}

// 같은 줄에서 맞붙은 상자는 하나로 합칩니다.
function mergeBoxes(list) {
  const out = [];
  for (const b of list.sort((p, q) => p.y - q.y || p.x - q.x)) {
    const a = out.find(o => Math.min(o.y + o.h, b.y + b.h) - Math.max(o.y, b.y) > Math.min(o.h, b.h) * 0.6
      && b.x <= o.x + o.w + 0.012 && b.x + b.w >= o.x - 0.012);
    if (a) {
      const x1 = Math.max(a.x + a.w, b.x + b.w), y1 = Math.max(a.y + a.h, b.y + b.h);
      a.x = Math.min(a.x, b.x); a.y = Math.min(a.y, b.y); a.w = x1 - a.x; a.h = y1 - a.y;
    } else out.push({ ...b });
  }
  return out;
}
const sameBox = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.w - b.w) + Math.abs(a.h - b.h) < 0.004;

/** 쪽을 시계 방향으로 돌린 뒤의 상자 자리 */
function turnedBox({ x, y, w, h }, turn) {
  if (turn === 90) return { x: 1 - y - h, y: x, w: h, h: w };
  if (turn === 180) return { x: 1 - x - w, y: 1 - y - h, w, h };
  if (turn === 270) return { x: y, y: 1 - x - w, w: h, h: w };
  return { x, y, w, h };
}
/** 두 상자를 함께 덮는 상자. 둘이 거의 같은 자리에 있을 때만 줍니다. */
function bothBoxes(a, b) {
  const size = o => Math.max(0, o.w) * Math.max(0, o.h), x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), x1 = Math.max(a.x + a.w, b.x + b.w), y1 = Math.max(a.y + a.h, b.y + b.h);
  const common = size({ w: Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h: Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) });
  return common > 0.7 * (size(a) + size(b) - common) ? { x, y, w: x1 - x, h: y1 - y } : null;
}
/** 이미 있는 상자들이 이 자리를 빈틈없이 덮고 있는지 */
function isCovered(b, list) {
  const parts = Array.from({ length: 24 }, (_, i) => (i + 0.5) / 24);
  return parts.every(v => parts.every(u => list.some(o => {
    const x = b.x + b.w * u, y = b.y + b.h * v;
    return x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.h;
  })));
}

// 쪽 목록에 없는 쪽(링크·양식을 따라 딸려 온 것)과 어디에서도 닿지 않는 것을 지웁니다.
// 가린 쪽의 원래 내용이 파일 안에 남지 않게 하려는 마지막 점검입니다.
function sweep(out) {
  const L = window.PDFLib, c = out.context;
  const pages = new Set(out.getPages().map(p => p.ref));
  const Type = L.PDFName.of('Type'), Page = L.PDFName.of('Page');
  for (const [ref, obj] of c.enumerateIndirectObjects()) {
    if (obj instanceof L.PDFDict && obj.get(Type) === Page && !pages.has(ref)) c.delete(ref);
  }
  const seen = new Set(), stack = Object.values(c.trailerInfo).filter(Boolean);
  while (stack.length) {
    const o = stack.pop();
    if (o instanceof L.PDFRef) {
      if (seen.has(o)) continue;
      seen.add(o);
      const v = c.lookup(o);
      if (v) stack.push(v);
    } else if (o instanceof L.PDFDict) for (const [, v] of o.entries()) stack.push(v);
    else if (o instanceof L.PDFArray) for (const v of o.asArray()) stack.push(v);
    else if (o instanceof L.PDFStream) stack.push(o.dict);
  }
  for (const [ref] of c.enumerateIndirectObjects()) if (!seen.has(ref)) c.delete(ref);
}

async function mount(root, ctx) {
  const host = h('div', { class: 'ed-rd' });
  root.append(host);
  // turns: 쪽마다 더 돌려 놓은 각도, auto: 다른 쪽을 따라 자동으로 넣은 상자, doubt: 자동으로 넣은 자리가 확실하지 않은 까닭,
  // seen: 그 쪽을 열어 봤는지, fixed: 방향을 손으로 정한 쪽인지, from: 마지막으로 따라 한 쪽
  const st = { file: null, doc: null, pageNo: 1, boxes: [], turns: [], auto: [], doubt: [], seen: [], fixed: [], from: 0, color: 'black', dpi: 200, all: false, rrnBack: false, token: 0 };
  let strip = null, ed = null, ui = null, before = null;

  const total = () => st.boxes.reduce((a, l) => a + l.length, 0);
  const marks = () => { const { boxes, turns, auto, doubt, seen, fixed, from } = st; return { boxes, turns, auto, doubt, seen, fixed, from }; };
  function close() {
    if (ed) ed.destroy();
    if (strip) strip.destroy();
    if (st.doc) st.doc.destroy();
    ed = strip = ui = null; st.doc = null;
  }
  ctx.onCleanup(close);
  ctx.shareForm?.(() => st.doc ? [st.file] : [], () => {
    const { file, pageNo, color, dpi, all, rrnBack } = st;
    return { file: st.doc && file, pageNo, ...marks(), color, dpi, all, rrnBack };
  });

  function showStart() {
    fill(host, dropzone({ accept: ACCEPT.pdf, title: uiText('PDF를 골라 주세요'), hint: uiText('이름·주민등록번호·연락처 등을 가릴 PDF를 여기로 끌어다 놓거나 눌러서 고르세요'), onFiles: fs => load(fs[0]) }));
  }

  async function load(file) {
    try {
      const doc = await withProgress(host, () => openDoc(file), uiText('PDF를 여는 중…'));
      if (!ctx.active) { doc.destroy(); return; }
      close();
      const each = valueOf => Array.from({ length: doc.numPages }, valueOf);
      before = null;
      Object.assign(st, { file, doc, pageNo: 1, boxes: each(() => []), turns: each(() => 0), auto: each(() => []), doubt: each(() => ''), seen: each(() => false), fixed: each(() => false), from: 0 });
      const review = ctx.modeDrafts?.get('reviewPages');
      const kept = ctx.modeDrafts?.get(ctx.id);
      if (kept?.file === file) Object.assign(st, kept);
      else if (review?.file === file) st.pageNo = review.hits[0];
      build();
      await goPage(st.pageNo);
    } catch (e) { toast(describeError(e), 'error'); }
  }

  const pattern = p => p.id === 'rrn' && st.rrnBack ? { ...p, group:3 } : p;

  function reviewBar(u) {
    const review = ctx.modeDrafts?.get('reviewPages');
    if (review?.file !== st.file || !review.hits.length) return null;
    const groups = new Map(review.hits.map(n => [n, []]));
    for (const p of PATTERNS) {
      for (const n of review.pages[p.id] || []) groups.get(n)?.push(p);
    }
    const label = t('감지된 쪽', 'Flagged pages');
    const picker = h('select', { class:'inp', 'aria-label':label,
      onchange: () => goPage(Number(picker.value)) },
      h('option', { value:'', disabled:true }, label),
      [...groups].map(([n, list]) => h('option', { value:n },
        n + t('쪽 · ', ' · ') + list.map(p => p.label).join(', '))));
    const suggest = h('button', { class:'btn btn-sm', type:'button', disabled:true,
      onclick() {
        const list = groups.get(st.pageNo);
        if (list?.length) search(list.map(pattern), list.map(p => p.label).join(', '), st.pageNo);
      } }, t('이 쪽에 상자 표시', 'Suggest boxes on this page'));
    u.markReview = (n, ready) => {
      picker.value = groups.has(n) ? String(n) : '';
      suggest.disabled = !ready || !groups.has(n);
    };
    return h('div', { class:'toolbar review-pages' }, h('span', { class:'count' }, label), picker, suggest,
      h('span', { class:'hint' }, t('상자 위치는 추정치예요. 빠지거나 덜 가려진 곳은 직접 조정하세요.',
        'Box positions are estimates. Check for missed or partially covered text and adjust before saving.')));
  }

  function build() {
    const u = ui = {};
    u.pageLab = h('span', { class: 'count' });
    u.here = h('span', { class: 'chip ed-rd-chip' });
    u.all = h('span', { class: 'chip ed-rd-chip' });
    u.prev = h('button', { class: 'icon-btn sm', type: 'button', 'aria-label': uiText('앞쪽'), title: uiText('앞쪽'), onclick: () => goPage(st.pageNo - 1) }, icon('arrowL'));
    u.next = h('button', { class: 'icon-btn sm', type: 'button', 'aria-label': uiText('뒤쪽'), title: uiText('뒤쪽'), onclick: () => goPage(st.pageNo + 1) }, icon('arrowR'));
    u.stageBox = h('div', { class: 'ed-rd-stage' });
    u.said = h('div', { class: 'note ed-rd-said', role: 'status', hidden: true });
    u.why = h('p', { class: 'note warn', role: 'status', hidden: true });
    strip = thumbStrip(st.doc, { onPick: goPage, turnOf: n => st.turns[n - 1], overlay: boxesOnThumb });
    strip.el.classList.add('row-strip');
    const multi = st.doc.numPages > 1;
    if (multi) import('./_same-place.js').catch(() => {});   // 누르면 바로 시작하도록 미리 받아 둡니다.
    u.turn = h('button', { class: 'icon-btn sm', type: 'button', 'aria-label': uiText('이 쪽 돌리기'), title: uiText('이 쪽 돌리기'), onclick: turnPage }, icon('rotate'));
    u.repeat = multi ? h('button', { class: 'btn btn-sm', type: 'button', title: uiText('이 쪽에서 가린 칸을 다른 쪽에서도 찾아 가려요. 거꾸로 들어간 쪽은 돌려서 맞춰요.'), onclick: () => repeat() }, icon('files'), uiText('다른 쪽에도 똑같이')) : null;
    const bar = h('div', { class: 'toolbar sticky' }, u.prev, u.pageLab, u.next, u.turn, h('span', { class: 'sep' }), u.here, u.all, h('span', { class: 'spacer' }), u.repeat,
      h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { change(st.pageNo, []); ed?.set([]); } }, uiText('이 쪽 지우기')),
      h('button', { class: 'btn btn-sm btn-danger', type: 'button', onclick: clearAll }, icon('trash'), uiText('모두 지우기')));

    // 글자 찾아 가리기
    const q = h('input', { class: 'inp', type: 'text', placeholder: uiText('예: 홍길동'), 'aria-label': uiText('가릴 글자'), onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); findText(); } } });
    const findText = () => {
      const t = q.value.replace(/\s+/g, '');
      if (!t) return toast(uiText('가릴 글자를 적어 주세요.'), 'warn');
      search([{ re: new RegExp([...t].map(esc).join('\\s*'), 'gi') }], `“${q.value.trim()}”`);
    };
    const seg = (key, choices) => {
      const el = h('div', { class: 'seg' });
      const draw = () => fill(el, choices.map(([v, lab]) => h('button', { class: 'seg-b' + (st[key] === v ? ' on' : ''), type: 'button', onclick: () => { st[key] = v; draw(); look(); } }, lab)));
      draw();
      return el;
    };
    const check = (key, label, hint) => h('label', { class: 'field field-check' },
      h('input', { type: 'checkbox', checked: st[key], onchange: e => { st[key] = e.target.checked; } }), h('span', { class: 'switch' }),
      h('span', null, label, hint ? h('span', { class: 'hint', style: { display: 'block' } }, hint) : null));
    const side = h('aside', { class: 'work-side' }, h('div', { class: 'panel' },
      h('div', { class: 'form' },
        h('div', { class: 'panel-h', style: { margin: 0 } }, uiText('글자 찾아 가리기')),
        h('div', { class: 'field' }, h('div', { class: 'row ed-rd-find' }, q, h('button', { class: 'btn', type: 'button', onclick: findText }, icon('search'), t('찾기', 'Search'))),
          h('p', { class: 'hint' }, uiText('모든 쪽에서 찾아 상자를 올려 줍니다. 저장하기 전에 눈으로 한 번 확인하세요.'))),
        h('div', { class: 'field' }, h('div', { class: 'lab' }, uiText('한 번에 찾기')),
          h('div', { class: 'row ed-rd-pats' }, PATTERNS.map(p => h('button', { class: 'chip', type: 'button', onclick: () => search([pattern(p)], p.label) }, p.label)))),
        check('rrnBack', uiText('주민등록번호는 뒤 7자리만 가리기')),
        h('div', { class: 'form-h' }, uiText('저장 옵션')),
        sourceLimit(ctx, st.file) ? h('p', { class:'hint' },
          t('저장 후 용량 확인 · ', 'Check size after saving · ') + sourceLimit(ctx, st.file) + ' MB') : null,
        h('div', { class: 'field' }, h('div', { class: 'lab' }, uiText('가리개 색')), seg('color', [['black', uiText('검정')], ['white', uiText('흰색')]])),
        h('div', { class: 'field' }, h('div', { class: 'lab' }, uiText('가린 쪽의 해상도')), seg('dpi', [[150, '150'], [200, '200'], [300, '300 dpi']])),
        check('all', uiText('모든 쪽을 이미지로 바꾸기'), uiText('가리지 않은 쪽의 글자도 복사할 수 없게 됩니다.'))),
      h('p', { class: 'note warn' }, t('상자가 있는 쪽은 이미지로 바뀌어요. 상자 밖의 정보나 문서 속성은 남을 수 있어요.',
        'Pages with boxes become images. Information outside the boxes and document metadata may remain.')),
      h('button', { class: 'btn btn-primary btn-lg btn-block', type: 'button', onclick: save }, uiText('가려서 저장하기')),
      h('button', { class: 'btn btn-sm btn-ghost btn-block', type: 'button', style: { marginTop: '8px' }, onclick: changeFile }, icon('file'), uiText('다른 파일'))));
    u.work = h('div', { class: 'work' }, h('div', { class: 'work-main' }, reviewBar(u), bar, u.said, multi ? strip.el : null,
      h('div', { class: 'panel ed-rd-panel' }, h('p', { class: 'hint' }, uiText('가릴 곳을 끌어서 상자를 그리세요. 상자는 옮기거나 크기를 바꿀 수 있고, × 를 누르면 지워집니다.'),
        multi ? ' ' + uiText('한 쪽을 다 가렸으면 ‘다른 쪽에도 똑같이’를 누르세요.') : null), u.why, u.stageBox)), side);
    fill(host, u.work);
  }

  function look() { if (ed) ed.el.classList.toggle('ed-white', st.color === 'white'); strip?.refreshObjects(); }
  function counts() {
    if (!ui) return;
    const here = st.boxes[st.pageNo - 1].length, pagesWith = st.boxes.filter(l => l.length).length;
    ui.here.textContent = uiText`이 쪽 ${here}곳`;
    ui.all.textContent = uiText`전체 ${total()}곳 · ${pagesWith}쪽`;
    ui.repeat?.classList.toggle('btn-primary', here > 0);
    st.boxes.forEach((l, i) => { const isNew = !!st.doubt[i] && !st.seen[i]; strip.setBadge(i + 1, isNew ? uiText('확인 필요') : l.length || '', isNew); });
    strip.refreshObjects();
  }

  /** 작은 그림에도 가린 곳을 보여 줍니다. */
  function boxesOnThumb(n, { width, height }) {
    const draw = (tag, attrs, ...kids) => { const el = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); el.append(...kids); return el; };
    return st.boxes[n - 1].length && draw('svg', { class: 'ed-rd-marks' + (st.color === 'white' ? ' white' : ''), viewBox: `0 0 ${width} ${height}`, 'aria-hidden': 'true' },
      ...st.boxes[n - 1].map(b => draw('rect', { x: b.x * width, y: b.y * height, width: b.w * width, height: b.h * height })));
  }

  /** 상자를 손으로 고쳤습니다. 되돌리면 고친 것도 사라지므로 더는 되돌리지 않습니다. */
  function change(n, list) {
    st.boxes[n - 1] = list;
    st.doubt[n - 1] = '';
    keepNow();
    counts();
  }
  function keepNow() {
    before = null;
    const undo = ui?.said.querySelector('[data-undo]');
    if (undo) undo.disabled = true;
  }
  function say(...kids) {
    ui.said.hidden = !kids.length;
    fill(ui.said, kids);
  }

  async function goPage(n) {
    n = clamp(n, 1, st.doc.numPages);
    st.pageNo = n;
    const token = ++st.token, u = ui;
    u.pageLab.textContent = `${n} / ${st.doc.numPages}`;
    u.prev.disabled = n <= 1; u.next.disabled = n >= st.doc.numPages;
    u.markReview?.(n, false);
    if (ed) { ed.destroy(); ed = null; }
    fill(u.stageBox);
    st.seen[n - 1] = true;
    const why = st.doubt[n - 1];
    u.why.hidden = !why;
    u.why.textContent = !why ? '' : why === 'turn' ? uiText('이 쪽은 어느 방향인지 확실하지 않아요. 방향이 다르면 ↻를 눌러 돌리세요. 상자도 다시 맞춰요.')
      : st.boxes[n - 1].length ? uiText('이 쪽은 가릴 자리가 확실하지 않아요. 빠진 곳이 있으면 상자를 더 그려 주세요.')
        : uiText('이 쪽에서는 같은 곳을 찾지 못해 가리지 않았어요. 가릴 곳이 있으면 직접 그려 주세요.');
    strip.setCurrent(n);
    counts();
    try {
      const w = Math.max(320, Math.min(u.stageBox.clientWidth || 760, 900));
      const c = await renderPage(st.doc, n, { width: Math.round(w * Math.min(window.devicePixelRatio || 1, 2)), turn: st.turns[n - 1] });
      if (token !== st.token || ui !== u) { c.width = c.height = 0; return; }
      const stage = h('div', { class: 'box-stage' }, c);
      fill(u.stageBox, stage);
      ed = boxEditor(stage, { multiple: true, cls: 'dark', onChange: list => change(st.pageNo, list) });
      ed.set(st.boxes[n - 1]);
      u.markReview?.(n, true);
      look();
    } catch (e) { if (token === st.token) toast(describeError(e), 'error'); }
  }

  /** 쪽과 그 쪽의 상자를 함께 돌립니다. */
  function turnBy(n, turn) {
    if (!turn) return;
    st.turns[n - 1] = (st.turns[n - 1] + turn) % 360;
    for (const list of [st.boxes, st.auto]) list[n - 1] = list[n - 1].map(b => turnedBox(b, turn));
    strip.redraw(n);
  }
  async function turnPage() {
    const n = st.pageNo, isUnknown = st.doubt[n - 1] === 'turn';
    turnBy(n, 90);
    st.fixed[n - 1] = true;
    keepNow();
    const shown = goPage(n), token = st.token;
    await shown;
    if (!isUnknown || !st.boxes[st.from - 1]?.length) return;
    // 방향을 몰라 자리를 잘못 잡았을 수 있으니, 돌려 놓은 방향으로 다시 찾습니다. 두 번 누를 수 있어 잠깐 기다립니다.
    await new Promise(done => setTimeout(done, 600));
    if (ctx.active && token === st.token) await repeat(st.from, [n]);
  }

  /** 한 쪽에서 가린 곳을 다른 쪽에서도 찾아 가립니다. 쪽이 돌아갔거나 밀렸거나 표의 길이가 달라도 같은 칸을 찾습니다. */
  async function repeat(from = st.pageNo, pages = st.boxes.map((_, i) => i + 1).filter(n => n !== from)) {
    const boxes = st.boxes[from - 1];
    if (!boxes.length) return toast(uiText('먼저 이 쪽에 상자를 그려 주세요.'), 'warn');
    let stopped = false;
    const check = () => { if (stopped || !ctx.active) throw new DOMException('Stopped', 'AbortError'); };
    try {
      const found = await withProgress(host, async progress => {
        const { pictureOf, repeatBoxes } = await import('./_same-place.js');
        const pictureAt = async n => {
          const canvas = await renderPage(st.doc, n, { dpi: 150, maxPixels: 8e6, turn: st.turns[n - 1] });
          return pictureOf(canvas, canvas._pt.scale);
        };
        const first = await pictureAt(from), list = [];
        for (const [i, n] of pages.entries()) {
          progress(i / pages.length, uiText`${i + 1} / ${pages.length}쪽에서 찾는 중`);
          await tick();
          check();
          const page = await pictureAt(n);
          // 손으로 돌린 쪽은 그 방향을 먼저 믿습니다.
          let hit = st.fixed[n - 1] ? repeatBoxes(first, boxes, page, 0) : null;
          if (!hit || hit.doubt && pages.length > 1) {
            const free = repeatBoxes(first, boxes, page);
            if (!hit?.boxes.length || !free.doubt) hit = free;
          }
          list.push({ n, ...hit });
        }
        return list;
      }, uiText('다른 쪽에서 같은 곳을 찾는 중…'), () => { stopped = true; });
      check();
      const old = structuredClone(marks()), covered = [], turned = [], unsure = [];
      for (const { n, turn, boxes: places, doubt } of found) {
        const i = n - 1;
        // 찾지 못한 쪽에 이미 상자가 있으면 그대로 둡니다.
        if (!places.length) { if (doubt && !st.boxes[i].length) { st.doubt[i] = doubt; unsure.push(n); } continue; }
        turnBy(n, turn);
        // 손으로 그린 상자는 남기고, 전에 자동으로 넣은 것만 바꿉니다. 손으로 그린 것과 거의 같은 자리면 둘을 합칩니다.
        const own = st.boxes[i].filter(b => !st.auto[i].some(o => sameBox(o, b))), fresh = [];
        for (const b of places) {
          const at = own.findIndex(o => bothBoxes(o, b));
          if (at >= 0) own[at] = bothBoxes(own[at], b);
          else if (!isCovered(b, own)) fresh.push(b);
        }
        st.auto[i] = fresh;
        st.boxes[i] = [...own, ...fresh];
        st.doubt[i] = doubt;
        covered.push(n);
        if (turn) turned.push(n);
        if (doubt) unsure.push(n);
      }
      for (const n of pages) st.seen[n - 1] = false;
      st.from = from;
      if (pages.includes(st.pageNo)) await goPage(st.pageNo);
      else counts();
      if (!covered.length && !unsure.length) { say(); return toast(uiText('다른 쪽에 더 가릴 곳이 없어요.'), 'warn'); }
      before = old;
      say(h('span', null, [
        covered.length && uiText`${pageRanges(covered)}쪽도 똑같이 가렸어요.`,
        turned.length && uiText`${pageRanges(turned)}쪽은 방향이 달라서 돌려 맞췄어요.`,
        unsure.length && uiText`${pageRanges(unsure)}쪽은 확실하지 않으니 꼭 확인하세요.`,
        uiText('저장하기 전에 한 쪽씩 살펴보세요.'),
      ].filter(Boolean).join(' ')),
      unsure.length ? h('button', { class: 'btn btn-sm', type: 'button', onclick: () => goPage(unsure[0]) }, uiText`${unsure[0]}쪽 열기`) : null,
      h('button', { class: 'btn btn-sm', type: 'button', dataset: { undo: '1' }, onclick: undo }, icon('undo'), uiText('되돌리기')));
      if (!pages.includes(st.pageNo)) window.scrollTo({ top: 0 });
    } catch (e) { if (ctx.active && e.name !== 'AbortError') { console.error(e); toast(describeError(e), 'error'); } }
  }
  async function undo() {
    if (!before) return;
    const turned = st.turns.flatMap((turn, i) => turn === before.turns[i] ? [] : [i + 1]);
    Object.assign(st, before);
    before = null;
    say();
    for (const n of turned) strip.redraw(n);
    await goPage(st.pageNo);
  }
  async function clearAll() {
    if (!total()) return;
    if (!(await confirmBox(uiText('모두 지우기'), uiText('모든 쪽의 상자를 지울까요?'), uiText('모두 지우기'), true))) return;
    st.boxes = st.boxes.map(() => []);
    st.doubt = st.doubt.map(() => '');
    keepNow();
    say();
    if (ed) ed.set([]);
    counts();
  }

  async function search(regs, label, onlyPage) {
    try {
      let found = 0, blank = 0, pagesHit = 0;
      await withProgress(host, async progress => {
        const N = st.doc.numPages;
        for (let n = onlyPage || 1; n <= (onlyPage || N); n++) {
          if (n % 5 === 1) { progress((n - 1) / N, uiText`${n} / ${N}쪽에서 찾는 중`); await tick(); }
          const r = await findOnPage(st.doc, n, regs, st.turns[n - 1]);
          if (!r.hasText) blank++;
          const list = st.boxes[n - 1];
          let added = 0;
          for (const b of r.boxes) if (!list.some(o => sameBox(o, b))) { list.push(b); added++; }
          if (added) pagesHit++;
          found += r.count;
        }
      }, uiText('글자를 찾는 중…'));
      if (ed) ed.set(st.boxes[st.pageNo - 1]);
      if (found) keepNow();
      counts();
      const scan = blank ? uiText` 글자가 없는 쪽(스캔)이 ${blank}쪽 있습니다. 그런 쪽은 상자를 직접 그리거나 ‘글자 인식(OCR)’을 먼저 하세요.` : '';
      if (found) {
        toast(uiText`${label} ${found}곳을 찾았습니다.` + scan, 'ok', scan ? 6000 : 3200);
        const first = st.boxes.findIndex(l => l.length);
        if (!onlyPage && !st.boxes[st.pageNo - 1].length && first >= 0) goPage(first + 1);
      } else toast(uiText`${label}: 찾지 못했습니다.` + (scan || uiText(' 스캔한 문서라면 상자를 직접 그려 주세요.')), 'warn', 6000);
    } catch (e) { console.error(e); toast(describeError(e), 'error'); }
  }

  async function exportPdf(progress, check = () => {}) {
    const N = st.doc.numPages;
    const raster = st.boxes.map(l => st.all || l.length > 0);
    const src = await loadPdf(st.file);
    const out = await newPdf();
    const plain = raster.map((r, i) => (r ? -1 : i)).filter(i => i >= 0);
    const copied = plain.length ? await out.copyPages(src, plain) : [];
    const fillColor = st.color === 'white' ? '#ffffff' : '#000000';
    let ci = 0;
    for (let i = 0; i < N; i++) {
      check();
      progress(i / N, uiText`${i + 1} / ${N}쪽 처리 중`);
      if (!raster[i]) {
        const page = copied[ci++];
        if (st.turns[i]) page.setRotation(window.PDFLib.degrees((page.getRotation().angle + 360 + st.turns[i]) % 360));
        out.addPage(page);
        continue;
      }
      const canvas = await renderPage(st.doc, i + 1, { dpi: st.dpi, turn: st.turns[i] });
      try {
        check();
        const x = canvas.getContext('2d');
        x.fillStyle = fillColor;
        for (const b of st.boxes[i]) {
          x.fillRect(Math.floor(b.x * canvas.width) - 1, Math.floor(b.y * canvas.height) - 1, Math.ceil(b.w * canvas.width) + 2, Math.ceil(b.h * canvas.height) + 2);
        }
        const img = await embedCanvas(out, canvas, { format: 'jpeg', quality: 0.86 });
        const { width, height } = canvas._pt;
        out.addPage([width, height]).drawImage(img, { x: 0, y: 0, width, height });
      } finally { canvas.width = canvas.height = 0; }
      await tick();
    }
    // 문서 정보(제목 등)는 그대로 옮깁니다.
    for (const k of ['Title', 'Author', 'Subject', 'Keywords', 'Creator']) {
      try { const v = src['get' + k](); if (v) out['set' + k](k === 'Keywords' ? [v] : v); } catch { /* 없으면 넘어감 */ }
    }
    progress(1, uiText('저장 중'));
    check();
    await out.flush();
    sweep(out);
    return savePdf(out);
  }

  async function save() {
    if (!total() && !st.all) return toast(uiText('가릴 곳에 상자를 먼저 그려 주세요.'), 'warn');
    const review = ctx.modeDrafts?.get('reviewPages');
    const missed = review?.file === st.file ? review.hits.filter(n => !st.boxes[n-1].length) : [];
    if (missed.length) {
      const proceed = await confirmBox(t('상자가 없는 쪽이 있어요', 'Flagged pages without boxes'),
        uiText`검사에서 찾은 ${pageRanges(missed)}쪽에 상자가 없어요. 그대로 저장하면 내용이 보일 수 있어요. 취소하면 첫 번째 해당 쪽을 열어요.`,
        t('그대로 저장', 'Save anyway'), true);
      if (!ctx.active) return;
      if (!proceed) return goPage(missed[0]);
    }
    const unseen = st.doubt.flatMap((why, i) => why && !st.seen[i] ? [i + 1] : []);
    if (unseen.length) {
      const proceed = await confirmBox(uiText('확인하지 않은 쪽이 있어요'),
        uiText`${pageRanges(unseen)}쪽은 가릴 자리가 확실하지 않아요. 그대로 저장하면 이름이나 번호가 보일 수 있어요. 취소하면 그 쪽을 열어요.`, t('그대로 저장', 'Save anyway'), true);
      if (!ctx.active) return;
      if (!proceed) return goPage(unseen[0]);
    }
    const marked = st.boxes.flatMap((list, i) => list.length ? [i+1] : []);
    const raster = st.all ? st.boxes.map((_,i) => i+1) : marked;
    let stopped = false;
    const check = () => {
      if (stopped || !ctx.active) throw new DOMException('Stopped', 'AbortError');
    };
    try {
      const bytes = await withProgress(host, async progress => {
        const data = await exportPdf((p, text) => progress(0.9*p, text), check);
        check();
        const doc = await openDoc(data, { promptPassword:false });
        try {
          check();
          const valid = await verifyRasterPages(doc, st.boxes.length, raster, async (i, count) => {
            progress(0.9 + 0.1*i/count, t('저장본 확인 중 ', 'Checking copy ') + (i+1) + ' / ' + count);
            if (i % 5 === 0) await tick();
            check();
          });
          if (!valid) throw new UserError(t('저장본의 쪽 수나 글자층을 확인하지 못했어요. 상자와 원본을 확인하세요.',
            'The page count or text layer check failed. Review the original and the boxes.'));
          return data;
        } finally { await doc.destroy(); }
      }, uiText('가리는 중…'), () => { stopped = true; });
      check();
      const work = ui.work;
      const masked = marked.length ? uiText`${pageRanges(marked)}쪽에 가리개를 넣었어요.` + ' '
        + (marked.length < st.boxes.length ? uiText('나머지 쪽에는 가리개가 없어요.') + ' ' : '') : '';
      const note = masked + t('이미지로 바꾼 쪽에서 글자가 추출되지 않았어요. 원본과 비교해 가린 범위를 확인하세요.',
        'No text was extracted from rasterized pages. Compare the copy with the original to check coverage.');
      showResult(host, {
        outputs: recheckPdf({ name: baseName(st.file.name) + uiText('_가림.pdf'), bytes,
          markedPages:marked, turns:[...st.turns] }, sourceLimit(ctx, st.file)),
        inputs: [st.file], ctx, note,
        backLabel: uiText('상자 고쳐 다시 하기'),
        onBack: () => { fill(host, work); goPage(st.pageNo); },
        onReset: () => { close(); showStart(); },
      });
      window.scrollTo({ top: 0 });
    } catch (e) {
      if (ctx.active && e.name !== 'AbortError') toast(describeError(e), 'error');
    }
  }

  async function changeFile() {
    if (total() && !(await confirmBox(uiText('다른 파일 열기'), uiText('그려 둔 상자는 사라집니다. 다른 파일을 열까요?'), uiText('다른 파일 열기')))) return;
    close(); showStart();
  }

  host._redact = { st, goPage, turnPage, repeat, undo, search, save, exportPdf, PATTERNS };   // 점검용
  showStart();
  const first = filterAccept(ctx.initialFiles || [], ACCEPT.pdf).find(isPdfFile);
  if (first) await load(first);
}

export default {
  help: [
    uiText('PDF를 넣고, 가릴 곳을 끌어서 상자를 그립니다.'),
    uiText('이름이나 주민등록번호·전화번호는 ‘글자 찾아 가리기’로 모든 쪽에서 한 번에 찾을 수 있습니다.'),
    t('저장 후 가린 쪽을 원본과 비교하세요. 이미지로 바뀐 쪽은 글자를 검색할 수 없어요.',
      'Compare marked pages with the original after saving. Rasterized pages lose searchable text.'),
    uiText('스캔한 문서는 한 쪽에 상자를 그린 뒤 ‘다른 쪽에도 똑같이’를 누르세요. 쪽이 거꾸로 들어갔거나 조금 비뚤어졌어도 같은 칸을 찾아 가립니다. 누운 쪽은 ↻로 바로 세울 수 있습니다.'),
  ],
  mount,
};
