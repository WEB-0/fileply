import { pdfDrafts } from './pdf-limit.js';
import { pageReport } from './pdf-report.js';
import { archiveControls } from './zip-controls.js';
import { runJobs } from '../tools/_batch.js';
import { comparable, compareFiles } from './visual-compare.js';
import { dropArt } from './desk-art.js';
import { shelf } from './shelf.js';
import { sheetHints } from './photo-specs.js';
import { nameSignals } from './share-review.js';
import { english, uiText, localize } from '../lang.js';
import { pageOf } from '../groups.js';
import { recoveryBanner } from './reload.js';
import { formPresets, choosePreset, safeSettings, supportsSettings } from './presets.js';
import { fileChoices } from './file-choices.js';
import { actionsFor } from './file-actions.js';
// 도구 화면의 공통 부품: 파일 놓는 곳 · 옵션 양식 · 진행 표시 · 결과 · 쪽 고르기
// 그리고 대부분의 도구가 쓰는 “파일 넣기 → 옵션 → 실행 → 내려받기” 기본 화면(mountSimpleTool)
import { h, fill, icon, toast, debounce, modal, typing } from './dom.js';
import {
  ACCEPT, fmtBytes, filterAccept, isPdfFile, isImageFile, describeError, normOutputs,
  download, toFile, extOf, baseName, outputNames, UserError,
} from './files.js';
import { openDoc, renderPage, headPages } from './pdf.js';
import { fileToCanvas, scaleCanvas } from './image.js';

// ── 한 번에 하나씩 처리하는 줄(썸네일을 한꺼번에 그리면 느려지므로) ──────
let chain = Promise.resolve();
export const queue = fn => (chain = chain.then(fn, fn));

// Keep file receivers scoped to their element, so closed editors are collectible.
const intakes = new WeakMap();

export function activeIntake(files) {
  if (!files.length) return null;
  const zones = [...document.querySelectorAll('.tool-body .dropzone')]
    .filter(zone => intakes.has(zone) && zone.getClientRects().length);
  if (zones.length !== 1) return null;
  const zone = zones[0];
  const { accept, multiple, receive } = intakes.get(zone);
  if (zone.closest('[inert]') || (!multiple && files.length > 1) || filterAccept(files, accept).length !== files.length) return null;
  return () => { if (zone.isConnected && !zone.closest('[inert]')) receive(files); };
}

// Never silently discard part of a drop or paste. Keep existing work until
// the person chooses which files to use.
async function offerFiles(list, accept, multiple, receive, host) {
  const files = [...list];
  if (!files.length) return;
  const supported = filterAccept(files, accept);
  if (!supported.length) return toast(uiText('이 도구에서 쓸 수 없는 파일 형식입니다.'), 'warn');
  const choose = !multiple && supported.length > 1;
  if (!choose && supported.length === files.length) return receive(supported);
  const included = new Set(supported);
  const skipped = files.filter(f => !included.has(f));
  const label = t('사용할 파일', 'File to use');
  const selector = choose ? h('select', { class:'inp', 'aria-label':label },
    supported.map((f,i) => h('option', { value:i }, (i+1) + '. ' + f.name + ' · ' + fmtBytes(f.size)))) : null;
  const body = h('div', { class:'intake-review form' },
    choose ? h('label', { class:'field' }, t('한 번에 파일 하나만 열 수 있어요.', 'This tool opens one file at a time.'), selector) : null,
    skipped.length ? h('div',null, h('strong',null,t('지원하지 않는 파일 ', 'Unsupported files ') + skipped.length + t('개','')),
      h('ul',null,skipped.map(file => h('li',null,file.name)))) : null,
    h('p', { class:'hint' }, t('취소하면 기존 작업을 그대로 유지해요.', 'Cancel to keep your current work unchanged.')));
  const count = choose ? 1 : supported.length;
  const ok = await modal({
    title:choose ? t('열 파일 선택','Choose a file') : t('일부 파일만 열 수 있어요','Only some files can be opened'),
    body, actions:[
      {label:uiText('취소'),value:false},
      {label:t(count + '개만 사용', 'Use ' + count + (count === 1 ? ' file' : ' files')),value:true,primary:true},
    ],
  });
  if (ok && host.isConnected) receive(choose ? [supported[selector.selectedIndex]] : supported);
}

// ── 파일 놓는 곳 ───────────────────────────────────────────────────────
/** dropzone({ accept, multiple, title, hint, onFiles, compact, includeUnsupported }) → 요소 */
export function dropzone({ accept = '', multiple = false, title = uiText('파일 선택'), hint, pick = uiText('파일 선택'), onFiles, compact = false, includeUnsupported = false }) {
  const receive = files => { shelf.remember(files); onFiles(files); };
  const input = h('input', {
    type: 'file', accept, multiple, hidden: true,
    onchange: () => { const fs = [...input.files]; input.value = ''; offerFiles(fs, includeUnsupported ? '' : accept, multiple, receive, el); },
  });
  const el = h('div', {
    class: 'dropzone' + (compact ? ' compact' : ''), tabIndex: 0, role: 'button',
    onclick: () => input.click(),
    onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } },
    ondragover: e => { e.preventDefault(); el.classList.add('over'); },
    ondragleave: () => el.classList.remove('over'),
    ondrop: e => {
      e.preventDefault(); e.stopPropagation();
      el.classList.remove('over');
      offerFiles(e.dataTransfer.files, includeUnsupported ? '' : accept, multiple, receive, el);
    },
  }, input, compact ? icon('plus', 'dz-icon') : dropArt(),
    h('div', { class: 'dz-title' }, title),
    compact ? null : h('div', { class: 'dz-hint' }, hint || uiText('여기로 끌어다 놓거나 눌러서 고르세요')),
    compact ? null : h('span', { class: 'dz-pick' }, pick, icon('plus')));
  // Compact pickers can replace an active selection or edit a secondary field.
  if (!compact) intakes.set(el, { accept, multiple, receive });
  return el;
}

// ── 옵션 양식 ──────────────────────────────────────────────────────────
/**
 * fields 로 옵션 양식을 만듭니다. → { el, values, set(id, v), refresh() }
 * field: { id, label, type, default, hint, showIf(values, files) }
 *  type 'select'  choices: [[값, 이름], …]
 *       'seg'     choices: [[값, 이름], …]   (나란한 단추)
 *       'number'  min max step unit
 *       'range'   min max step unit fmt(v)
 *       'text' | 'textarea'  placeholder
 *       'check'   (켜고 끄기)
 *       'color'
 *       'pages'   쪽 범위 글상자(비우면 전체)
 *       'file'    보조 파일 하나(accept)
 *       'pos'     3×3 위치(tl tc tr ml mc mr bl bc br)  only: 허용할 값 배열
 *       'heading' | 'note'  (설명용, id 없음)
 */
export function optionsForm(fields, initial = {}, onChange = () => {}, getFiles = () => []) {
  const values = {};
  const items = [];
  const el = h('div', { class: 'form' });
  const refresh = () => { for (const it of items) it.row.hidden = !!(it.f.showIf && !it.f.showIf(values, getFiles())); };
  const changed = id => { refresh(); onChange(values, id); };
  for (const f of fields) {
    if (f.id) values[f.id] = initial[f.id] !== undefined ? initial[f.id] : f.default !== undefined ? f.default : fallback(f);
    const it = buildField(f, values, changed);
    items.push(it);
    el.append(it.row);
  }
  refresh();
  return {
    el, values, refresh,
    validate() {
      const invalid = el.querySelector('.field:not([hidden]) input[type=number]:invalid');
      if (!invalid) return true;
      invalid.checkValidity();
      invalid.focus({preventScroll:true});
      invalid.closest('.field').scrollIntoView({block:'center'});
      return false;
    },
    set(id, v, { silent = false } = {}) {
      values[id] = v;
      items.find(i => i.f.id === id)?.sync?.(v);
      // A preview that has already drawn the change only needs to update controls.
      if (silent) refresh(); else changed(id);
    },
  };
}

