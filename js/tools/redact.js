import { pageRanges } from '../core/pdf-report.js';
import { reviewPatterns, runText, textRuns, verifyRasterPages } from '../core/pdf-review.js';
import { recheckPdf, sourceLimit } from '../core/pdf-limit.js';
import { t } from './_studio.js';
import { uiText } from '../lang.js';
// 개인정보 가리기 — 상자로 가린 쪽은 통째로 이미지로 바꿔서, 가려진 글자가 파일에 남지 않게 합니다.
import { h, fill, icon, toast, confirmBox, clamp } from '../core/dom.js';
import { ACCEPT, UserError, baseName, describeError, filterAccept, isPdfFile, tick } from '../core/files.js';
import { openDoc, renderPage, loadPdf, newPdf, savePdf, embedCanvas } from '../core/pdf.js';
import { dropzone, withProgress, showResult } from '../core/ui.js';
import { boxEditor } from '../core/boxes.js';
import { thumbStrip } from './_ed-pages.js';

// 자주 가리는 정보의 모양. g: 가릴 부분의 묶음 번호(없으면 전체)
const PATTERNS = [
  ...reviewPatterns().map(p => ({ ...p, label: uiText(p.label) })),
  { id: 'account', label: uiText('계좌번호'), re: /\d{2,6}-\d{2,6}-\d{2,8}(?:-\d{1,4})?(?!\d)/g, skip: m => /^(19|20)\d\d-(0?[1-9]|1[0-2])-(0?[1-9]|[12]\d|3[01])$/.test(m) },
];
const esc = c => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wide = c => (c.charCodeAt(0) > 0x2e7f ? 2 : c === ' ' ? 0.6 : 1);   // 한글·한자는 두 칸으로 셈