function fallback(f) {
  switch (f.type) {
    case 'check': return false;
    case 'number': case 'range': return f.min ?? 0;
    case 'select': case 'seg': return f.choices[0][0];
    case 'color': return '#000000';
    case 'file': return null;
    case 'pos': return 'bc';
    default: return '';
  }
}

const POS = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];
const POS_NAME = { tl: uiText('왼쪽 위'), tc: uiText('위 가운데'), tr: uiText('오른쪽 위'), ml: uiText('왼쪽 가운데'), mc: uiText('정가운데'), mr: uiText('오른쪽 가운데'), bl: uiText('왼쪽 아래'), bc: uiText('아래 가운데'), br: uiText('오른쪽 아래') };

let fieldId = 0;

function pressed(button, on) {
  button.classList.toggle('on', on);
  button.setAttribute('aria-pressed', String(on));
}

function numberMessage(input) {
  const { min, max, step, validity } = input;
  if (validity.valid) return '';
  if (validity.stepMismatch && !validity.rangeUnderflow && !validity.rangeOverflow)
    return step === '1' ? t('정수로 입력하세요.', 'Enter a whole number.')
      : t(step + ' 단위로 입력하세요.', 'Enter a value in steps of ' + step + '.');
  if (min && max) return t(min + ' 이상 ' + max + ' 이하의 숫자를 입력하세요.', 'Enter a number between ' + min + ' and ' + max + '.');
  if (min) return t(min + ' 이상의 숫자를 입력하세요.', 'Enter a number of at least ' + min + '.');
  if (max) return t(max + ' 이하의 숫자를 입력하세요.', 'Enter a number no greater than ' + max + '.');
  return t('숫자를 입력하세요.', 'Enter a number.');
}

function buildField(f, values, changed) {
  const set = v => { values[f.id] = v; changed(f.id); };
  if (f.type === 'heading') return { f, row: h('div', { class: 'form-h' }, f.label) };
  if (f.type === 'note') return { f, row: h('p', { class: 'note' + (f.warn ? ' warn' : '') }, f.label) };

  let ctrl, sync = () => {}, valEl = null;
  const v0 = values[f.id];
  switch (f.type) {
    case 'order': {
      const labels=new Map(f.choices);
      ctrl=h('div',{class:'task-order'});
      sync=value=>{
        const order=[...value];
        fill(ctrl,order.map((key,i)=>{
          const move=delta=>h('button',{type:'button',class:'btn btn-sm',disabled:!order[i+delta],
            'aria-label':labels.get(key)+(delta<0?t(' 위로',' up'):t(' 아래로',' down')),
            onclick(){
              const next=[...order];
              [next[i],next[i+delta]]=[next[i+delta],next[i]];
              sync(next.join(''));set(next.join(''));
              const group=ctrl.children[i+delta];
              (group.querySelectorAll('button')[delta<0?0:1].disabled?group.querySelector('button:enabled'):group.querySelectorAll('button')[delta<0?0:1]).focus();
            }},delta<0?'↑':'↓');
          return h('div',null,h('span',null,(i+1)+'. '+labels.get(key)),move(-1),move(1));
        }));
      };
      sync(v0);break;
    }
    case 'select': {
      const pick = s => (f.choices.find(c => String(c[0]) === s) || f.choices[0])[0];
      ctrl = h('select', { class: 'inp', onchange: () => set(pick(ctrl.value)) }, f.choices.map(([v, l]) => h('option', { value: String(v) }, l)));
      ctrl.value = String(v0);
      sync = v => { ctrl.value = String(v); };
      break;
    }
    case 'seg': {
      const btns = f.choices.map(([v, l]) => h('button', { type: 'button', class: 'seg-b', onclick: () => { sync(v); set(v); } }, l));
      ctrl = h('div', { class: 'seg', role: 'group' }, btns);
      sync = v => btns.forEach((b, i) => pressed(b, f.choices[i][0] === v));
      sync(v0);
      break;
    }
    case 'number': {
      const inp = h('input', {
        class: 'inp', type: 'number', min: f.min, max: f.max, step: f.step ?? 1, value: v0,
        required: f.required !== false, 'aria-label': f.label,
        oninput: () => set(inp.valueAsNumber),
      });
      ctrl = f.unit ? h('div', { class: 'inp-unit' }, inp, h('span', null, f.unit)) : inp;
      sync = v => { inp.value = v; };
      break;
    }
    case 'range': {
      const fmt = f.fmt || (v => v + (f.unit || ''));
      valEl = h('span', { class: 'val' }, fmt(v0));
      ctrl = h('input', { type: 'range', 'aria-valuetext':fmt(v0), min: f.min ?? 0, max: f.max ?? 100, step: f.step ?? 1, value: v0, oninput: () => { const n = parseFloat(ctrl.value); valEl.textContent = fmt(n); ctrl.setAttribute('aria-valuetext',fmt(n)); set(n); } });
      sync = v => { ctrl.value = v; valEl.textContent = fmt(v); ctrl.setAttribute('aria-valuetext',fmt(v)); };
      break;
    }
    case 'textarea':
      ctrl = h('textarea', { class: 'inp', rows: f.rows || 3, placeholder: f.placeholder || '', oninput: () => set(ctrl.value) });
      ctrl.value = v0;
      sync = v => { ctrl.value = v; };
      break;
    case 'check': {
      const box = h('input', { type: 'checkbox', checked: !!v0, onchange: () => set(box.checked) });
      const row = h('label', { class: 'field field-check' }, box, h('span', { class: 'switch' }), h('span', { class: 'check-lab' }, f.label, f.hint ? h('small', null, f.hint) : null));
      return { f, row, sync: v => { box.checked = !!v; } };
    }
    case 'color': {
      const pick = h('input', { type: 'color', value: v0, oninput: () => { set(pick.value); mark(); } });
      const sw = (f.swatches || ['#000000', '#d92d20', '#2268e8', '#1e8e5a', '#8a94a6']).map(c =>
        h('button', { type: 'button', class: 'swatch', title: c, style: { background: c }, onclick: () => { pick.value = c; set(c); mark(); } }));
      const mark = () => sw.forEach(b => pressed(b, b.title.toLowerCase() === String(values[f.id]).toLowerCase()));
      ctrl = h('div', { class: 'swatches' }, sw, pick);
      sync = v => { pick.value = v; mark(); };
      mark();
      break;
    }
    case 'pages':
      ctrl = h('input', { class: 'inp', type: 'text', value: v0, placeholder: f.placeholder || uiText('예: 1-3, 5, 8-'), autocomplete: 'off', spellcheck: false, oninput: () => set(ctrl.value) });
      if (f.hint === undefined) f = { ...f, hint: uiText('비워 두면 모든 쪽에 적용합니다. “홀수”, “짝수” 도 됩니다.') };
      sync = v => { ctrl.value = v; };
      break;
    case 'file': {
      const input = h('input', { type: 'file', accept: f.accept || '', hidden: true, onchange: () => { const file = input.files[0] || null; input.value = ''; if (file) { sync(file); set(file); } } });
      const name = h('span', { class: 'file-name' });
      const clear = h('button', { type: 'button', class: 'icon-btn sm', 'aria-label': uiText('지우기'), onclick: () => { sync(null); set(null); } }, icon('close'));
      ctrl = h('div', { class: 'file-pick' }, input, h('button', { type: 'button', class: 'btn btn-sm', onclick: () => input.click() }, f.button || uiText('파일 고르기')), name, clear);
      sync = v => { name.textContent = v ? v.name : uiText('선택한 파일 없음'); name.classList.toggle('muted', !v); clear.hidden = !v; };
      sync(v0);
      break;
    }
    case 'pos': {
      const btns = POS.map(p => h('button', { type: 'button', class: 'pos-b', title: POS_NAME[p], 'aria-label': POS_NAME[p], disabled: f.only && !f.only.includes(p), onclick: () => { sync(p); set(p); } }));
      ctrl = h('div', { class: 'posgrid' }, btns);
      sync = v => btns.forEach((b, i) => pressed(b, POS[i] === v));
      sync(v0);
      break;
    }
    default:
      ctrl = h('input', { class: 'inp', type: 'text', value: v0, placeholder: f.placeholder || '', autocomplete: 'off', oninput: () => set(ctrl.value) });
      sync = v => { ctrl.value = v; };
  }
  const id = 'option-' + ++fieldId;
  const input = ctrl.matches('input,textarea,select') ? ctrl : ctrl.querySelector('input:not([type=hidden]):not([type=file])');
  const hint = f.hint ? h('p', { class:'hint', id:id+'-hint' }, f.hint) : null;
  const issue = f.type === 'number' ? h('p', { class:'field-issue', id:id+'-issue', hidden:true, role:'alert' }) : null;
  if (input) {
    input.id = id;
    if (valEl) valEl.setAttribute('aria-hidden','true');
    if (hint || issue) input.setAttribute('aria-describedby', [hint?.id,issue?.id].filter(Boolean).join(' '));
    if (issue) {
      const update = () => {
        const message = numberMessage(input);
        input.setAttribute('aria-invalid',String(!!message));
        issue.hidden = !message;
        if (issue.textContent !== message) issue.textContent = message;
      };
      input.addEventListener('invalid',update);
      input.addEventListener('input',update);
      const assign = sync;
      sync = value => { assign(value); update(); };
    }
  }
  if (!ctrl.matches('input,textarea,select') && f.type !== 'number' && f.label) {
    ctrl.setAttribute('role','group');
    ctrl.setAttribute('aria-labelledby',id+'-label');
    if (hint) ctrl.setAttribute('aria-describedby',hint.id);
  }
  const label = f.label ? h(input ? 'label' : 'div', { class:'lab', id:id+'-label', for:input?.id },
    h('span', null, f.label), valEl) : null;
  const row = h('div', { class:'field' }, label, ctrl, issue, hint);
  return { f, row, sync };
}

// ── 진행 표시 ──────────────────────────────────────────────────────────
/** progressBox() → { el, set(비율 0~1 | null, 문구) } */
export function progressBox(message = uiText('처리하고 있어요…')) {
  const bar = h('div', { class: 'bar-fill' });
  const msg = h('div', { class: 'progress-msg' }, message);
  const pct = h('div', { class: 'progress-pct' });
  const el = h('div', { class: 'progress', role: 'status' },
    h('div', { class: 'spinner' }), msg, h('div', { class: 'bar' }, bar), pct,
    h('div', { class: 'progress-sub' }, uiText('사용자의 기기에서 파일을 처리하고 있습니다.')));
  return {
    el,
    set(frac, text) {
      if (text) msg.textContent = text;
      const known = typeof frac === 'number' && isFinite(frac);
      bar.parentElement.classList.toggle('indet', !known);
      if (known) { const p = Math.round(Math.min(1, Math.max(0, frac)) * 100); bar.style.width = p + '%'; pct.textContent = p + '%'; } else pct.textContent = '';
    },
  };
}

function offerStop(progress, stop, betweenFiles = false) {
  const button = h('button', { type:'button', class:'btn stop-task', onclick() {
    button.disabled = true;
    button.textContent = betweenFiles ? t('현재 파일 마무리 중…', 'Finishing this file…')
      : t('현재 단계 마무리 중…', 'Finishing current step…');
    stop();
  } }, betweenFiles ? t('이 파일까지 처리하고 멈추기','Pause after this file') : t('작업 중지','Stop task'));
  progress.el.append(button);
}

/** root 의 내용을 진행 표시로 덮고 fn(progress) 을 실행합니다. 끝나면 원래대로. */
export async function withProgress(root, fn, message, stop) {
  const p = progressBox(message);
  if (stop) offerStop(p, stop);
  const cover = h('div', { class: 'cover' }, p.el);
  root.classList.add('has-cover');
  root.append(cover);
  p.set(null);
  try { return await fn((f, m) => p.set(f, m)); }
  finally { cover.remove(); root.classList.remove('has-cover'); }
}

// The enlarged canvas belongs to this view only. Keep the shelf's thumbnail small.
function originalPanel(file) {
  const pdf = isPdfFile(file);
  const stage = h('div', { class:'original-stage' }, h('div',{class:'spinner'}));
  const panel = h('details', { class:'original', open:matchMedia('(min-width:861px)').matches },
    h('summary', null, icon('image'), pdf ? t('원본 첫 쪽','Original first page') : t('원본 사진','Original image'), icon('down')), stage);
  const meta = fileMeta(file, panel.open ? stage : null);
  // On mobile the panel starts closed. A previous tool may also have cached only a thumbnail.
  let busy = false;
  async function load() {
    await meta.ready;
    if (meta.error) { panel.hidden = true; return; }
    if (!panel.open || busy || !panel.isConnected || stage.querySelector('canvas')) return;
    busy = true;
    try {
      if (pdf) {
        const doc = await openDoc(file, {promptPassword:false});
        try { fill(stage, await renderPage(doc, 1, originalSize)); }
        finally { doc.destroy(); }
      } else fill(stage, await fileToCanvas(file, {maxSide:960}));
    } catch {
      fill(stage, h('p', {class:'hint'}, t('원본을 크게 볼 수 없어요.', 'Larger preview unavailable.')));
    } finally { busy = false; }
  }
  panel.addEventListener('toggle', load);
  load();
  return panel;
}

function smallCopy(canvas, side) {
  const ratio = Math.min(1, side / Math.max(canvas.width, canvas.height));
  return scaleCanvas(canvas, canvas.width * ratio, canvas.height * ratio);
}

const originalSize = { width:760, maxPixels:850000 };

// ── 파일 정보(썸네일·쪽 수) ────────────────────────────────────────────
const metaCache = new WeakMap();
/** 파일의 썸네일 요소와 정보 글자 요소. 내용은 나중에 채워집니다. → { thumb, info, pages, ready } */
export function fileMeta(file, original = null) {
  if (metaCache.has(file)) return metaCache.get(file);
  const pdf = isPdfFile(file), img = isImageFile(file);
  const m = {
    thumb: h('div', { class: 'fi-thumb' }, icon(pdf ? 'file' : img ? 'image' : 'doc')),
    info: h('span', { class: 'fi-meta' }, fmtBytes(file.size)),
    pages: null, error: null,
  };
  m.ready = queue(async () => {
    try {
      if (pdf) {
        const doc = await openDoc(file);
        try {
          m.pages = doc.numPages;
          m.info.textContent = uiText`${doc.numPages}쪽 · ${fmtBytes(file.size)}`;
          const page = await renderPage(doc, 1, original ? originalSize : { width: 120 });
          if (original) fill(original, page);
          fill(m.thumb, original ? smallCopy(page, 170) : page);
        } finally { doc.destroy(); }
      } else if (img) {
        const c = await fileToCanvas(file, { maxSide: original ? 960 : 160 });
        if (original) fill(original, c);
        if (c._orig) m.info.textContent = `${c._orig.width}×${c._orig.height} · ${fmtBytes(file.size)}`;
        fill(m.thumb, original ? smallCopy(c, 160) : c);
      }
    } catch (e) {
      m.error = describeError(e);
      m.info.textContent = uiText('열 수 없는 파일');
      m.info.classList.add('err');
      m.info.title = m.error;
    }
  });
  metaCache.set(file, m);
  return m;
}

const t = (ko, en) => english ? localize(en) : ko;