/** 한 쪽에서 정규식에 맞는 곳의 상자(0~1 비율)를 찾습니다. → { boxes, hasText } */
async function findOnPage(doc, n, regs) {
  const page = await doc.getPage(n);
  const vp = page.getViewport({ scale: 1 });
  let items;
  try { items = textRuns((await page.getTextContent()).items); }
  finally { page.cleanup(); }
  const text = runText(items);
  const map = [];                       // 글자 위치 → [조각 번호, 조각 안 위치]
  items.forEach((it, i) => {
    for (let c = 0; c < it.str.length; c++) map.push([i, c]);
    if (it.hasEOL) map.push(null);
  });
  const boxes = [];
  const addRange = (s, e) => {
    const per = new Map();
    for (let k = s; k < e; k++) {
      const m = map[k];
      if (!m) continue;
      const r = per.get(m[0]) || [m[1], m[1]];
      r[0] = Math.min(r[0], m[1]); r[1] = Math.max(r[1], m[1]);
      per.set(m[0], r);
    }
    for (const [i, [c0, c1]] of per) {
      const it = items[i], chars = [...it.str].length === it.str.length ? it.str.split('') : it.str.split('');
      const total = chars.reduce((a, c) => a + wide(c), 0) || 1;
      const f0 = chars.slice(0, c0).reduce((a, c) => a + wide(c), 0) / total;
      const f1 = chars.slice(0, c1 + 1).reduce((a, c) => a + wide(c), 0) / total;
      const [a, b, c, d, e2, f] = it.transform;
      const len = Math.hypot(a, b) || 1, ux = a / len, uy = b / len;          // 글자가 나아가는 방향
      const ulen = Math.hypot(c, d) || 1, vx = c / ulen, vy = d / ulen;       // 글자의 위쪽 방향
      const hh = it.height || len;
      const w = it.width || hh * total * 0.5;
      const pad = hh * 0.12;
      const P = (along, up) => vp.convertToViewportPoint(e2 + ux * along + vx * up, f + uy * along + vy * up);
      const pts = [P(w * f0 - pad, -hh * 0.28), P(w * f1 + pad, -hh * 0.28), P(w * f0 - pad, hh * 0.98), P(w * f1 + pad, hh * 0.98)];
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      const x0 = clamp(Math.min(...xs) / vp.width, 0, 1), x1 = clamp(Math.max(...xs) / vp.width, 0, 1);
      const y0 = clamp(Math.min(...ys) / vp.height, 0, 1), y1 = clamp(Math.max(...ys) / vp.height, 0, 1);
      if (x1 - x0 > 0.001 && y1 - y0 > 0.001) boxes.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    }
  };
  let count = 0;
  for (const { re, group, skip } of regs) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) {
      if (!m[0]) { re.lastIndex++; continue; }
      if (skip && skip(m[0])) continue;
      let s = m.index, e = s + m[0].length;
      if (group) { s = m.index + m.slice(1, group).join('').length; e = s + m[group].length; }
      addRange(s, e);
      count++;
    }
  }
  return { boxes: mergeBoxes(boxes), count, hasText: /\S/.test(text) };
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
  const st = { file: null, doc: null, pageNo: 1, boxes: [], color: 'black', dpi: 200, all: false, rrnBack: false, token: 0 };
  let strip = null, ed = null, ui = null;

  const total = () => st.boxes.reduce((a, l) => a + l.length, 0);
  function close() {
    if (ed) ed.destroy();
    if (strip) strip.destroy();
    if (st.doc) st.doc.destroy();
    ed = strip = ui = null; st.doc = null;
  }
  ctx.onCleanup(close);

  function showStart() {
    fill(host, dropzone({ accept: ACCEPT.pdf, title: uiText('PDF를 골라 주세요'), hint: uiText('이름·주민등록번호·연락처 등을 가릴 PDF를 여기로 끌어다 놓거나 눌러서 고르세요'), onFiles: fs => load(fs[0]) }));
  }

  async function load(file) {
    try {
      const doc = await withProgress(host, () => openDoc(file), uiText('PDF를 여는 중…'));
      if (!ctx.active) { doc.destroy(); return; }
      close();
      Object.assign(st, { file, doc, pageNo: 1, boxes: Array.from({ length: doc.numPages }, () => []) });
      build();
      const review = ctx.modeDrafts?.get('reviewPages');
      await goPage(review?.file === file ? review.hits[0] : 1);
    } catch (e) { toast(describeError(e), 'error'); }
  }

  const pattern = p => p.id === 'rrn' && st.rrnBack ? { re:p.re, group:3 } : p;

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
    strip = thumbStrip(st.doc, { onPick: goPage });
    strip.el.classList.add('row-strip');
    const multi = st.doc.numPages > 1;
    const bar = h('div', { class: 'toolbar' }, u.prev, u.pageLab, u.next, h('span', { class: 'sep' }), u.here, u.all, h('span', { class: 'spacer' }),
      multi ? h('button', { class: 'btn btn-sm', type: 'button', title: uiText('이 쪽의 상자를 다른 모든 쪽의 같은 자리에도 넣습니다'), onclick: copyToAll }, icon('files'), uiText('이 쪽 상자를 모든 쪽에')) : null,
      h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { st.boxes[st.pageNo - 1] = []; ed?.set([]); counts(); } }, uiText('이 쪽 지우기')),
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
        h('div', { class: 'field' }, h('div', { class: 'row ed-rd-find' }, q, h('button', { class: 'btn', type: 'button', onclick: findText }, icon('search'), uiText('찾기'))),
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
    u.work = h('div', { class: 'work' }, h('div', { class: 'work-main' }, reviewBar(u), bar, multi ? strip.el : null,
      h('div', { class: 'panel ed-rd-panel' }, h('p', { class: 'hint' }, uiText('가릴 곳을 끌어서 상자를 그리세요. 상자는 옮기거나 크기를 바꿀 수 있고, × 를 누르면 지워집니다.')), u.stageBox)), side);
    fill(host, u.work);
  }

  function look() { if (ed) ed.el.classList.toggle('ed-white', st.color === 'white'); }
  function counts() {
    if (!ui) return;
    const here = st.boxes[st.pageNo - 1].length, pagesWith = st.boxes.filter(l => l.length).length;
    ui.here.textContent = uiText`이 쪽 ${here}곳`;
    ui.all.textContent = uiText`전체 ${total()}곳 · ${pagesWith}쪽`;
    st.boxes.forEach((l, i) => strip.setBadge(i + 1, l.length || ''));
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
    strip.setCurrent(n);
    counts();
    try {
      const w = Math.max(320, Math.min(u.stageBox.clientWidth || 760, 900));
      const c = await renderPage(st.doc, n, { width: Math.round(w * Math.min(window.devicePixelRatio || 1, 2)) });
      if (token !== st.token || ui !== u) { c.width = c.height = 0; return; }
      const stage = h('div', { class: 'box-stage' }, c);
      fill(u.stageBox, stage);
      ed = boxEditor(stage, { multiple: true, cls: 'dark', onChange: list => { st.boxes[st.pageNo - 1] = list; counts(); } });
      ed.set(st.boxes[n - 1]);
      u.markReview?.(n, true);
      look();
    } catch (e) { if (token === st.token) toast(describeError(e), 'error'); }
  }

  function copyToAll() {
    const src = st.boxes[st.pageNo - 1];
    if (!src.length) return toast(uiText('먼저 이 쪽에 상자를 그려 주세요.'), 'warn');
    st.boxes.forEach((l, i) => { if (i !== st.pageNo - 1) for (const b of src) if (!l.some(o => sameBox(o, b))) l.push({ ...b }); });
    counts();
    toast(uiText('다른 모든 쪽의 같은 자리에도 상자를 넣었습니다.'), 'ok');
  }
  async function clearAll() {
    if (!total()) return;
    if (!(await confirmBox(uiText('모두 지우기'), uiText('모든 쪽의 상자를 지울까요?'), uiText('모두 지우기'), true))) return;
    st.boxes = st.boxes.map(() => []);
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
          const r = await findOnPage(st.doc, n, regs);
          if (!r.hasText) blank++;
          const list = st.boxes[n - 1];
          let added = 0;
          for (const b of r.boxes) if (!list.some(o => sameBox(o, b))) { list.push(b); added++; }
          if (added) pagesHit++;
          found += r.count;
        }
      }, uiText('글자를 찾는 중…'));
      if (ed) ed.set(st.boxes[st.pageNo - 1]);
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
      if (!raster[i]) { out.addPage(copied[ci++]); continue; }
      const canvas = await renderPage(st.doc, i + 1, { dpi: st.dpi });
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
        t('검사에서 찾은 ', 'No boxes on pages ') + pageRanges(missed) +
          t('쪽에 상자가 없어요. 그대로 저장하면 내용이 보일 수 있어요. 취소하면 첫 번째 해당 쪽을 열어요.',
            '. Details may remain visible. Cancel to review the first of these pages.'),
        t('그대로 저장', 'Save anyway'), true);
      if (!ctx.active) return;
      if (!proceed) return goPage(missed[0]);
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
      const masked = marked.length ? t(pageRanges(marked) + '쪽에 가리개를 넣었어요. ', 'Pages with boxes ' + pageRanges(marked) + '. ') : '';
      const note = masked + t('이미지로 바꾼 쪽에서 글자가 추출되지 않았어요. 원본과 비교해 가린 범위를 확인하세요.',
        'No text was extracted from rasterized pages. Compare the copy with the original to check coverage.');
      showResult(host, {
        outputs: recheckPdf({ name: baseName(st.file.name) + uiText('_가림.pdf'), bytes,
          markedPages:marked }, sourceLimit(ctx, st.file)),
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

  host._redact = { st, goPage, search, save, exportPdf, PATTERNS };   // 점검용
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
    uiText('스캔한 문서는 글자를 찾을 수 없으니 상자를 직접 그려 주세요.'),
  ],
  mount,
};