function resultReview(ctx, current, limitMB, onCopy) {
  const report = h('div', { class: 'review-body' });
  const status = h('small', { role: 'status' });
  const submission = ctx.id === 'photo-form';
  const details = h('details', { class: 'review-inline' },
    h('summary', null, submission ? t('제출 전 확인', 'Check before submitting') : ctx.tool('share-check').title,
      ' ', status), report);
  let started = false;
  async function check() {
    if (started) return;
    started = true;
    status.textContent = t('확인 중…', 'Checking…');
    try {
      const { reviewFile } = await import('../tools/share-check.js');
      if (!ctx.active || !details.isConnected) { started = false; return; }
      status.textContent = await reviewFile(report, current(), { ctx, inline: true, current, onCopy, getLimit: () => limitMB,
        onSummary: text => { status.textContent = text; } });
    } catch (e) {
      status.textContent = t('확인하지 못함', 'Not checked');
      report.textContent = describeError(e);
    }
  }
  details.ontoggle = () => { if (details.open) check(); };
  if (submission || ctx.id === 'share-check') queueMicrotask(check);
  return details;
}

// ── 결과 화면 ──────────────────────────────────────────────────────────
// Offer the native file sheet only for files this browser accepts.
// Read the file on tap because editing any result can renumber its siblings.
function shareButton(getFile) {
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return null;
  try {
    if (!navigator.canShare({ files:[getFile()] })) return null;
  } catch { return null; }
  const button = h('button', { type:'button', class:'btn result-share', async onclick() {
    button.disabled = true;
    try {
      await navigator.share({ files:[getFile()] });
    } catch (error) {
      if (error?.name !== 'AbortError') toast(t('공유할 수 없어요. 내려받기를 이용해 주세요.',
        'Could not share this file. Use Download instead.'), 'warn');
    } finally { button.disabled = false; }
  } }, icon('share'), t('공유', 'Share'));
  return button;
}

/**
 * 결과 목록과 내려받기 단추.
 * resultView({ outputs, inputs, ctx, onBack, onReset, saving, note }) → 요소
 *  outputs: normOutputs() 를 거친 [{ name, blob, note?, text? }]
 *  heading: 일부 파일만 성공했을 때의 결과 제목
 *  saving: true 면 원본 대비 줄어든 용량을 보여 줍니다.
 */
export function resultView({ outputs, inputs = [], ctx, onBack, backLabel, onReset, saving = false, note, heading, resultCache, zipMB }) {
  const total = outputs.reduce((s, o) => s + o.blob.size, 0);
  const inTotal = inputs.reduce((s, f) => s + f.size, 0);
  let summary = outputs.length > 1 ? uiText`파일 ${outputs.length}개 · ${fmtBytes(total)}` : fmtBytes(total);
  if (saving && inTotal > 0) {
    const pct = Math.round((1 - total / inTotal) * 100);
    summary = `${fmtBytes(inTotal)} → ${fmtBytes(total)}` + (pct > 0 ? uiText` (${pct}% 줄었어요)` : pct < 0 ? uiText(' (더 줄일 수 없었어요)') : '');
  }
  const edits = outputs.map(o => baseName(o.name));
  const extLabels = outputs.map((o, i) => {
    const suffix = o.name.slice(edits[i].length);
    return suffix ? h('span', { class: 'ext' }, suffix) : null;
  });
  let names = outputNames(outputs);
  function resultFile(output) {
    const cached = resultCache?.get(output.blob);
    if (cached?.name === output.name) return cached;
    const file = toFile(output);
    resultCache?.set(output.blob, file);
    if (output.sheet) sheetHints.set(file, output.sheet);
    return file;
  }
  const results = outputs.map(resultFile);
  const single = inputs.length === 1 && outputs.length === 1;
  const paired = inputs.length === outputs.length && (ctx?.id === 'compress' ||
    ['image-resize','image-compress','image-convert','image-adjust','image-rotate','image-crop','image-exif',
      'image-mosaic','image-scan','camera','image-watermark','image-remove-bg'].includes(ctx?.id));
  const sources = single || paired ? inputs : [];
  if (ctx?.active && inputs.length) {
    shelf.remember(results, true, sources);
    if (resultCache) shelf.select(results);
  }
  let picker;
  const hints = outputs.map(() => h('div', { class: 'name-hint', role: 'status' }));
  const nameChecks = outputs.map(() => h('div', { class: 'name-check', role: 'status' }));
  function checkName(i, input) {
    const flags = nameSignals(names[i]);
    const label = english
      ? { phone: 'phone number', id: 'ID number', email: 'email' }
      : { phone: '전화번호', id: '식별번호', email: '이메일' };
    const found = flags.map(key => label[key]).join(' · ');
    fill(nameChecks[i], flags.length ? [
      h('span', null, english ? 'Possible ' + found + ' in file name' : '파일명에 ' + found + ' 형태가 있어요'),
      h('button', { type: 'button', class: 'link', onclick() {
        input.value = 'file-' + (i + 1);
        rename(i, input.value);
        input.focus();
        input.select();
      } }, t('기본 이름 쓰기', 'Use neutral name')),
    ] : null);
  }
  function rename(index, value) {
    edits[index] = value;
    archives?.clearUndo();
    syncNames();
  }
  function replaceNames(stems) {
    const previous = edits.slice();
    stems.forEach((stem, i) => {
      edits[i] = stem;
      items[i].querySelector('.name-inp').value = stem;
    });
    syncNames();
    return previous;
  }
  function syncNames() {
    archives?.reset();
    names = outputNames(outputs, edits);
    // 이름 하나를 바꾸면 다른 행의 중복 번호도 바뀔 수 있습니다.
    hints.forEach((hint, i) => {
      if (results[i].name !== names[i]) {
        const updated = resultFile({ ...outputs[i], name: names[i] });
        shelf.rename(results[i], updated);
        results[i] = updated;
        checkName(i, items[i].querySelector('.name-inp'));
      }
      if (picker) picker.options[i + 1].textContent = names[i];
      const label = extLabels[i];
      const typed = edits[i].trim(), original = outputs[i].name;
      if (label) label.hidden = typed !== baseName(original) && extOf(typed) === extOf(original);
      const expected = edits[i] + (label && !label.hidden ? label.textContent : '');
      const message = names[i] === expected ? '' : uiText('저장할 이름 · ') + names[i];
      if (hint.textContent !== message) hint.textContent = message;
    });
  }
  const namedOutputs = () => outputs.map((o, i) => ({ ...o, name: names[i] }));
  const items = outputs.map((o, i) => {
    const file = results[i];
    const source = o.beforeCompression || sources[i];
    const compare = source && comparable([source, file]);
    const ext = extOf(o.name);
    const meta = (ext === 'pdf' || /^(jpe?g|png|webp|gif)$/.test(ext)) && outputs.length <= 40 ? fileMeta(file) : null;
    const nameInput = h('input', {
      class: 'inp name-inp', type: 'text', value: edits[i], spellcheck: false,
      'aria-label': outputs.length === 1 ? uiText('파일 이름') : uiText`${i + 1}번째 파일 이름`,
      oninput: () => rename(i, nameInput.value),
    });
    checkName(i, nameInput);
    // A single compression result already has before/after sizes in its heading.
    const detail = saving && single && meta && !o.limitMB && !o.overLimit ? (o.summaryNote ?? o.note) : o.note;
    return h('div', { class: 'result-item' },
      meta ? meta.thumb : h('div', { class: 'fi-thumb' }, icon(ext === 'zip' ? 'files' : 'doc')),
      h('div', { class: 'result-main' },
        outputs.length === 1 ? h('label', {class:'result-name'},
          t('저장할 파일 이름','Save as'), h('span', { class: 'name-row' }, nameInput, extLabels[i]))
          : h('div', { class: 'name-row' }, nameInput, extLabels[i]),
        hints[i], nameChecks[i],
        h('div', { class: 'fi-meta' }, meta ? meta.info : fmtBytes(o.blob.size), detail ? h('span', { class: 'o-note' }, ' · ' + detail) : null),
        typeof o.text === 'string' ? textPreview(o.text) : null),
      h('div', { class: 'result-buttons' },
        h('button', { class: 'btn ' + (outputs.length === 1 ? 'btn-primary' : ''), onclick: () => download(o.blob, names[i]) }, icon('download'), outputs.length === 1 ? uiText('내려받기') : uiText('받기')),
        shareButton(() => results[i]),
        o.compressTarget && ctx?.go ? h('button',{
          type:'button', class:'btn btn-sm fit-again', onclick:() =>
            ctx.go('compress',[results[i]],new Map([['compress',{mode:'target',limitMB:o.compressTarget}]])),
        }, t('같은 한도로 압축','Use same limit')) : null,
        !o.pageAudit && o.imagePages?.length && ctx?.go ? h('button', {
          type:'button', class:'btn btn-sm hw-ocr',
          onclick:() => ctx.go('ocr',[results[i]],new Map([['ocr',{pages:o.imagePages.join(', ')}]])),
        }, t('그림 쪽 글자 인식(OCR)', 'OCR image-only pages')) : null,
        compare ? h('button', { class: 'btn btn-sm result-compare', type: 'button',
          onclick: () => compareFiles([source, results[i]], true, o.markedPages?.[0], o.markedPages, o.turns) },
          o.markedPages?.length ? t('가린 쪽 비교', 'Compare marked pages') :
          o.beforeCompression ? t('압축 전후 비교', 'Compare compression') : uiText('원본 비교')) : null));
  });

  const archives = outputs.length > 1 ? archiveControls(namedOutputs, inputs[0]?.name, zipMB, replaceNames) : null;

  // Only a single result needs an in-place review. Keep multi-file selection in the batch tool.
  const file = results[0];
  const review = results.length === 1 && ctx?.tool?.('share-check') && (isImageFile(file) || isPdfFile(file))
    ? resultReview(ctx, () => results[0], outputs[0].limitMB, output => {
      if (!view.isConnected) return;
      const copy = resultView({ ctx, inputs: [results[0]], outputs: normOutputs(output),
        backLabel: t('이전 결과로', 'Back to result'), onBack() {
          copy.replaceWith(view);
          review.querySelector('summary').focus();
        } });
      view.replaceWith(copy);
      copy.scrollIntoView({ block: 'start' });
    }) : null;

  // 이 결과로 다른 도구 이어 하기
  let next = null;
  if (ctx && ctx.go) {
    const available = files => actionsFor(files).filter(id => (!review || id !== 'share-check') && (pageOf(id) !== pageOf(ctx.id) || id === 'share-check') && ctx.tool(id));
    const all = available(results);
    if (all.length || (results.length > 1 && results.some(file => available([file]).length))) {
      const buttons = h('div', { class: 'next-buttons' });
      function suggest() {
        const i = (picker?.selectedIndex || 0) - 1;
        const files = i < 0 ? results : [results[i]];
        const ids = i < 0 ? all : available(files);
        fill(buttons, ids.length ? fileChoices(ids.map(id => ({ id, ...ctx.tool(id) })), id => {
          const picked = i < 0 ? results.slice() : [results[i]];
          const mb = outputs[Math.max(i, 0)].limitMB;
          ctx.go(id, picked, picked.length === 1 && mb ? pdfDrafts(id, picked[0], mb) : undefined);
        }, { files, limit: 3, after: ctx.id, sheet: outputs.length === 1 && outputs[0].sheet }) : h('span', { role: 'status' },
          i < 0 ? uiText('이어서 작업할 파일 하나를 고르세요.') : uiText('이 형식에 맞는 다음 도구가 없습니다.')));
      }
      if (outputs.length > 1) {
        picker = h('select', { class: 'inp', 'aria-label': uiText('이어서 작업할 파일'), onchange: suggest },
          h('option', null, uiText('결과 전체')), names.map(name => h('option', null, name)));
      }
      suggest();
      next = h('div', { class: 'next' }, h('span', { class: 'next-lab' }, uiText('이 결과로 이어서')), picker, buttons);
    }
  }

  const missed = outputs.filter(o => o.overLimit).length;
  const limitWarning = missed ? (english ? localize('Over the size limit (') + missed + ')' : '용량 한도 초과 ' + missed + '개') : '';
  const view = h('div', { class: 'result' },
    h('div', { class: 'result-head', role:'status' },
      missed ? h('div', {class:'limit-mark'}, icon('warn')) : h('div', { class: 'ok-mark' }, icon('check')),
      h('div', null, h('h3', null, limitWarning || heading || t('내려받을 준비가 됐어요','Ready to download')),
        outputs.length > 1 || saving ? h('p', null, summary) : null)),
    note ? h('p', { class: 'note' }, note) : null,
    archives?.el,
    h('div', { class: 'result-list' }, items),
    outputs.length === 1 && outputs[0].pageAudit ? pageReport(outputs[0], inputs, () => results[0], ctx) : null,
    review,
    h('div', { class: 'result-foot' },
      onBack ? h('button', { class: 'btn', onclick: onBack }, icon('arrowL'), backLabel || t('설정 바꾸기','Change settings')) : null,
      onReset ? h('button', { class: 'btn', onclick: onReset }, icon('plus'), uiText('새 파일로 시작')) : null),
    next);
  // Some custom editors replace a long page while the user is near its bottom.
  requestAnimationFrame(() => {
    if (!view.isConnected || !view.closest('.tool-body') || document.querySelector('dialog:modal')) return;
    const top = view.getBoundingClientRect().top;
    if (top < (document.querySelector('.top')?.getBoundingClientRect().bottom || 0) || top >= innerHeight)
      view.scrollIntoView({block:'start', behavior:'instant'});
  });
  return view;
}

/**
 * 직접 화면을 만드는 도구(mount)에서 결과를 보여 줄 때 씁니다. root 를 결과 화면으로 바꿉니다.
 *   showResult(root, { outputs: 결과|배열, inputs, ctx, onBack, onReset, saving, note })
 */
export function showResult(root, { outputs, ...rest }) {
  const out = normOutputs(outputs);
  fill(root, h('div', { class: 'panel' }, resultView({ outputs: out, ...rest })));
  return out;
}

function textPreview(text) {
  const ta = h('textarea', { class: 'inp text-preview', readOnly: true, rows: 8 });
  ta.value = text;
  return h('div', { class: 'text-out' }, ta,
    h('button', { class: 'btn btn-sm', onclick: async () => { try { await navigator.clipboard.writeText(text); toast(uiText('복사했습니다.'), 'ok'); } catch { ta.select(); document.execCommand('copy'); } } }, icon('copy'), uiText('전체 복사')));
}

// ── 기본 도구 화면 ─────────────────────────────────────────────────────
/**
 * “파일 넣기 → 옵션 → 실행 → 내려받기” 화면을 만듭니다.
 * def (도구 모듈의 export default):
 *   accept        받을 파일(기본 PDF)            multiple   여러 개 받기
 *   min           최소 파일 수(기본 1)           sortable   순서 바꾸기(기본: multiple 이면 켬)
 *   dropTitle, dropHint                         action     실행 단추 글자(문자열 또는 (옵션) => 문자열)
 *   options       필드 배열 또는 (ctx) => 배열
 *   preview       async ({ files, opts, ctx }) => 캔버스|요소   (옵션을 바꿀 때마다 다시 그림)
 *   run           async ({ files, opts, progress, ctx }) => 결과 | 결과 배열   결과 = { name, blob | bytes | text }
 *   saving        true 면 결과에 줄어든 용량 표시  note       옵션 아래 안내문
 *   resultNote    결과 화면 안내문(문자열 또는 (outputs) => 문자열)
 */
export function mountSimpleTool(root, def, ctx) {
  const st = { files: [], running: false, seq: 0 };
  const accept = def.accept ?? ACCEPT.pdf;
  const multi = !!def.multiple;
  const sortable = def.sortable ?? multi;
  const fields = (typeof def.options === 'function' ? def.options(ctx) : def.options) || [];
  const form = optionsForm(fields, { ...ctx.preset, ...ctx.modeDrafts?.get(ctx.id) }, () => { nameAction(); updatePreview(); }, () => st.files);
  let previous = ctx.modeDrafts?.get('recovered');
  ctx.currentFiles = () => st.files.slice();
  if (supportsSettings(ctx.id)) ctx.readOptions = () => safeSettings(fields, form.values);
  ctx.shareForm?.(() => st.files, form.values);
  ctx.onCleanup(() => { st.seq++; st.files = []; st.controller?.abort(); });

  const big = dropzone({ accept, multiple: multi, title: def.dropTitle || (multi ? uiText('파일을 여러 개 골라 주세요') : uiText('파일을 골라 주세요')), hint: def.dropHint, onFiles: addFiles });
  const listEl = h('div', { class: 'filelist' });
  const more = multi
    ? dropzone({ accept, multiple: true, title: uiText('파일 더 넣기'), onFiles: addFiles, compact: true })
    : dropzone({ accept, multiple: false, title: uiText('다른 파일로 바꾸기'), onFiles: addFiles, compact: true });
  const previewBox = def.preview ? h('div', { class: 'preview' },
    h('div', { class:'preview-cap' }, uiText('미리 보기'),
      h('button', {class:'btn btn-sm page-zoom', type:'button', onclick() {
        const page = previewBox.querySelector('canvas.preview-sheet');
        if (!page || previewBox.classList.contains('loading')) return;
        const copy = smallCopy(page, 2200);
        copy.className = 'enlarged-sheet';
        const dialog = modal({title:t('첫 쪽 미리 보기','First page preview'), body:copy, actions:[], wide:true});
        dialog.then(() => { copy.width = copy.height = 0; });
      }}, icon('zoomIn'), t('크게 보기','Enlarge'))),
    h('div', { class:'preview-stage' })) : null;
  const runBtn = h('button', { class: 'btn btn-primary btn-lg btn-block', onclick: run });
  function nameAction() {
    runBtn.textContent = (typeof def.action === 'function' ? def.action(form.values) : def.action) || uiText('실행하기');
  }
  const options = h('div', { class: 'work-options', tabIndex: -1 },
    fields.length ? h('div', { class: 'settings-head' },
      h('h2', {class:'panel-h'}, icon('sliders'), t('작업 설정','Settings')),
      formPresets(ctx.id, fields, form)) : null,
    form.el,
    def.note ? h('p', { class: 'note' }, def.note) : null);
  let target = options;
  const jump = fields.length ? h('button', { class:'btn jump-options', type:'button', onclick() {
    target.focus({ preventScroll:true });
    target.scrollIntoView({ block:'start' });
  } }, icon('sliders'), uiText('옵션')) : null;
  const side = h('aside', { class: 'work-side' },
    h('div', { class: 'panel work-controls' }, options, h('div', { class:'work-run' }, jump, runBtn)));
  const count = h('span', { class:'file-total' });
  const heading = h('div', {class:'input-head'},
    h('h2', null, t('선택한 파일','Selected files'), count), more);
  const filePanel = h('div', { class:'panel input-panel' },
    ctx.id === 'photo-form' ? [listEl, more] : [heading, listEl]);
  const main = h('div', { class: 'work-main' }, filePanel, previewBox);
  // Once the list has scrolled past the header, offer the way back.
  if (jump && 'IntersectionObserver' in window) {
    main.tabIndex = -1;
    const observer = new IntersectionObserver(entries => {
      if (!main.isConnected) return;
      const last = entries[entries.length - 1];
      target = !last.isIntersecting && last.boundingClientRect.bottom <= 180 ? main : options;
      fill(jump, target === main ? [icon('list'), t('파일','Files')] : [icon('sliders'), uiText('옵션')]);
    }, { rootMargin:'-180px 0px 0px' });
    observer.observe(main);
    ctx.onCleanup(() => observer.disconnect());
  }
  const work = h('div', { class: 'work' }, main, side);
  const stage = h('div', { class: 'simple', dataset: { tool: ctx.id } });
  root.append(stage);

  // 화면 어디에 놓아도 파일이 들어가게
  const onDragOver = e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); };
  const onDrop = e => {
    if (!e.dataTransfer || !e.dataTransfer.files.length || st.running) return;
    e.preventDefault();
    offerFiles(e.dataTransfer.files, accept, multi, addFiles, stage);
  };
  const onPaste = e => {
    if (e.defaultPrevented || st.running || typing(e.target) || document.querySelector('dialog:modal')) return;
    if (!e.clipboardData?.files.length) return;
    e.preventDefault();
    offerFiles(e.clipboardData.files, accept, multi, addFiles, stage);
  };
  root.addEventListener('dragover', onDragOver);
  root.addEventListener('drop', onDrop);
  document.addEventListener('paste', onPaste);
  ctx.onCleanup(() => document.removeEventListener('paste', onPaste));

  function addFiles(fs) {
    if (def.routeInput && fs[0]) {
      const target = def.routeInput(fs[0]);
      if (target && target !== ctx.id) return ctx.go(target, [fs[0]]);
    }
    if (previous) {
      for (const [key,value] of Object.entries(safeSettings(fields,previous))) form.set(key,value,{silent:true});
      previous = null;
    }
    shelf.remember(multi ? fs : fs.slice(0, 1));
    st.files = multi ? [...st.files, ...fs] : fs.slice(0, 1);
    showWork();
  }

  function reorder(from, to, control) {
    if (from === to || !Number.isInteger(to) || to < 0 || to >= st.files.length) return;
    const [file] = st.files.splice(from, 1);
    st.files.splice(to, 0, file);
    renderList();
    updatePreview();
    const moved = listEl.querySelector('.fileitem[data-i="' + to + '"]');
    // The list was rebuilt. Let keyboard users repeat a move on the same file.
    const focus = control && matchMedia('(min-width:661px)').matches && moved.querySelector(control);
    (focus || moved).focus({ preventScroll:true });
    moved.scrollIntoView({ block:'nearest' });
  }

  // Keep one option per row until a position picker is actually opened.
  function positionPicker(file, index) {
    const expand = () => {
      if (select.options.length > 1) return;
      fill(select, st.files.map((_, i) => h('option', { value:String(i), selected:i === index }, String(i + 1))));
    };
    const select = h('select', { class:'fi-position',
      'aria-label':(english ? 'Move to position' : '순서 변경') + ' · ' + file.name,
      onpointerdown:expand, onfocus:expand,
      onchange() { reorder(index, Number(select.value), '.fi-position'); },
    }, h('option', { value:String(index) }, String(index + 1)));
    return select;
  }

  function renderList() {
    form.refresh();
    const first = st.files[0];
    const many = st.files.length > 1;
    count.textContent = multi ? String(st.files.length) : '';
    const original = first && !many && (def.min ?? 1) === 1 && !def.preview && !def.rawFiles && (isPdfFile(first) || isImageFile(first))
      ? originalPanel(first) : null;
    fill(listEl, st.files.map((file, i) => {
      const m = def.rawFiles ? {
        thumb: h('div', { class: 'fi-thumb' }, icon('file')),
        info: h('span', { class: 'fi-meta' }, fmtBytes(file.size)),
      } : fileMeta(file);
      const move = d => reorder(i, i + d, d < 0
        ? '.fi-move button:first-child:enabled' : '.fi-move button:last-child:enabled');
      const row = h('div', { class: 'fileitem', tabIndex: -1, draggable: sortable && st.files.length > 1, dataset: { i } },
        sortable && st.files.length > 1 ? h('span', { class: 'fi-grip', title: uiText('끌어서 순서 바꾸기') }, icon('drag')) : null,
        sortable && st.files.length > 1 ? positionPicker(file, i) : null,
        m.thumb,
        h('div', { class: 'fi-main' }, h('div', { class: 'fi-name', title: file.name }, file.name), m.info),
        sortable && st.files.length > 1 ? h('div', { class: 'fi-move' },
          h('button', { class: 'icon-btn sm', 'aria-label': uiText('위로') + ' · ' + file.name, disabled: i === 0, onclick: () => move(-1) }, icon('up')),
          h('button', { class: 'icon-btn sm', 'aria-label': uiText('아래로') + ' · ' + file.name, disabled: i === st.files.length - 1, onclick: () => move(1) }, icon('down'))) : null,
        h('button', { class: 'icon-btn sm', 'aria-label': uiText('목록에서 빼기') + ' · ' + file.name, onclick: () => { st.files.splice(i, 1); st.files.length ? (renderList(), updatePreview()) : showEmpty(); } }, icon('close')));
      if (sortable) {
        row.addEventListener('dragstart', e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-idx', String(i)); row.classList.add('dragging'); });
        row.addEventListener('dragend', () => row.classList.remove('dragging'));
        row.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('text/x-idx')) { e.preventDefault(); row.classList.add('drop-to'); } });
        row.addEventListener('dragleave', () => row.classList.remove('drop-to'));
        row.addEventListener('drop', e => {
          const from = e.dataTransfer.getData('text/x-idx');
          row.classList.remove('drop-to');
          if (from === '') return;
          e.preventDefault(); e.stopPropagation();
          if (listEl.querySelector('.fileitem.dragging')?.dataset.i === from) reorder(+from, i);
        });
      }
      return row;
    }));
    if (many) {
      const size = fmtBytes(st.files.reduce((sum, file) => sum + file.size, 0));
      const hint = independent ? t('각 파일에 같은 설정을 적용해요.', 'Settings apply to each file.')
        : sortable ? t('번호나 화살표로 순서를 바꿔요.', 'Use the numbers or arrows to reorder.') : '';
      listEl.prepend(h('div', { class: 'filelist-head' },
        h('span', {class:'input-size'}, t('총 ','Total '), size),
        hint ? h('span', {class:'input-hint'}, hint) : null,
        h('button', { class: 'link', onclick: () => { st.files.sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true })); renderList(); updatePreview(); } }, uiText('이름순 정렬')),
        h('button', { class: 'link', onclick: showEmpty }, uiText('모두 비우기'))));
    } else if (st.files.length < (def.min ?? 1)) {
      listEl.append(h('p', {class:'input-hint'}, uiText`파일을 ${def.min}개 이상 넣어 주세요.`));
    } else if (original) listEl.append(original);
  }

  const updatePreview = debounce(async () => {
    if (!previewBox || !st.files.length) return;
    if (form.el.querySelector('.field:not([hidden]) input[type=number]:invalid')) {
      st.seq++;
      previewBox.classList.remove('loading');
      fill(previewBox.querySelector('.preview-stage'), h('p', { class:'hint' },
        t('숫자를 확인하면 미리 보기가 갱신돼요.', 'Correct the number to refresh the preview.')));
      return;
    }
    const my = ++st.seq;
    const stageEl = previewBox.querySelector('.preview-stage');
    previewBox.classList.add('loading');
    try {
      const out = await def.preview({
        files: st.files, opts: { ...form.values }, ctx, setOption: form.set,
        getOptions: () => ({ ...form.values }),
      });
      if (my !== st.seq) return;
      if (out && stageEl.firstChild === out) return;
      fill(stageEl, out || h('div', { class: 'muted' }, uiText('미리 볼 내용이 없습니다.')));
    } catch (e) {
      if (my !== st.seq) return;
      fill(stageEl, h('div', { class: 'muted' }, describeError(e)));
    } finally { if (my === st.seq) previewBox.classList.remove('loading'); }
  }, 300);

  function showEmpty() {
    previewBox?.querySelectorAll('audio,video').forEach(media => media.pause());
    st.files = [];
    fill(stage, previous ? recoveryBanner(()=>{ previous = null; big.focus(); }) : null, big);
   }
  function showWork() { nameAction(); fill(stage, work); renderList(); updatePreview(); }

  function revealStage() {
    if (stage.isConnected && matchMedia('(max-width:660px)').matches &&
        stage.getBoundingClientRect().top < parseFloat(getComputedStyle(stage).scrollMarginTop)) {
      stage.scrollIntoView({ block:'start' });
    }
  }

  // A failed source is tied to its position, not its possibly duplicated name.
  // Rebuild the whole combined document only when the user runs it again.
  function offerReplacement(index, reason) {
    const source = st.files[index];
    const pick = h('input',{ type:'file', hidden:true, accept, onchange() {
      const replacement = filterAccept([...pick.files],accept)[0];
      pick.value = '';
      if (!pick.isConnected || st.running || st.files[index] !== source) return;
      if (!replacement) return toast(t('지원하는 형식의 파일을 선택하세요.', 'Select a supported file.'), 'warn');
      st.files[index] = replacement;
      shelf.remember([replacement]);
      renderList();
      updatePreview();
      const row = listEl.querySelector('.fileitem[data-i="' + index + '"]');
      row.focus({preventScroll:true});
      row.scrollIntoView({block:'nearest'});
      toast(t('파일을 교체했어요. 다시 실행하세요.', 'File replaced. Run the task again.'));
    } });
    const button = h('button',{type:'button',class:'btn btn-sm replace-source',
      onclick:()=>pick.click(), 'aria-label':t('파일 교체 ','Replace file ') + (index+1) + ' · ' + source.name},
      t('파일 교체','Replace file'));
    const box = h('div',{class:'source-problem note warn'},
      h('div',{role:'alert'}, h('strong',null,(index+1) + ' · ' + source.name),h('p',null,reason)),
      pick,button);
    listEl.querySelector('.source-problem')?.remove();
    listEl.prepend(box);
    button.focus({preventScroll:true});
    box.scrollIntoView({block:'nearest'});
  }

  // Only independent tools may keep an earlier file's output after a failure.
  // A merge, for example, must always receive the full list.
  const independent = ['compress','image-compress','image-convert','image-resize','hwp-batch'].includes(ctx.id);

  const resultCache = new WeakMap();
  function repairBatch(jobs) {
    const failed = jobs.filter(job => !job.outputs.length && job.error);
    const waiting = jobs.filter(job => !job.outputs.length && !job.error);
    const paused = waiting.length > 0;
    const pending = paused ? h('details', { class:'pending-files' },
      h('summary',null,t('대기 중 ', 'Waiting ') + waiting.length + t('개', '')),
      h('ol',null,waiting.map(job => h('li',null,job.file.name)))) : null;
    const ready = jobs.filter(job => job.outputs.length);
    const retry = h('button', { type:'button', class:'btn btn-primary retry-run', onclick:()=>run(jobs) },
      paused ? t('남은 파일 이어서 처리','Resume unfinished files') : t('실패한 파일 다시 시도','Retry failed files'));
    const partial = h('button', { type:'button', class:'btn retry-results', hidden:!ready.length,
      onclick() {
        showResult(stage, { resultCache, outputs:ready.flatMap(job => job.outputs), inputs:ready.map(job => job.file), ctx,
          heading:t('완료한 파일만 표시합니다','Completed files only'), saving:def.saving,
          backLabel:paused ? t('이어서 처리하기로','Back to paused task') : t('실패 목록으로','Back to failures'), onBack:()=>repairBatch(jobs) });
        revealStage();
      } }, t('완료한 결과 보기','View completed') + ' (' + ready.length + ')');
    const rows = failed.map(job => {
      const name = h('strong', null, job.file.name);
      const reason = h('span', null, job.error);
      const pick = h('input', { type:'file', hidden:true, accept, onchange() {
        const file = filterAccept([...pick.files], accept)[0];
        pick.value = '';
        if (!file || st.running || !pick.isConnected) return;
        shelf.remember([file]);
        st.files[jobs.indexOf(job)] = job.file = file;
        name.textContent = file.name;
        reason.textContent = t('교체됨 · 다시 시도하세요','Replaced · ready to retry');
      } });
      return h('div', { class:'retry-item' }, h('div',null,name,reason), pick,
        h('button',{type:'button',class:'btn btn-sm',onclick:()=>pick.click()},t('파일 교체','Replace file')));
    });
    fill(stage, h('section', { class:'panel retry-list' },
      h('h3',{role:'status'}, t('완료 ','Completed ') + ready.length + ' / ' + jobs.length),
      pending,
      paused ? h('p',{class:'hint'}, t('같은 설정으로 대기 중이거나 실패한 파일만 처리합니다. 이 화면을 나가기 전에 완료한 결과를 저장하세요.',
        'Resume with the same settings for waiting or failed files. Save completed results before leaving this screen.')) : null,
      rows, h('div',{class:'result-foot'},retry,partial,
        h('button',{type:'button',class:'btn',onclick:showWork},t('전체 설정 변경','Change all settings')))));
    revealStage();
    retry.focus({ preventScroll:true });
  }

  async function run(resume) {
    if (st.running) return;
    if (!form.validate()) return;
    const min = def.min ?? 1;
    if (st.files.length < min) return toast(uiText`파일을 ${min}개 이상 넣어 주세요.`, 'warn');
    const separate = independent && st.files.length > 1;
    const bad = !separate && !def.rawFiles && st.files.find(f => fileMeta(f).error);
    if (bad && def.replaceInput) return offerReplacement(st.files.indexOf(bad),fileMeta(bad).error);
    if (bad) return toast(uiText`“${bad.name}” 파일을 열 수 없습니다. 목록에서 빼고 다시 해 주세요.`, 'warn');
    previewBox?.querySelectorAll('audio,video').forEach(media => media.pause());
    st.running = true;
    const p = progressBox();
    let pause = false;
    if (separate) offerStop(p, () => { pause = true; }, true);
    else if (def.canStop) {
      st.controller = new AbortController();
      offerStop(p, () => st.controller?.abort());
    }
    fill(stage, h('div', { class: 'panel' }, p.el));
    revealStage();
    p.set(null);
    const inputs = [...st.files];
    try {
      const opts = { ...form.values };
      if (def.saveDirect && await def.saveDirect({ files:inputs, opts, progress:(f,m)=>p.set(f,m),ctx,signal:st.controller?.signal })) {
        if(ctx.active!==false){showWork();toast(t('파일을 저장했어요.','File saved.'));ctx.done?.();}
        return;
      }
      let out;
      if (separate) {
        const jobs = Array.isArray(resume) ? resume : inputs.map(file => ({ file, target:ctx.id, outputs:[] }));
        const remaining = jobs.filter(job => !job.outputs.length);
        let completed = 0;
        await runJobs(remaining, {
          stopped: () => pause || ctx.active === false,
          update(job, state) {
            if (state !== 'running') completed++;
            else p.set(completed / remaining.length,
              (completed + 1) + ' / ' + remaining.length + ' · ' + job.file.name);
          },
          async transform({file}) {
            const meta = fileMeta(file);
            await meta.ready;
            if (meta.error) throw new UserError(meta.error);
            return def.run({ files:[file], opts, ctx, progress(f) {
              p.set((completed + (f || 0)) / remaining.length,
                (completed + 1) + ' / ' + remaining.length + ' · ' + file.name);
            } });
          },
        });
        if (ctx.active === false) return;
        if (jobs.some(job => !job.outputs.length)) return repairBatch(jobs);
        out = normOutputs(jobs.flatMap(job => job.outputs));
      } else out = normOutputs(await def.run({ files: inputs, opts, progress: (f, m) => p.set(f, m), ctx, signal:st.controller?.signal }));
      if (ctx.active === false) return;
      if (st.controller?.signal.aborted) throw new DOMException('Stopped','AbortError');
      if (!out.length) throw new UserError(uiText('만들어진 결과가 없습니다.'));
      fill(stage, h('div', { class: 'panel' }, resultView({
        outputs: out, inputs, ctx, saving: def.saving, resultCache: separate ? resultCache : undefined,
        note: typeof def.resultNote === 'function' ? def.resultNote(out) : def.resultNote,
        onBack: showWork, onReset: showEmpty,
      })));
      revealStage();
      ctx.done && ctx.done();
    } catch (e) {
      if (ctx.active === false) return;
      if (e?.name === 'AbortError' || st.controller?.signal.aborted) {
        showWork();
        if (st.controller?.signal.aborted) toast(t('작업을 중지했어요. 설정은 그대로입니다.', 'Stopped. Your options are unchanged.'));
        return;
      }
      showWork();
      if (def.replaceInput && Number.isInteger(e?.inputIndex) && st.files[e.inputIndex])
        return offerReplacement(e.inputIndex,describeError(e));
      console.error(e);
      toast(describeError(e), 'error', 6000);
    } finally { st.controller = null; st.running = false; }
  }

  choosePreset(options, ctx.modeDrafts?.get('presetName'));
  if (ctx.initialFiles && ctx.initialFiles.length) {
    showEmpty();
    offerFiles(ctx.initialFiles, accept, multi, addFiles, stage);
  } else showEmpty();

  return { addFiles, run, form, state: st };
}

/**
 * def.preview 로 쓰는 도우미: 선택한 첫 n쪽만 실제로 처리해서 결과의 첫 쪽을 보여 줍니다.
 *   preview: previewRun(1)
 */
export const previewRun = (n = 1, def, { keepOrder = false } = {}) => async ({ files, opts, ctx }) => {
  const small = await headPages(files[0], n, opts.pages, keepOrder);
  // 원본에서 이미 범위를 적용했으므로 복사본에는 전체 쪽을 사용합니다.
  const out = normOutputs(await def().run({ files: [small, ...files.slice(1)], opts: { ...opts, pages: '', _preview: true }, progress() {}, ctx }));
  const doc = await openDoc(out[0].blob);
  try {
    const sheet = await renderPage(doc, 1, { width: 560 * Math.min(2, window.devicePixelRatio || 1) });
    sheet.classList.add('preview-sheet');
    return sheet;
  } finally { doc.destroy(); }
};

// ── 쪽 고르기 격자 ─────────────────────────────────────────────────────
/**
 * 쪽 썸네일을 늘어놓고 눌러서 고르게 합니다(Shift+누르기로 범위 선택).
 * pageGrid(doc, { selected: [0부터], onChange(배열), thumbWidth }) → { el, get(), set(배열), all(), none(), destroy() }
 */
export function pageGrid(doc, { selected = [], onChange = () => {}, thumbWidth = 132 } = {}) {
  const sel = new Set(selected);
  let last = null, dead = false;
  const el = h('div', { class: 'thumbs', style: { '--tw': thumbWidth + 'px' } });
  el.style.setProperty('--tw', thumbWidth + 'px');
  const cells = [];
  const paint = () => cells.forEach((c, i) => c.classList.toggle('sel', sel.has(i)));
  const emit = () => { paint(); onChange([...sel].sort((a, b) => a - b)); };
  const io = new IntersectionObserver(es => {
    for (const e of es) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      const i = +e.target.dataset.i;
      queue(async () => {
        if (dead) return;
        try { fill(e.target.querySelector('.thumb-img'), await renderPage(doc, i + 1, { width: thumbWidth * 2 })); } catch { /* 그리지 못한 쪽은 빈칸 */ }
      });
    }
  }, { rootMargin: '400px' });
  for (let i = 0; i < doc.numPages; i++) {
    const cell = h('button', {
      type: 'button', class: 'thumb', dataset: { i },
      onclick: e => {
        if (e.shiftKey && last != null) { const [a, b] = [Math.min(last, i), Math.max(last, i)]; const on = !sel.has(i); for (let k = a; k <= b; k++) on ? sel.add(k) : sel.delete(k); }
        else sel.has(i) ? sel.delete(i) : sel.add(i);
        last = i;
        emit();
      },
    }, h('div', { class: 'thumb-img' }), h('span', { class: 'thumb-no' }, String(i + 1)), h('span', { class: 'thumb-check' }, icon('check')));
    cells.push(cell);
    el.append(cell);
    io.observe(cell);
  }
  paint();
  return {
    el,
    get: () => [...sel].sort((a, b) => a - b),
    set(arr) { sel.clear(); arr.forEach(i => sel.add(i)); emit(); },
    all() { for (let i = 0; i < doc.numPages; i++) sel.add(i); emit(); },
    none() { sel.clear(); emit(); },
    destroy() { dead = true; io.disconnect(); },
  };
}
