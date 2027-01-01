import { uiText } from '../lang.js';
// PDF 편집기 — 원문 변경, 쪽별 개체, 입력 양식을 한 사본에 저장합니다.
// 도구 id: edit / fill(글자) / annotate(형광펜) / sign(서명). 같은 화면을 시작 도구만 바꿔 씁니다.
import { h, fill, icon, toast, modal, confirmBox, debounce, clamp, typing, bindSaveShortcut } from '../core/dom.js';
import { ACCEPT, baseName, describeError, filterAccept, isImageFile, isPdfFile } from '../core/files.js';
import { openDoc, canvasBlob, newPdf, savePdf } from '../core/pdf.js';
import { dropzone, withProgress, showResult } from '../core/ui.js';
import { fileToCanvas, hasAlpha, flatten } from '../core/image.js';
import { LH, r2, pathOf, simplify, boundsOf, arrowParts, markPath, markWidth } from './_ed-geom.js';
import { thumbStrip } from './_ed-pages.js';
import { exportEdited } from './_ed-export.js';
import { askSignature } from './_ed-sign.js';

import { bounds, translate, arrange, reorder, snapMove, intersects } from './_ed-arrange.js';
import { t, buildFrame, action, names, layerList, alignButtons, hotkeys } from './_ed-frame.js';
import { sourceEditor } from './_ed-source.js';
import { measureTool } from './_ed-measure.js';
import { chooseRoster } from './_ed-roster.js';
import { scanEditor } from './_ed-scan-edit.js';
import { correctionPreview, writeScans } from './_ed-scan-copy.js';
import { fieldView } from './_ed-field-view.js';

const FAMILY = '"Pretendard Variable", Pretendard, -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}, ...kids) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null && v !== false) el.setAttribute(k, v);
  el.append(...kids.filter(k => k != null));
  return el;
};
const clone = o => JSON.parse(JSON.stringify(o));

const COLORS = ['#111111', '#2268e8', '#d92d20', '#1e8e5a'];
const HL_COLORS = ['#ffe100', '#8df07c', '#ff9fd6', '#86cdff'];
const COVER_COLORS = ['#ffffff', '#f2f2f2', '#111111'];
const DRAWS = new Set(['pen', 'highlight']);
const SHAPES = new Set(['rect', 'ellipse', 'line', 'arrow', 'cover']);
const MARKS = new Set(['check', 'circle', 'cross']);
const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 3, 4];
const HINTS = {
  select: t('드래그로 여러 개체를 선택하거나 Shift를 누르고 하나씩 선택하세요.','Drag to select multiple objects, or Shift-click them.'),
  source: t('파란 테두리의 원문을 눌러 고치세요. 대체 글꼴이 사용되며 읽기 순서, 기존 서명과 양식이 달라질 수 있습니다.','Select outlined text to edit. Replacement fonts, reading order, signatures and forms may change.'),
  hand: t('문서를 끌어 화면을 이동하세요.','Drag the page to pan.'),
  field: t('쪽을 눌러 입력칸을 놓으세요. 이름을 명단의 열 제목과 맞추면 개인별 PDF를 만들 수 있습니다.','Click to place a field. Match its name to a column in your roster to generate personalized PDFs.'),
  checkbox: t('체크박스를 놓을 곳을 누르세요.','Click to insert a checkbox.'),
  text: t('쪽을 누르고 입력하세요. 추가한 글자를 두 번 누르면 다시 고칠 수 있습니다.','Click the page to type. Double-click added text to edit it again.'),
  pen: uiText('쪽 위에서 끌어 손글씨를 씁니다.'),
  highlight: uiText('강조할 글자 위를 끌어 칠합니다. 옆으로 곧게 끌면 반듯한 띠가 됩니다.'),
  rect: uiText('끌어서 사각형을 그립니다.'), ellipse: uiText('끌어서 타원을 그립니다.'),
  line: uiText('끌어서 선을 긋습니다. Shift 를 누르면 반듯하게 그어집니다.'), arrow: uiText('끌어서 화살표를 그립니다.'),
  cover: uiText('가릴 곳을 끌어 덮습니다. 덮기만 하므로, 내용을 완전히 지우려면 ‘개인정보 가리기’를 쓰세요.'),
  check: uiText('표시할 칸을 누르세요.'), circle: uiText('표시할 곳을 누르세요.'), cross: uiText('표시할 곳을 누르세요.'),
};

// 글자 첫 줄의 기준선이 줄 상자 위에서 얼마나 내려와 있는지(글자 크기의 배수). 화면과 PDF가 같은 값을 씁니다.
const blCache = {};
function baselineRatio(bold) {
  const k = bold ? 'bold' : 'regular';
  if (blCache[k] != null) return blCache[k];
  const mark = h('span', { style: 'display:inline-block;width:0;height:0' });
  const box = h('div', { style: `position:absolute;left:-9999px;top:0;font:${bold ? 700 : 400} 100px/${LH} ${FAMILY};white-space:pre;letter-spacing:0` }, uiText('가'), mark);
  document.body.append(box);
  const v = (mark.getBoundingClientRect().bottom - box.getBoundingClientRect().top) / 100;
  box.remove();
  return (blCache[k] = v > 0.5 && v < 1.4 ? v : 1.05);
}
const mctx = document.createElement('canvas').getContext('2d');
function measureText(o) {
  mctx.font = `${o.bold ? 700 : 400} 100px ${FAMILY}`;
  try { mctx.fontKerning = 'none'; mctx.letterSpacing = '0px'; } catch { /* 옛 브라우저 */ }
  const lines = o.text.split('\n');
  o.w = Math.max(Math.max(0, ...lines.map(l => mctx.measureText(l).width)) * o.size / 100, o.size * 0.5);
  o.h = lines.length * LH * o.size;
}
const cleanText = t => String(t).replace(/\t/g, '    ').replace(/\r/g, '').replace(/[\u0000-\u0009\u000b-\u001f]/g, '');
const kindOf = o => (o.type === 'pen' ? (o.hl ? 'highlight' : 'pen') : o.type);
const toolKind = t => (MARKS.has(t) ? 'mark' : t);
function lineBox(o) { o.x = Math.min(o.x1, o.x2); o.y = Math.min(o.y1, o.y2); o.w = Math.abs(o.x2 - o.x1); o.h = Math.abs(o.y2 - o.y1); }

async function mount(root, ctx) {
  const host = h('div', { class: 'ed' });
  root.append(host);
  const st = {
    file: null, doc: null, pageNo: 1, sizes: [], pages: [], ids: new Set(), tool: 'select', zoom: 'auto', scale: 1, snap: true, changes: {},
    hist: [], hi: -1, dirty: false, edit: null, drag: null, token: 0, images: new Map(), clip: null, urls: [], uid: 0,
  };
  let source, measure, scan, forms, navigation = 0;
  // While a file is open, this screen has the tools of all its tabs, and the tabs are hidden.
  ctx.currentFiles = () => st.doc ? [st.file] : [];
  ctx.hasUnsavedChanges = () => !!st.doc && (st.dirty || !!st.edit || !!source?.dirty() || !!measure?.dirty());
  const style = {
    text: { color: '#111111', size: 14, bold: false, align: 'left', underline: false },
    pen: { color: '#1d3fbf', width: 2 },
    highlight: { color: HL_COLORS[0], width: 14 },
    rect: { color: '#d92d20', width: 1.5, fill: '' }, ellipse: { color: '#d92d20', width: 1.5, fill: '' },
    line: { color: '#d92d20', width: 1.5 }, arrow: { color: '#d92d20', width: 1.5 },
    cover: { fill: '#ffffff' }, mark: { color: '#111111' }, image: {},
  };
  let strip = null, ro = null, ui = null;

  const objs = () => st.pages[st.pageNo - 1] || (st.pages[st.pageNo - 1] = []);
  const editable = o => !o.hidden && !o.locked;
  const selected = () => objs().filter(o => st.ids.has(o.id) && editable(o));
  const selObj = () => st.ids.size === 1 ? selected()[0] : null;
  const single = id => { st.ids = new Set(id ? [id] : []); };
  // Form widgets always appear above regular content in the exported PDF.
  const paintOrder = list => list.filter(o=>o.type!=='field').concat(list.filter(o=>o.type==='field'));
  const fields = () => st.pages.flat().filter(o => o.type === 'field' && !o.hidden).concat(forms?.all() || []);
  const size = () => st.sizes[st.pageNo - 1] || { W: 595, H: 842 };
  const newId = () => 'o' + (++st.uid);

  // ── 시작 화면 ──
  function showStart() {
    fill(host, dropzone({
      accept: ACCEPT.pdf, title: uiText('PDF를 골라 주세요'),
      hint: ctx.id === 'sign' ? uiText('서명이나 도장을 넣을 PDF를 여기로 끌어다 놓거나 눌러서 고르세요') : uiText('편집할 PDF를 여기로 끌어다 놓거나 눌러서 고르세요'),
      onFiles: fs => load(fs[0]),
    }));
    if (ctx.id==='edit') {
      const create = async sample => {
        try {
          const file = await withProgress(host, async()=>{
            if (sample==='scan') {
              const {scanSample} = await import('./_ed-practice.js');
              return scanSample();
            }
            if (sample) {
              const {sampleFiles} = await import('../sample.js');
              return (await sampleFiles())[0];
            }
            const pdf = await newPdf();
            pdf.addPage([595.28,841.89]);
            return new File([await savePdf(pdf)],t('빈 문서.pdf','Blank.pdf'),{type:'application/pdf'});
          },t('문서 준비 중…','Preparing document…'));
          if (ctx.active!==false) await load(file);
        } catch(e) { toast(describeError(e),'error'); }
      };
      host.append(h('div',{class:'ed-start-actions'},
        h('button',{type:'button',class:'btn btn-sm ed-blank',onclick:()=>create(false)},icon('plus'),t('빈 A4로 시작','Start with blank A4')),
        h('button',{type:'button',class:'btn btn-sm ed-demo',onclick:()=>create(true)},icon('file'),t('예시 PDF 열기','Try sample PDF')),
        h('button',{type:'button',class:'btn btn-sm ed-scan-demo',onclick:()=>create('scan')},icon('scan'),t('스캔 양식 예시 열기','Try scanned form'))));
    }
  }

  async function load(file) {
    try {
      const doc = await withProgress(host, () => openDoc(file), uiText('PDF를 여는 중…'));
      if (ctx.active === false) { doc.destroy(); return; }
      close();
      Object.assign(st, { file, doc, pageNo: 1, sizes: [], pages: Array.from({ length: doc.numPages }, () => []), ids: new Set(), changes: {}, ocr: {}, values: {}, zoom: 'auto', clip: null, drag: null, hist: [], hi: -1, dirty: false });
      source = sourceEditor(file, doc);
      scan = scanEditor(doc, st, ()=>{ updateOverlay(); renderProps(); });
      measure = measureTool({ onChange: refreshInfo });
      pushHist(true);
      st.signed = false;
      st.tool = ['text', 'highlight'].includes(ctx.preset.tool) ? ctx.preset.tool : 'select';
      build();
      await goPage(1);
      if (ctx.preset.tool === 'sign') addSignature();
    } catch (e) { toast(describeError(e), 'error'); }
  }

  function close() {
    ++navigation; ++st.token;
    source?.destroy(); measure?.destroy(); scan?.leave(); forms?.destroy();
    forms = scan = null;
    source = measure = null; lastNudge = null;
    if (strip) strip.destroy();
    if (ro) ro.disconnect();
    if (st.doc) st.doc.destroy();
    st.urls.forEach(u => URL.revokeObjectURL(u));
    st.urls = []; st.images.clear();
    strip = ro = ui = null; st.doc = st.file = st.edit = st.clip = st.drag = null;
    st.pages = []; st.changes = {}; st.ocr = {}; st.values = {}; st.hist = []; st.dirty = false;
  }

  function scanPreview(n) {
    return st.ocr[n] ? correctionPreview(scan.scan(n),st.ocr[n],s,mctx,FAMILY) : [];
  }
  function applyFields(chosen) {
    if (fields().length + chosen.length > 500) {
      toast(t('한 PDF에 입력칸을 500개까지 추가할 수 있습니다.','Use up to 500 fields per PDF.'),'warn');
      return;
    }
    const added = chosen.map(box=>({...box,id:newId(),type:'field',size:Math.min(12,box.h*.65),
      value:box.kind==='checkbox' ? false : ''}));
    objs().push(...added);
    pickTool('select');
    st.ids = new Set(added.map(o=>o.id));
    changed();
    toast(t('입력칸 '+added.length+'개를 추가했습니다.', 'Added '+added.length+' fields.'),'ok');
  }

  // ── 화면 만들기 ──
  function build() {
    const u = ui = { toolBtns: {} };
    u.svg = s('svg', { class: 'ed-svg' });
    u.layer = h('div', { class: 'ed-ui' });
    u.stage = h('div', { class: 'ed-stage' }, u.svg, u.layer);
    u.scroll = h('div', { class: 'ed-scroll', tabindex: 0, 'aria-label':t('문서 화면','Document view') }, u.stage);
    strip = thumbStrip(st.doc, { onPick: goPage, overlay(n,pt) {
      const list = st.pages[n-1].filter(o=>!o.hidden).concat(forms.fields(n).filter(o=>o.value!==o.initial));
      if (!list.length && !st.ocr[n]) return null;
      const {W,H}=st.sizes[n-1] || (pt ? {W:pt.width,H:pt.height} : size());
      return s('svg',{class:'ed-thumb-art',viewBox:'0 0 '+W+' '+H,'aria-hidden':'true'},
        ...scanPreview(n),...paintOrder(list).map(o=>drawObj(o,true)));
    }});
    forms = fieldView({doc:st.doc,st,stage:u.stage,scan,
      onReady:()=>{ if (ui===u && !(typing(document.activeElement) && u.props.contains(document.activeElement))) renderProps(); },
      onFocus:()=>{ if (st.ids.size) select(null); },
      onInput:o=>pushHist(false,o.kind==='text'?o.id:null,true),onApply:applyFields});
    buildFrame(u, st, { pickTool, undo, redo, changeFile, save, goPage, setZoom, stepZoom, setPanel }, strip);
    fill(host, u.room);
    u.panel = 'props';
    u.compact = window.innerWidth <= 900;
    u.pagesOpen = window.innerWidth > 720;
    u.inspectorOpen = !u.compact;
    syncPanels();
    u.scroll.focus({preventScroll:true});
    u.scroll.addEventListener('wheel', e => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom(clamp(st.scale * Math.exp(-e.deltaY * 0.009),0.25,4),e);
    }, {passive:false});

    const stg = u.stage;
    stg.addEventListener('pointerdown', onDown);
    stg.addEventListener('pointermove', onMove);
    stg.addEventListener('pointerup', onUp);
    stg.addEventListener('pointercancel', cancelDrag);
    stg.addEventListener('lostpointercapture', e => { if (st.drag?.pointer === e.pointerId) cancelDrag(); });
    stg.addEventListener('mousedown', e => { if (!typing(e.target) && !e.target.closest('button')) e.preventDefault(); });
    stg.addEventListener('dblclick', e => { const o = hitObj(e); if (o && o.type === 'text' && editable(o) && !st.edit) { select(o.id); startEdit(o); } });
    stg.addEventListener('dragover', e => e.preventDefault());
    stg.addEventListener('drop', e => {
      e.preventDefault(); e.stopPropagation();
      if (['ocr','detect','measure','source'].includes(st.tool)) return;
      const f = [...e.dataTransfer.files].find(isImageFile);
      if (f) addImageFile(f, pt(e));
    });
    ro = new ResizeObserver(debounce(() => {
      if (ui !== u || !u.scroll.isConnected) return;
      if (u.compact !== (innerWidth <= 900)) {
        u.compact = innerWidth <= 900;
        u.inspectorOpen = !u.compact || ['measure','ocr','detect'].includes(st.tool);
        u.pagesOpen = innerWidth > 720;
        syncPanels();
      }
      if (typeof st.zoom !== 'number' && st.sizes[st.pageNo-1]) renderPageView();
    }, 100));
    ro.observe(u.scroll);
    refreshTools(); refreshHist();
  }

  function syncPanels() {
    const u = ui;
    u.side.hidden = !u.pagesOpen;
    u.inspector.hidden = !u.inspectorOpen;
    u.layers.hidden = u.panel !== 'layers';
    u.props.hidden = u.panel !== 'props';
    for (const [el, active] of [[u.pagesBtn,u.pagesOpen], [u.propsBtn,u.inspectorOpen && !u.props.hidden],
      [u.layersBtn,u.inspectorOpen && !u.layers.hidden],[u.ptab,!u.props.hidden],[u.ltab,!u.layers.hidden]])
      el.setAttribute('aria-pressed',String(active));
  }
  function setPanel(key, force = false) {
    if (key==='layers' && !commit()) return;
    if (key === 'pages') {
      ui.pagesOpen = !ui.pagesOpen;
      if (ui.compact && ui.pagesOpen) ui.inspectorOpen = false;
    } else if (key === 'close') ui.inspectorOpen = false;
    else {
      ui.inspectorOpen = force || ui.panel !== key || !ui.inspectorOpen;
      ui.panel = key;
      if (ui.inspectorOpen && innerWidth <= 720) ui.pagesOpen = false;
    }
    syncPanels(); renderProps();
  }

  function commit() {
    // A keyboard save can arrive before an inspector input fires change.
    if (ui?.props.contains(document.activeElement) && typing(document.activeElement)) document.activeElement.blur();
    if (source?.commit() === false) return false;
    commitEdit();
    return true;
  }
  async function goPage(n) {
    if (!ui || st.drag || !commit()) return;
    n = clamp(n, 1, st.doc.numPages);
    const ticket = ++navigation;
    try {
      if (!st.sizes[n - 1]) {
        const page = await st.doc.getPage(n);
        if (ticket !== navigation) return;
        const v = page.getViewport({ scale: 1 });
        st.sizes[n - 1] = { W: v.width, H: v.height };
      }
    } catch(e) {
      if (ticket === navigation) toast(describeError(e),'error');
      return;
    }
    if (n !== st.pageNo) {
      scan.leave(); forms.leave();
      ui.stage.querySelector('.ed-canvas')?.remove();
      ui.scroll.scrollTop = ui.scroll.scrollLeft = 0;
    }
    single(null); st.pageNo = n;
    ui.pageLab.value = n;
    ui.prev.disabled = n <= 1; ui.next.disabled = n >= st.doc.numPages;
    strip.setCurrent(n);
    if (innerWidth <= 720) {
      ui.pagesOpen = false;
      if (['measure','ocr','detect'].includes(st.tool)) ui.inspectorOpen = true;
      syncPanels();
    }
    if (st.tool==='detect') forms.find();
    renderProps();
    await renderPageView();
  }

  function refreshInfo() {
    if (!ui) return;
    const {W,H} = size(), count = st.ids.size;
    ui.line.textContent = count ? count + t('개 선택',' selected') : names[st.tool] + '   ·   ' +
      Math.round(W*25.4/72) + ' × ' + Math.round(H*25.4/72) + ' mm';
    ui.status.textContent = measure?.dirty() && !st.dirty ? t('측정값 저장 전','CSV unsaved') : st.dirty ? t('저장 전','Unsaved') : st.hi > 0 ? t('사본 생성됨','Copy generated') : t('원본','Original');
    ui.status.classList.toggle('dirty',st.dirty || !!measure?.dirty());
  }
  function updateOverlay() {
    forms.sync();
    const n = st.pageNo;
    const ocr = st.tool==='ocr' || (st.tool==='source' && st.ocr[n]);
    const record = ocr && !st.changes[n] && !scan.busy() ? scan.scan(n) : null;
    if (record || (st.tool==='source' && !ocr)) {
      source.show({page:n,stage:ui.stage,changes:record ? st.ocr : st.changes,scan:record,
        onScan:()=>pickTool('ocr'),onChange(changes) {
          if (record) { st.ocr = changes; pushHist(); renderObjects(); }
          else { st.changes = changes; pushHist(); renderPageView(); }
          renderProps();
        }});
    } else source.hide();
    if (st.tool === 'measure') measure.show({stage:ui.stage,page:st.pageNo,scale:st.scale,size:size()});
    else measure.hide();
  }
  async function renderPageView() {
    const token = ++st.token, u = ui, { W, H } = size();
    const fit = Math.max(120,u.scroll.clientWidth - (innerWidth<=720 ? 24 : 52))/W;
    const ratio = st.zoom === 'auto' ? Math.min(fit,1.25) : st.zoom === 'width' ? fit :
      st.zoom === 'page' ? Math.min(fit,Math.max(90,u.scroll.clientHeight - 52)/H) : st.zoom;
    const cssW = Math.max(1,Math.round(W * Math.min(ratio,6)));
    st.scale = cssW / W;
    u.stage.style.width = cssW + 'px';
    u.stage.style.height = Math.round(cssW * H / W) + 'px';
    u.svg.setAttribute('viewBox','0 0 ' + r2(W) + ' ' + r2(H));
    u.zoomLab.textContent = Math.round(st.scale * 100) + '%';
    u.fitPage.setAttribute('aria-pressed',String(st.zoom === 'page'));
    renderObjects(); updateOverlay();
    try {
      const c = await source.render(st.pageNo,st.changes,{width:Math.round(cssW * Math.min(window.devicePixelRatio || 1,2))});
      if (token !== st.token || ui !== u) return;
      c.className = 'ed-canvas';
      strip.setPreview(st.pageNo,c);
      const old = u.stage.querySelector('.ed-canvas');
      if (old) old.replaceWith(c); else u.stage.prepend(c);
    } catch (e) { if (token === st.token) toast(describeError(e), 'error'); }
  }

  function drawObj(o,thumbnail = false) {
    const g = s('g', { 'data-id': thumbnail ? null : o.id, class: o.locked ? 'ed-locked' : null, opacity: o.opacity ?? 1 });
    const hit = (el, w) => { el.setAttribute('class', 'ed-hit'); el.setAttribute('stroke-width', Math.max(w + 6, 12 / st.scale)); return el; };
    const box = () => s('rect', { x: r2(o.x), y: r2(o.y), width: r2(o.w), height: r2(o.h), class: 'ed-hitbox' });
    if (o.type === 'field') {
      g.append(s('rect',{x:o.x,y:o.y,width:o.w,height:o.h,stroke:'#8193ae','stroke-width':1,fill:'#fff'}));
      if (o.kind === 'checkbox' && o.value) {
        g.append(s('path',{d:markPath({...o,kind:'check'}),stroke:'#14223a','stroke-width':o.h * 0.105,fill:'none'}));
      } else if (o.kind === 'text') {
        const id = (thumbnail ? 'thumb-' : 'clip-') + o.id;
        g.append(s('clipPath',{id},s('rect',{x:o.x,y:o.y,width:o.w,height:o.h})),
          s('text',{class:'ed-t',x:o.x+3,y:o.y+o.h/2+o.size*.35,fill:o.value?'#14223a':'#6179a0',
            'font-size':o.size,'clip-path':'url(#'+id+')'},o.value || o.name));
      }
      g.append(box());
    } else if (o.type === 'text') {
      const bl = baselineRatio(o.bold);
      const t = s('text', { 'font-size': o.size, 'font-weight': o.bold ? 700 : 400, fill: o.color, class: 'ed-t' });
      const offset = o.align === 'center' ? .5 : o.align === 'right' ? 1 : 0;
      t.setAttribute('text-anchor',offset===1?'end':offset?'middle':'start');
      if (o.underline) t.setAttribute('text-decoration','underline');
      o.text.split('\n').forEach((line, i) => t.append(s('tspan', { x: r2(o.x + o.w * offset), y: r2(o.y + (bl + i * LH) * o.size) }, line)));
      if (!thumbnail && st.edit && st.edit.o === o) t.style.visibility = 'hidden';
      g.append(box(), t);
    } else if (o.type === 'pen') {
      const d = pathOf(o.pts);
      const p = s('path', { d, fill: 'none', stroke: o.color, 'stroke-width': o.width, 'stroke-linejoin': 'round', 'stroke-linecap': o.straight ? 'butt' : 'round' });
      if (o.hl) { p.setAttribute('stroke-opacity', 0.4); p.style.mixBlendMode = 'multiply'; }
      g.append(p, hit(s('path', { d, fill: 'none' }), o.width));
    } else if (o.type === 'rect' || o.type === 'ellipse') {
      const a = { fill: o.fill || 'none', stroke: o.color, 'stroke-width': o.width };
      const mk = () => (o.type === 'rect'
        ? s('rect', { x: r2(o.x), y: r2(o.y), width: r2(o.w), height: r2(o.h) })
        : s('ellipse', { cx: r2(o.x + o.w / 2), cy: r2(o.y + o.h / 2), rx: r2(o.w / 2), ry: r2(o.h / 2) }));
      const el = mk();
      for (const k in a) el.setAttribute(k, a[k]);
      if (o.fill) el.setAttribute('class', 'ed-solid');
      const hh = mk(); hh.setAttribute('fill', 'none');
      g.append(el, hit(hh, o.width));
    } else if (o.type === 'cover') {
      g.append(s('rect', { x: r2(o.x), y: r2(o.y), width: r2(o.w), height: r2(o.h), fill: o.fill, class: 'ed-cover' }));
    } else if (o.type === 'line' || o.type === 'arrow') {
      let ex = o.x2, ey = o.y2;
      if (o.type === 'arrow') { const a = arrowParts(o); ex = a.ex; ey = a.ey; g.append(s('path', { d: a.head, fill: o.color })); }
      g.append(s('line', { x1: r2(o.x1), y1: r2(o.y1), x2: r2(ex), y2: r2(ey), stroke: o.color, 'stroke-width': o.width, 'stroke-linecap': o.type === 'arrow' ? 'butt' : 'round' }),
        hit(s('line', { x1: r2(o.x1), y1: r2(o.y1), x2: r2(o.x2), y2: r2(o.y2) }), o.width));
    } else if (o.type === 'mark') {
      const w = markWidth(o), a = { fill: 'none', stroke: o.color, 'stroke-width': r2(w), 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
      g.append(box(), o.kind === 'circle'
        ? s('ellipse', { cx: r2(o.x + o.w / 2), cy: r2(o.y + o.h / 2), rx: r2((o.w - w) / 2), ry: r2((o.h - w) / 2), ...a })
        : s('path', { d: markPath(o), ...a }));
    } else if (o.type === 'image') {
      const im = st.images.get(o.img);
      g.append(s('image', { href: im ? im.url : '', x: r2(o.x), y: r2(o.y), width: r2(o.w), height: r2(o.h), preserveAspectRatio: 'none', class: 'ed-img' }));
    }
    if (thumbnail) g.querySelectorAll('.ed-hit,.ed-hitbox').forEach(el=>el.remove());
    return g;
  }
  function renderObjects() {
    const list = paintOrder(objs().filter(o=>!o.hidden));
    ui.svg.replaceChildren(...scanPreview(st.pageNo),...list.map(o=>drawObj(o)));
    layoutUi();
  }
  function redraw(o) {
    const old = ui.svg.querySelector(`[data-id="${o.id}"]`), g = drawObj(o);
    if (old) old.replaceWith(g); else { renderObjects(); return; }
    layoutUi();
  }

  // 고른 것의 테두리·손잡이, 입력 중인 글상자의 위치
  function layoutUi() {
    const L = ui.layer, sc = st.scale;
    L.querySelectorAll('.ed-sel,.box-h').forEach(el => el.remove());
    if (st.edit) placeEditor();
    if (st.edit) return;
    const o = selObj();
    if (!o) {
      for (const item of selected()) {
        L.append(h('div',{class:'ed-sel ed-multiple',style:{left:item.x*sc+'px',top:item.y*sc+'px',
          width:Math.max(2,item.w*sc)+'px',height:Math.max(2,item.h*sc)+'px'}}));
      }
      return;
    }
    if (o.type === 'line' || o.type === 'arrow') {
      for (const k of ['p1', 'p2']) L.append(h('span', { class: 'box-h ed-pt', dataset: { k }, style: { left: o['x' + k[1]] * sc + 'px', top: o['y' + k[1]] * sc + 'px' } }));
      return;
    }
    const corners = ['text', 'pen', 'mark', 'image'].includes(o.type) || o.kind === 'checkbox';
    const pad = o.type === 'text' ? 3 : 0;
    const f = h('div', { class: 'ed-sel', style: { left: o.x * sc - pad + 'px', top: o.y * sc - pad + 'px', width: o.w * sc + pad * 2 + 'px', height: o.h * sc + pad * 2 + 'px' } });
    for (const k of corners ? ['nw', 'ne', 'se', 'sw'] : ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) f.append(h('span', { class: 'box-h ' + k, dataset: { k } }));
    L.append(f);
  }

  // ── 고르기·기록 ──
  function select(id, extend = false) {
    if (extend && id) {
      if (st.ids.has(id)) st.ids.delete(id); else st.ids.add(id);
    } else single(id);
    layoutUi(); renderProps();
  }
  function changed() {
    pushHist(); renderObjects(); renderProps();
  }
  function toggleLayer(o, key) {
    commitEdit();
    o[key] = !o[key];
    if (!editable(o)) st.ids.delete(o.id);
    changed();
  }
  function chooseLayer(o,extend) {
    pickTool('select');
    select(o.id,extend);
    const box = ui.svg.querySelector('[data-id="'+o.id+'"]');
    box?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  let lastNudge = null, cleanState = '';
  function pushHist(silent, nudgeId, allPages = false) {
    const now = performance.now();
    const data = JSON.stringify([st.pages,st.changes,st.ocr,st.values]);
    if (silent) cleanState = data;
    if (st.hist[st.hi]?.data === data) return;
    const entry = {page:st.pageNo,data};
    if (nudgeId && lastNudge?.id === nudgeId && now-lastNudge.time < 500) st.hist[st.hi] = entry;
    else {
      st.hist.length = st.hi + 1;
      st.hist.push(entry);
      if (st.hist.length > 120) st.hist.shift();
      st.hi = st.hist.length - 1;
    }
    lastNudge = nudgeId ? {id:nudgeId,time:now} : null;
    st.dirty = data !== cleanState;
    refreshHist(); refreshDots(allPages ? null : st.pageNo);
  }
  function restore(delta) {
    if (st.drag || ui.saving) return;
    source.cancel(); commitEdit();
    if (st.tool==='detect' || scan.busy()) pickTool('select');
    const i = st.hi + delta;
    if (i < 0 || i >= st.hist.length) return;
    lastNudge = null;
    const target = st.hist[Math.max(i, st.hi)].page;
    st.hi = i; single(null);
    [st.pages, st.changes, st.ocr, st.values] = JSON.parse(st.hist[i].data);
    st.dirty = st.hist[i].data !== cleanState;
    refreshHist(); refreshDots();
    if (target !== st.pageNo) goPage(target);
    else { renderProps(); renderPageView(); }
  }
  const undo = () => restore(-1), redo = () => restore(1);
  function refreshHist() {
    if (!ui) return;
    ui.undo.disabled = st.hi <= 0; ui.redo.disabled = st.hi >= st.hist.length - 1; refreshInfo();
  }
  function refreshDots(page) {
    if (!strip) return;
    const update = n => strip.setBadge(n,st.pages[n-1].length || st.changes[n] || st.ocr[n] || forms.fields(n).some(o=>o.value!==o.initial) ? true : '');
    if (page) update(page);
    else st.pages.forEach((_,i)=>update(i+1));
    strip.refreshObjects(page);
  }
  function refreshTools() {
    for (const [id, b] of Object.entries(ui.toolBtns)) {
      b.classList.toggle('on', id === st.tool);
      if (!['image', 'sign', 'date'].includes(id)) b.setAttribute('aria-pressed', String(id === st.tool));
    }
    ui.stage.dataset.tool = st.tool;
  }

  function pickTool(id) {
    if (st.drag || !commit()) return;
    if (id==='source' && st.ocr[st.pageNo]) id='ocr';
    if (['image','sign','date'].includes(id) && ['source','measure','ocr','detect'].includes(st.tool)) pickTool('select');
    if (id === 'image') return pickImage();
    if (id === 'sign') return addSignature();
    if (id === 'date') return addDate();
    if (st.tool==='ocr' && id!=='ocr') scan.leave();
    if (st.tool==='detect') forms.leave();
    st.tool = id;
    if (id !== 'select') {
      single(null); ui.panel='props';
      if (!ui.compact || ['measure','ocr','detect'].includes(id)) ui.inspectorOpen=true;
      if (ui.compact && id==='source') ui.inspectorOpen=false;
      if (ui.inspectorOpen && innerWidth <= 720) ui.pagesOpen=false;
      syncPanels();
    }
    refreshTools(); layoutUi(); updateOverlay(); renderProps();
    if (id==='ocr') scan.run();
    if (id==='detect') forms.find();
  }

  function transform(action) {
    if (arrange(selected(), action, size())) changed();
  }
  function stack(action) {
    if (selected().some(o=>o.type==='field')) return;
    const regular = objs().filter(o=>o.type!=='field');
    if (reorder(regular,st.ids,action)) {
      st.pages[st.pageNo-1]=regular.concat(objs().filter(o=>o.type==='field'));
      changed();
    }
  }
  function geometry(list) {
    const {W,H} = size(), b = bounds(list);
    const labels = {x:'X',y:'Y',w:t('너비','W'),h:t('높이','H')};
    const coord = key => {
      const input = h('input',{type:'number',step:.1,value:r2(b[key]),'aria-label':labels[key]+' (pt)',
        onkeydown:e=>{ if(e.key==='Enter') input.blur(); },
        onchange:()=>{
          if (!input.value || !Number.isFinite(+input.value)) { input.value=r2(b[key]); return; }
          const v = clamp(+input.value,0,key==='x'||key==='w'?W:H);
          if (key==='x'||key==='y') {
            for (const o of list) translate(o,o,key==='x'?v-b.x:0,key==='y'?v-b.y:0);
          } else {
            const o = list[0];
            if (['text','pen','mark','image'].includes(o.type) || o.kind==='checkbox') {
              const scale = Math.max(4,v)/o[key];
              resize(o,clone(o),'se',{x:o.x+o.w*scale,y:o.y+o.h*scale});
            } else resize(o,clone(o),'se',{x:o.x+(key==='w'?v:b.w),y:o.y+(key==='h'?v:b.h)});
          }
          changed();
        }});
      input.disabled = !['x','y'].includes(key) && (list.length>1 || 'x1' in list[0]);
      return h('label',null,labels[key],input);
    };
    return h('div',{class:'ed-coords'},Object.keys(labels).map(coord));
  }
  function editField(o) {
    const name = h('input',{class:'inp',value:o.name,maxLength:100,autocomplete:'off',
      onchange:()=>{ name.value = o.name = name.value.trim() || o.name; pushHist(); redraw(o); }});
    const check = o.kind==='checkbox';
    const value = h('input',check?{type:'checkbox',checked:o.value}:{class:'inp',value:o.value,maxLength:1000,autocomplete:'off'});
    value.addEventListener('input',()=>{
      o.value = check ? value.checked : cleanText(value.value);
      pushHist(false,'field-'+o.id); redraw(o);
    });
    return h('div',{class:'ed-field'},
      h('label',null,t('이름 · 명단 열 제목','Name · column header'),name),
      h('label',{class:check?'ed-tick':''},check?t('기본 체크','Checked by default'):t('기본값','Default value'),value),
      h('p',{class:'ed-note'},t('입력칸은 다른 개체 위에 놓입니다. 빈칸에 표시되는 이름은 편집기에서만 보입니다.',
        'Fields sit above page objects. Names in empty fields are editor hints.')));
  }
  // ── 속성 줄 ──
  function renderProps() {
    if (!ui) return;
    refreshInfo();
    if (ui.panel==='layers') {
      layerList(ui.layers,paintOrder(objs()),st.ids,chooseLayer,toggleLayer); return;
    }
    if (st.tool==='measure') { fill(ui.props,measure.panel); return; }
    if (st.tool==='ocr' || (st.tool==='source' && st.ocr[st.pageNo])) { fill(ui.props,scan.panel()); return; }
    if (st.tool==='detect') {
      fill(ui.props,forms.panel(),fields().length ? action(t('명단으로 PDF 만들기','Create from roster'),generate,
        'table','ed-command ed-roster',t('명단으로 PDF 만들기','Create from roster')) : null);
      return;
    }
    const list = selected(), o = selObj();
    const kind = list.length>1 ? 'multi' : o ? kindOf(o) : toolKind(st.tool);
    const def = style[kind] || {};
    const cur = o || def;
    const set = (key, val, keep) => {
      if (key!=='opacity') def[key] = val;
      if (o) { o[key] = val; if (o.type === 'text') measureText(o); redraw(o); if (!keep && !st.edit) pushHist(); }
      if (!keep) {
        renderProps();
        st.edit?.ta.focus({preventScroll:true});
      }
    };
    const sw = (label, key, colors, none) => h('div', { class: 'ed-prop' }, h('span', { class: 'ed-prop-l' }, label),
      h('div', { class: 'swatches' },
        none ? h('button', { class: 'swatch ed-none' + (!cur[key] ? ' on' : ''), type: 'button', title: uiText('없음'), onclick: () => set(key, '') }) : null,
        colors.map(c => h('button', { class: 'swatch' + (cur[key] === c ? ' on' : ''), type: 'button', title: c, style: { background: c }, onclick: () => set(key, c) })),
        h('input', { type: 'color', value: cur[key] || '#ffffff', title: uiText('다른 색'), oninput: e => set(key, e.target.value, true), onchange: e => set(key, e.target.value) })));
    const seg = (label, key, choices) => h('div', { class: 'ed-prop' }, h('span', { class: 'ed-prop-l' }, label),
      h('div', { class: 'seg' }, choices.map(([v, lab]) => h('button', { class: 'seg-b' + (cur[key] === v ? ' on' : ''), type: 'button', onclick: () => set(key, v) }, lab))));
    const title = text => h('div',{class:'ed-panel-title'},text);
    const note = text => h('p',{class:'ed-note'},text);
    const command = (ko,en,symbol,fn,cls) => action(t(ko,en),fn,symbol,'ed-command '+(cls||''),t(ko,en));
    const name = list.length>1 ? list.length+t('개 선택',' selected') : o ?
      names[o.type==='mark' ? o.kind : o.type==='field' ? o.kind==='text'?'field':'checkbox' : kind] : names[st.tool];
    const items = [title(name)];
    if (st.signed) items.push(note(t('수정본의 기존 전자서명은 무효가 될 수 있습니다.','Edits may invalidate existing digital signatures.')));
    if (o?.type==='field') items.push(editField(o));
    if (kind === 'text') {
      const inp = h('input', { class: 'inp ed-num', type: 'number', min: 4, max: 200, step: 1, value: Math.round(cur.size * 10) / 10, 'aria-label': uiText('글자 크기'),
        onchange: () => set('size', clamp(+inp.value || 12, 4, 200)) });
      items.push(sw(uiText('색'), 'color', COLORS),
        h('div', { class: 'ed-prop' }, h('span', { class: 'ed-prop-l' }, uiText('크기')),
          h('button', { class: 'icon-btn sm', type: 'button', 'aria-label': uiText('글자 작게'), onclick: () => set('size', clamp(Math.round(cur.size) - 1, 4, 200)) }, icon('minus')), inp,
          h('button', { class: 'icon-btn sm', type: 'button', 'aria-label': uiText('글자 크게'), onclick: () => set('size', clamp(Math.round(cur.size) + 1, 4, 200)) }, icon('plus'))),
        h('div',{class:'ed-two'},
          action(uiText('굵게'),()=>set('bold',!cur.bold),null,'ed-format'+(cur.bold?' on':''),h('b',null,uiText('굵게'))),
          action(t('밑줄','Underline'),()=>set('underline',!cur.underline),null,'ed-format'+(cur.underline?' on':''),h('u',null,t('밑줄','Underline')))),
        seg(t('정렬','Align'),'align',[['left',t('왼쪽','Left')],['center',t('가운데','Center')],['right',t('오른쪽','Right')]]));
      if (o && !st.edit) items.push(command('글자 편집','Edit text','edit',()=>startEdit(o),'ed-edit-text'));
    } else if (kind === 'pen') items.push(sw(uiText('색'), 'color', ['#1d3fbf', ...COLORS.filter(c => c !== '#2268e8')]), seg(uiText('굵기'), 'width', [[1.2, uiText('가늘게')], [2, uiText('보통')], [3.5, uiText('굵게')]]));
    else if (kind === 'highlight') items.push(sw(uiText('색'), 'color', HL_COLORS), seg(uiText('굵기'), 'width', [[9, uiText('가늘게')], [14, uiText('보통')], [22, uiText('굵게')]]));
    else if (kind === 'rect' || kind === 'ellipse') items.push(sw(uiText('선'), 'color', COLORS), seg(uiText('굵기'), 'width', [[0.8, uiText('가늘게')], [1.5, uiText('보통')], [3, uiText('굵게')]]), sw(uiText('채우기'), 'fill', ['#ffffff', '#fff3b0', '#dbeaff'], true));
    else if (kind === 'line' || kind === 'arrow') items.push(sw(uiText('색'), 'color', COLORS), seg(uiText('굵기'), 'width', [[0.8, uiText('가늘게')], [1.5, uiText('보통')], [3, uiText('굵게')]]));
    else if (kind === 'cover') items.push(sw(uiText('가리개 색'), 'fill', COVER_COLORS));
    else if (kind === 'mark') items.push(sw(uiText('색'), 'color', COLORS));
    if (o && !['field','cover'].includes(kind) && !st.edit) {
      const output = h('output',null,Math.round((o.opacity??1)*100)+'%');
      const slider = h('input',{type:'range',min:5,max:100,value:Math.round((o.opacity??1)*100),
        oninput:()=>{ o.opacity = slider.value/100; output.textContent = slider.value+'%'; redraw(o); },
        onchange:()=>pushHist()});
      items.push(h('label',{class:'ed-opacity'},t('불투명도','Opacity'),slider,output));
    }
    if (list.length && !st.edit) {
      items.push(title(t('위치와 크기','Position and size')+' · pt'),geometry(list),
        title(list.length>1?t('선택 영역에 정렬','Align selection'):t('쪽에 정렬','Align to page')),
        alignButtons(list.length,transform));
      if (list.every(item=>item.type!=='field')) items.push(h('div',{class:'ed-two'},
        command('앞으로','Forward','up',()=>stack('forward'),'ed-forward'),
        command('뒤로','Backward','down',()=>stack('backward'),'ed-backward')));
      items.push(h('div',{class:'ed-two'},command('복제','Duplicate','copy',duplicate,'ed-duplicate'),
        command('삭제','Delete','trash',removeSel,'ed-delete')));
      if (st.doc.numPages>1) items.push(command('모든 쪽에 넣기','Repeat on all pages','files',toAllPages));
    } else if (!st.edit) {
      items.push(note(HINTS[st.tool] || ''));
      if (kind==='select') items.push(
        title(t('문서 정보','Document')),
        h('div',{class:'ed-summary'},[
          [t('현재 쪽 크기','Page size'),Math.round(size().W*25.4/72)+' × '+Math.round(size().H*25.4/72)+' mm'],
          [t('이 쪽의 개체','Objects on page'),objs().length],
          [t('수정한 원문','Text edits'),[...Object.values(st.changes),...Object.values(st.ocr)].reduce((n,a)=>n+Object.keys(a).length,0)],
          [t('기존 양식','Existing fields'),forms.fields(st.pageNo).length]]
          .map(([label,value])=>h('div',null,label,h('strong',null,value)))),
        command('원문 수정','Edit original text','edit',()=>pickTool('source')),
        command('스캔 글자 OCR 수정','Edit a scan with OCR','ocr',()=>pickTool('ocr')),
        command('양식 인식','Find form fields','scan',()=>pickTool('detect')),
        command('입력칸 추가','Add text field','form',()=>pickTool('field')));
      if (kind==='select' && forms.fields(st.pageNo).length) items.push(note(t(
        '파란 입력칸과 체크박스에 바로 입력하세요. 같은 이름의 기존 양식은 함께 바뀝니다.',
        'Fill the blue fields directly. Original fields with the same name share one value.')));
    }
    if (fields().length && !st.edit) items.push(title(t('PDF 양식','PDF form')),
      command('명단으로 PDF 만들기','Create from roster','table',generate,'ed-roster'));
    fill(ui.props,items);
  }

  // ── 글자 입력 ──
  function newText(p) {
    const d = style.text;
    const o = { id: newId(), type: 'text', x: p.x, y: p.y - d.size * LH / 2, w: 0, h: 0, text: '', ...d };
    measureText(o);
    objs().push(o);
    single(o.id);
    startEdit(o, true);
  }
  function startEdit(o, isNew) {
    const ta = h('textarea', { class: 'ed-ta', spellcheck: false, wrap: 'off', rows: 1, 'aria-label': uiText('글자 입력') });
    ta.value = o.text;
    st.edit = { o, ta, isNew };
    single(o.id);
    ta.addEventListener('input', () => { o.text = cleanText(ta.value); measureText(o); redraw(o); });
    ta.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.isComposing || e.keyCode===229) return;
      if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); commitEdit(); }
    });
    ta.addEventListener('blur', () => setTimeout(() => {
      if (st.edit?.ta === ta && document.activeElement !== ta && !ui.props.contains(document.activeElement)) commitEdit();
    },0));
    ui.layer.append(ta);
    redraw(o); renderProps();
    ta.focus({ preventScroll: true });
    if (!isNew) ta.select();
  }
  function placeEditor() {
    const { o, ta } = st.edit, sc = st.scale;
    Object.assign(ta.style, {
      left: o.x * sc + 'px', top: o.y * sc + 'px', width: (o.w + (o.align==='left'?o.size*1.5:1)) * sc + 'px', height: o.h * sc + 'px',
      textAlign:o.align || 'left', textDecoration:o.underline?'underline':'none',
      font: `${o.bold ? 700 : 400} ${o.size * sc}px/${LH} ${FAMILY}`, color: o.color,
    });
  }
  function commitEdit() {
    const e = st.edit;
    if (!e) return;
    st.edit = null;
    e.ta.remove();
    const o = e.o;
    o.text = cleanText(o.text).replace(/\s+$/, '');
    if (!o.text.trim()) {
      const list = st.pages.find(a => a && a.includes(o));
      if (list) list.splice(list.indexOf(o), 1);
      single(null);
      if (!e.isNew) pushHist();
    } else {
      measureText(o);
      pushHist();
      if (st.tool === 'text' && ctx.id !== 'fill') { st.tool='select'; refreshTools(); }
    }
    if (ui) { renderObjects(); renderProps(); }
  }

  // ── 마우스·터치 ──
  const pt = e => { const r = ui.stage.getBoundingClientRect(); return { x: (e.clientX - r.left) / st.scale, y: (e.clientY - r.top) / st.scale }; };
  const hitObj = e => { const g = e.target.closest && e.target.closest('[data-id]'); return g ? objs().find(o => o.id === g.dataset.id) : null; };
  const inBox = (o, p, pad) => p.x >= o.x - pad && p.x <= o.x + o.w + pad && p.y >= o.y - pad && p.y <= o.y + o.h + pad;
  const snap45 = (ax, ay, p) => {
    const dx = p.x - ax, dy = p.y - ay, a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(dx, dy);
    return { x: ax + Math.cos(a) * len, y: ay + Math.sin(a) * len };
  };

  function addField(p,check) {
    const {W,H}=size();
    const base = check ? t('확인','Check') : t('이름','Name');
    const others = new Set(fields().map(o=>o.name));
    let name = base;
    for (let i=2; others.has(name); i++) name = base+i;
    const h = Math.min(check?16:24,H,W);
    place({id:newId(),type:'field',kind:check?'checkbox':'text',name,
      x:p.x,y:p.y-h/2,w:check?h:Math.min(152,W),h,size:12,value:check?false:''});
    setPanel('props',true);
  }
  function onDown(e) {
    if (st.drag || e.button || typing(e.target) || ['source','measure','ocr','detect'].includes(st.tool)) return;
    if (ui.props.contains(document.activeElement)) document.activeElement.blur();
    const p = pt(e), hit = hitObj(e);
    commitEdit();
    const k = e.target.dataset?.k;
    const cur = selObj(), tool = st.tool;
    let d = null;
    if (k && cur) d = { mode:'resize', k, o:cur, o0:clone(cur), p };
    else if (tool === 'hand') {
      d = {mode:'pan',x:e.clientX,y:e.clientY,left:ui.scroll.scrollLeft,top:ui.scroll.scrollTop};
      ui.stage.classList.add('ed-panning');
    } else if (tool === 'field' || tool === 'checkbox') addField(p,tool==='checkbox');
    else if (tool === 'select') {
      const obj = hit && editable(hit) && objs().includes(hit) ? hit :
        (cur && inBox(cur,p,3/st.scale) ? cur : null);
      const extend = e.shiftKey || e.metaKey || e.ctrlKey;
      if (obj) {
        if (extend || !st.ids.has(obj.id)) select(obj.id,extend);
        if (st.ids.has(obj.id)) {
          const list = selected();
          d = {mode:'move',list,originals:clone(list),others:objs().filter(a=>!st.ids.has(a.id)),p};
        }
      } else {
        const prior = new Set(st.ids);
        if (!extend) select(null);
        d = {mode:'marquee',p,prior,extend,box:h('div',{class:'ed-marquee'})};
        ui.layer.append(d.box);
      }
    } else if (cur && !DRAWS.has(tool) && inBox(cur,p,3/st.scale)) {
      d = {mode:'move',list:[cur],originals:[clone(cur)],others:objs().filter(a=>a!==cur),p};
    }
    else if (tool === 'text') {
      const o = hitObj(e);
      if (o && o.type === 'text' && editable(o)) startEdit(o); else newText(p);
    } else if (DRAWS.has(tool)) {
      const hl = tool === 'highlight', df = style[tool];
      const o = { id: newId(), type: 'pen', pts: [p.x, p.y], color: df.color, width: df.width, x: p.x, y: p.y, w: 0, h: 0 };
      if (hl) o.hl = true;
      single(null); objs().push(o); redraw(o); renderProps();
      d = { mode: 'stroke', o, p };
    } else if (SHAPES.has(tool)) {
      const o = { id: newId(), type: tool, x: p.x, y: p.y, w: 0, h: 0, ...clone(style[tool]) };
      if (tool === 'line' || tool === 'arrow') Object.assign(o, { x1: p.x, y1: p.y, x2: p.x, y2: p.y });
      single(null); objs().push(o);
      d = { mode: 'shape', o, p };
    } else if (MARKS.has(tool)) {
      const sz = 16;
      const o = { id: newId(), type: 'mark', kind: tool, x: p.x - sz / 2, y: p.y - sz / 2, w: sz, h: sz, color: style.mark.color };
      objs().push(o); single(o.id); redraw(o); renderProps(); pushHist();
    }
    if (d) { d.pointer = e.pointerId; st.drag = d; try { ui.stage.setPointerCapture(e.pointerId); } catch { /* 합성 이벤트 */ } }
    e.preventDefault();
  }

  function guides(x, y) {
    ui.layer.querySelectorAll('.ed-guide').forEach(el=>el.remove());
    if (x!=null) ui.layer.append(h('i',{class:'ed-guide vertical',style:{left:x*st.scale+'px'}}));
    if (y!=null) ui.layer.append(h('i',{class:'ed-guide horizontal',style:{top:y*st.scale+'px'}}));
  }
  function moveAll(list, originals, dx, dy) {
    const b = bounds(originals), {W,H} = size();
    dx = clamp(dx,Math.min(8,b.w)-b.x-b.w, W-Math.min(8,b.w)-b.x);
    dy = clamp(dy,Math.min(8,b.h)-b.y-b.h, H-Math.min(8,b.h)-b.y);
    list.forEach((o,i)=>translate(o,originals[i],dx,dy));
  }
  function onMove(e) {
    const d = st.drag;
    if (!d || e.pointerId !== d.pointer) return;
    const p = pt(e), o = d.o;
    if (d.mode==='pan') {
      ui.scroll.scrollLeft=d.left+d.x-e.clientX; ui.scroll.scrollTop=d.top+d.y-e.clientY;
      return;
    }
    if (d.mode==='marquee') {
      const b = {x:Math.min(d.p.x,p.x),y:Math.min(d.p.y,p.y),w:Math.abs(p.x-d.p.x),h:Math.abs(p.y-d.p.y)};
      Object.assign(d.box.style,{left:b.x*st.scale+'px',top:b.y*st.scale+'px',width:b.w*st.scale+'px',height:b.h*st.scale+'px'});
      st.ids = new Set(d.extend ? d.prior : []);
      for (const item of objs()) if (editable(item) && intersects(item,b)) st.ids.add(item.id);
      layoutUi(); refreshInfo(); return;
    }
    if (d.mode === 'move') {
      let dx = p.x-d.p.x, dy = p.y-d.p.y;
      if (!d.moved && Math.hypot(dx, dy)*st.scale < 3) return;
      d.moved = true;
      const snap = snapMove(d.originals,d.others,size(),dx,dy,st.snap && !e.altKey ? 5/st.scale : -1);
      guides(snap.x,snap.y);
      moveAll(d.list,d.originals,snap.dx,snap.dy);
      for (const obj of d.list) ui.svg.querySelector('[data-id="'+obj.id+'"]')?.replaceWith(drawObj(obj));
      layoutUi(); return;
    } else if (d.mode === 'resize') { d.moved = true; resize(o, d.o0, d.k, p, e.shiftKey); }
    else if (d.mode === 'stroke') {
      for (const ev of (e.getCoalescedEvents && e.getCoalescedEvents().length ? e.getCoalescedEvents() : [e])) {
        const q = pt(ev), n = o.pts.length;
        if (Math.hypot(q.x - o.pts[n - 2], q.y - o.pts[n - 1]) * st.scale > 1.5) o.pts.push(r2(q.x), r2(q.y));
      }
    } else if (d.mode === 'shape') {
      if (o.type === 'line' || o.type === 'arrow') {
        const q = e.shiftKey ? snap45(o.x1, o.y1, p) : p;
        o.x2 = q.x; o.y2 = q.y; lineBox(o);
      } else {
        let w = Math.abs(p.x - d.p.x), hh = Math.abs(p.y - d.p.y);
        if (e.shiftKey && o.type !== 'cover') w = hh = Math.max(w, hh);
        o.x = p.x < d.p.x ? d.p.x - w : d.p.x; o.y = p.y < d.p.y ? d.p.y - hh : d.p.y; o.w = w; o.h = hh;
      }
    }
    redraw(o);
  }

  function endDrag() {
    st.drag = null;
    ui.stage.classList.remove('ed-panning');
    ui.layer.querySelectorAll('.ed-marquee,.ed-guide').forEach(el=>el.remove());
  }
  function cancelDrag() {
    const d = st.drag;
    if (!d) return;
    endDrag();
    if (d.mode==='move') d.list.forEach((obj,i)=>Object.assign(obj,d.originals[i]));
    else if (d.mode==='resize') Object.assign(d.o,d.o0);
    else if (d.mode==='marquee') st.ids=d.prior;
    else if (d.mode==='stroke'||d.mode==='shape') objs().splice(objs().indexOf(d.o),1);
    renderObjects(); renderProps();
  }
  function onUp(e) {
    const d = st.drag;
    if (!d || d.pointer!==e.pointerId) return;
    endDrag();
    if (d.mode === 'pan') return;
    if (d.mode === 'marquee') { renderProps(); return; }
    const o = d.o, list = objs();
    if (d.mode === 'move' || d.mode === 'resize') {
      if (d.moved) { pushHist(); renderProps(); }
      return;
    }
    if (d.mode === 'stroke') {
      let b = boundsOf(o.pts);
      if (o.hl && b.w > 12 && b.h < Math.max(5, b.w * 0.1)) {     // 옆으로 곧게 그은 형광펜은 반듯한 띠로
        const y = r2(b.y + b.h / 2);
        o.pts = [r2(b.x), y, r2(b.x + b.w), y]; o.straight = true;
      } else o.pts = simplify(o.pts, 0.25);
      b = boundsOf(o.pts);
      const m = o.width / 2;
      Object.assign(o, { x: b.x - m, y: b.y - m, w: b.w + m * 2, h: b.h + m * 2 });
      redraw(o); pushHist();
      return;
    }
    // 도형: 너무 작으면(그냥 누른 것) 버립니다.
    const len = o.type === 'line' || o.type === 'arrow' ? Math.hypot(o.x2 - o.x1, o.y2 - o.y1) : Math.min(o.w, o.h);
    if (len * st.scale < 5) { list.splice(list.indexOf(o), 1); renderObjects(); return; }
    single(o.id);
    redraw(o); renderProps(); pushHist();
  }

  function resize(o, o0, k, p, shift) {
    if (k === 'p1' || k === 'p2') {
      const other = k === 'p1' ? '2' : '1', me = k[1];
      const q = shift ? snap45(o['x' + other], o['y' + other], p) : p;
      o['x' + me] = q.x; o['y' + me] = q.y; lineBox(o);
      return;
    }
    const min = 4;
    let l = o0.x, t = o0.y, r = o0.x + o0.w, b = o0.y + o0.h;
    if (k.includes('w')) l = Math.min(p.x, r - min);
    if (k.includes('e')) r = Math.max(p.x, l + min);
    if (k.includes('n')) t = Math.min(p.y, b - min);
    if (k.includes('s')) b = Math.max(p.y, t + min);
    let w = r - l, hh = b - t;
    const lock = (['text', 'pen', 'mark', 'image'].includes(o0.type) || o.kind==='checkbox') && o0.w > 0 && o0.h > 0;
    if (lock) {
      const sc = Math.max(w / o0.w, hh / o0.h, 0.05);
      w = o0.w * sc; hh = o0.h * sc;
      if (k.includes('w')) l = r - w;
      if (k.includes('n')) t = b - hh;
    }
    if (o.type === 'text') {
      o.size = clamp(Math.round(o0.size * hh / o0.h * 10) / 10, 4, 200);
      measureText(o);
      o.x = k.includes('w') ? o0.x + o0.w - o.w : o0.x;
      o.y = k.includes('n') ? o0.y + o0.h - o.h : o0.y;
      return;
    }
    if (o0.pts) {
      const fx = o0.w ? w / o0.w : 1, fy = o0.h ? hh / o0.h : 1;
      o.pts = o0.pts.map((v, i) => r2(i % 2 ? t + (v - o0.y) * fy : l + (v - o0.x) * fx));
    }
    Object.assign(o, { x: l, y: t, w, h: hh });
  }

  // ── 넣기·지우기 ──
  function place(o) {
    const { W, H } = size();
    o.x = clamp(o.x, 0, Math.max(0, W - o.w)); o.y = clamp(o.y, 0, Math.max(0, H - o.h));
    objs().push(o);
    st.tool = 'select'; single(o.id);
    refreshTools(); updateOverlay(); redraw(o); renderProps(); pushHist();
  }
  // 지금 화면에 보이는 쪽의 가운데(쪽 좌표)
  function viewCenter() {
    const r = ui.stage.getBoundingClientRect(), { W, H } = size();
    const frame = ui.scroll.getBoundingClientRect();
    const top = Math.max(r.top,frame.top), bottom = Math.min(r.bottom,frame.bottom);
    const cy = bottom > top ? ((top + bottom) / 2 - r.top) / st.scale : H / 2;
    return { x: clamp(((Math.max(r.left,frame.left)+Math.min(r.right,frame.right))/2-r.left)/st.scale,0,W), y:clamp(cy,0,H) };
  }
  async function addCanvasImage(canvas, at, maxFrac, alpha, ticket) {
    const png = alpha ?? hasAlpha(canvas);
    const blob = png ? await canvasBlob(canvas, 'image/png') : await canvasBlob(flatten(canvas), 'image/jpeg', 0.9);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (ticket !== navigation || !isOpen() || ui.saving) return;
    const key = 'i' + (++st.uid), url = URL.createObjectURL(blob);
    st.urls.push(url);
    st.images.set(key, { bytes, kind: png ? 'png' : 'jpg', url });
    const { W, H } = size();
    let w = Math.min(W * maxFrac, canvas.width * 0.75), hh = w * canvas.height / canvas.width;
    if (hh > H * 0.6) { hh = H * 0.6; w = hh * canvas.width / canvas.height; }
    const c = at || viewCenter();
    place({ id: newId(), type: 'image', img: key, x: c.x - w / 2, y: c.y - hh / 2, w, h: hh });
  }
  async function addImageFile(f, at) {
    const ticket = navigation;
    try { await addCanvasImage(await fileToCanvas(f, { maxSide: 2000 }), at, 0.5, null, ticket); }
    catch (e) { toast(describeError(e), 'error'); }
  }
  function pickImage() {
    const ticket = navigation;
    const inp = h('input', { type: 'file', accept: ACCEPT.image, onchange: () => { if (ticket === navigation && inp.files[0]) addImageFile(inp.files[0]); } });
    inp.click();
  }
  async function addSignature() {
    const ticket = navigation, c = await askSignature();
    if (c && ui && ticket === navigation) { try { await addCanvasImage(c, null, 0.28, true, ticket); } catch (e) { toast(describeError(e), 'error'); } }
  }
  function addDate() {
    const d = new Date(), df = style.text;
    const o = { id: newId(), type: 'text', text: `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`, size: df.size, color: df.color, bold: df.bold, x: 0, y: 0, w: 0, h: 0 };
    measureText(o);
    const c = viewCenter();
    o.x = c.x - o.w / 2; o.y = c.y - o.h / 2;
    place(o);
  }
  function removeSel() {
    if (!st.ids.size) return;
    st.pages[st.pageNo-1] = objs().filter(o=>!st.ids.has(o.id) || !editable(o));
    single(null); changed();
  }
  function copyIntoPage(list) {
    const copies = clone(list);
    copies.forEach(o=>{ o.id=newId(); });
    moveAll(copies,list,12,12);
    objs().push(...copies);
    st.ids = new Set(copies.map(o=>o.id));
    st.tool='select'; refreshTools(); updateOverlay(); changed();
    return copies;
  }
  function duplicate() {
    if (st.ids.size) copyIntoPage(selected());
  }
  function toAllPages() {
    const items = selected();
    if (!items.length) return;
    let n = 0;
    st.pages.forEach((list,i)=>{
      if (i===st.pageNo-1) return;
      items.forEach(o=>list.push({...clone(o),id:newId()})); n++;
    });
    pushHist(false,null,true);
    toast(uiText`다른 ${n}쪽의 같은 자리에도 넣었습니다.`, 'ok');
  }

  // ── 자판 ──
  const isOpen = () => ui?.stage.isConnected;
  const active = () => isOpen() && !document.querySelector('.modal-back');
  function onKey(e) {
    if (!active() || ui.saving || typing(e.target) || e.isComposing || e.defaultPrevented) return;
    if (st.drag) { if (e.key==='Escape') cancelDrag(); return; }
    if (st.edit && e.key==='Escape') { commitEdit(); return; }
    const mod = e.metaKey || e.ctrlKey, key = e.key.toLowerCase(), o = selObj();
    if (mod && key==='z') { e.preventDefault(); return e.shiftKey ? redo() : undo(); }
    if (mod && key==='y') { e.preventDefault(); return redo(); }
    if (mod && key==='a' && !['source','measure','ocr','detect'].includes(st.tool)) {
      e.preventDefault(); pickTool('select'); st.ids = new Set(objs().filter(editable).map(o=>o.id));
      layoutUi(); renderProps(); return;
    }
    if (mod && key==='d' && st.ids.size) { e.preventDefault(); return duplicate(); }
    if (mod && ['[',']'].includes(key) && st.ids.size) {
      e.preventDefault(); return stack(key==='[' ? 'backward':'forward');
    }
    if (mod || e.altKey) return;
    if (e.key==='Escape') {
      if (ui.compact && ui.inspectorOpen) setPanel('close');
      else if (st.ids.size) select(null); else if (st.tool!=='select') pickTool('select');
      return;
    }
    if (e.key==='PageDown'||e.key==='PageUp') { e.preventDefault(); return goPage(st.pageNo+(e.key==='PageDown'?1:-1)); }
    if (hotkeys[e.code] && !e.shiftKey && !e.repeat) { e.preventDefault(); return pickTool(hotkeys[e.code]); }
    if (!st.ids.size) return;
    if (e.key==='Delete'||e.key==='Backspace') { e.preventDefault(); removeSel(); }
    else if (e.key==='Enter' && o?.type==='text' && !e.target.closest?.('button')) { e.preventDefault(); startEdit(o); }
    else if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      const n = e.shiftKey ? 10 : 1, list = selected();
      moveAll(list,clone(list),e.key==='ArrowLeft'?-n:e.key==='ArrowRight'?n:0,e.key==='ArrowUp'?-n:e.key==='ArrowDown'?n:0);
      pushHist(false,Array.from(st.ids).join(',')); renderObjects(); renderProps();
    }
  }
  function onCopy(e) {
    if (active() && !typing(e.target) && st.ids.size) {
      e.preventDefault(); st.clip = clone(selected());
    }
  }
  function onPaste(e) {
    if (!active() || ui.saving || typing(e.target) || st.drag || ['ocr','detect'].includes(st.tool)) return;
    const f = [...(e.clipboardData ? e.clipboardData.files : [])].find(isImageFile);
    if (f) { e.preventDefault(); return addImageFile(f); }
    if (st.clip && commit()) {
      e.preventDefault(); st.clip = clone(copyIntoPage(st.clip));
    }
  }
  const onLeave = e => { if (ctx.hasUnsavedChanges()) { e.preventDefault(); e.returnValue = ''; } };
  // 글꼴이 늦게 도착하면 글자 너비가 달라지므로 다시 잽니다.
  const onFonts = () => {
    delete blCache.regular; delete blCache.bold;
    if (!ui || !ui.stage.isConnected) return;
    st.pages.forEach(list => list && list.forEach(o => { if (o.type === 'text') measureText(o); }));
    renderObjects();
  };
  bindSaveShortcut(ctx, host, isOpen, save);
  document.addEventListener('keydown', onKey);
  document.addEventListener('copy', onCopy);
  document.addEventListener('paste', onPaste);
  window.addEventListener('beforeunload', onLeave);
  if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', onFonts);
  ctx.onCleanup(() => {
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('copy', onCopy);
    document.removeEventListener('paste', onPaste);
    window.removeEventListener('beforeunload', onLeave);
    if (document.fonts && document.fonts.removeEventListener) document.fonts.removeEventListener('loadingdone', onFonts);
    close();
  });
  if (document.fonts && document.fonts.load) {
    document.fonts.load('400 20px "Pretendard Variable"', uiText('가A1')).catch(() => {});
    document.fonts.load('700 20px "Pretendard Variable"', uiText('가A1')).catch(() => {});
  }

  // ── 확대 ──
  function setZoom(z, event) {
    if (st.drag || !ui) return;
    const {stage,scroll}=ui, rect=stage.getBoundingClientRect(), frame=scroll.getBoundingClientRect();
    const x=event?.clientX ?? (frame.left + frame.right)/2;
    const y=event?.clientY ?? (frame.top + frame.bottom)/2;
    const px=(x-rect.left)/st.scale, py=(y-rect.top)/st.scale;
    st.zoom=z; renderPageView();
    const next=stage.getBoundingClientRect();
    scroll.scrollLeft += next.left+px*st.scale-x; scroll.scrollTop += next.top+py*st.scale-y;
  }
  function stepZoom(dir) {
    const next = dir>0 ? ZOOMS.find(z=>z>st.scale+.01) : ZOOMS.findLast(z=>z<st.scale-.01);
    if (next) setZoom(next);
  }

  // 원문 변경을 먼저 적용하고, 보이는 개체와 실제 입력칸만 새 사본에 기록한다.
  const visiblePages = (batch = false) => st.pages.map((list,i)=>
    list.filter(o=>!o.hidden).concat(forms.fields(i+1).filter(o=>batch || o.value!==o.initial)));
  async function baseCopy(progress = ()=>{}) {
    const file = await source.exportFile(st.changes,progress);
    return writeScans(file,st.doc,scan.exportPages(),progress);
  }
  async function exportBytes(progress, values, original) {
    const file = original || await baseCopy(progress);
    const pages = visiblePages(!!values);
    if (values) for (const list of pages) list.forEach((o,i)=>{
      if (o.type==='field') list[i] = {...o,value:values[o.name]};
    });
    if (!pages.some(list=>list.length)) return new Uint8Array(await file.arrayBuffer());
    return exportEdited({file,pages,sizes:st.sizes,images:st.images,progress,roster:!!values,
      baseline:{regular:baselineRatio(false),bold:baselineRatio(true)}});
  }
  async function generate() {
    if (!active() || ui.saving || st.drag || !commit()) return;
    const owner=ui;
    await forms.ready;
    if (ui!==owner) return;
    const records=await chooseRoster(fields());
    if (ui===owner && records?.length) await save(records);
  }
  async function save(rows) {
    if (!active() || ui.saving || st.drag || !commit()) return;
    const batch = Array.isArray(rows);
    if (!Object.keys(st.changes).length && !Object.keys(st.ocr).length && !visiblePages(batch).some(a=>a.length))
      return toast(t('저장할 원문 수정이나 표시된 개체가 없습니다.','No text changes or visible objects to save.'),'warn');
    lastNudge = null;
    const current = ui;
    current.saving = current.room.inert = true;
    try {
      const outputs = await withProgress(host, async progress => {
        await document.fonts.ready;
        if (ui !== current) return;
        const original=await baseCopy(progress);
        if (!batch) return {name:baseName(st.file.name)+(ctx.id==='sign'?uiText('_서명.pdf'):uiText('_편집.pdf')),
          bytes:await exportBytes(progress,null,original)};
        const finished=[];
        let bytesTotal=0;
        for (const [i,row] of rows.entries()) {
          if (ui !== current) return;
          const bytes=await exportBytes(f=>progress((i+f)/rows.length,(i+1)+' / '+rows.length),row.values,original);
          bytesTotal+=bytes.length;
          if (bytesTotal>200*1024*1024) throw new Error(t('결과가 200MB를 넘습니다. 명단을 나눠 주세요.','Output exceeds 200 MB. Split the roster.'));
          finished.push({name:row.name,bytes});
        }
        return finished;
      },uiText('저장할 PDF를 만드는 중…'));
      if (ui !== current) return;
      if (!batch) { cleanState=st.hist[st.hi].data; st.dirty=false; }
      refreshInfo();
      showResult(host, {
        outputs, inputs:[st.file],ctx,
        note:st.signed?t('이 사본의 전자서명은 무효가 될 수 있습니다.','Existing signatures may be invalid in this copy.'):undefined,
        onBack:()=>{ fill(host,current.room); renderPageView(); ui.scroll.focus({preventScroll:true}); },
        onReset:changeFile,
      });
      const back = host.querySelector('.result-foot .btn');
      if (back && back.lastChild && back.lastChild.nodeType === 3) back.lastChild.textContent = uiText('계속 편집하기');
      window.scrollTo({top:0});
    } catch(e) {
      if (ui===current) toast(describeError(e),'error');
    } finally {
      current.saving = current.room.inert = false;
    }
  }

  async function changeFile() {
    if (ctx.hasUnsavedChanges() && !(await confirmBox(t('편집을 끝낼까요?','Close editor?'),
      measure?.dirty() ? t('저장 전인 측정값과 편집 내용이 사라집니다. 측정값은 측정 도구에서 CSV로 저장하세요.',
        'Unsaved measurements and edits will be lost. Use the Measure panel to save a CSV.') :
        t('저장하지 않은 편집 내용이 사라집니다.','Your unsaved edits will be lost.'),
      t('편집 끝내기','Close editor'),true))) return;
    if (!ui) return;
    close(); showStart();
  }

  host._editor = { st, style, goPage, pickTool, save, select, exportBytes };   // 점검용
  showStart();
  const first = filterAccept(ctx.initialFiles || [], ACCEPT.pdf).find(isPdfFile);
  if (first) await load(first);
}

export default {
  help: [
    t('PDF를 열고 ‘원문 수정’에서 파란 테두리를 누르거나 ‘글자 추가’로 새 내용을 넣으세요.',
      'Open a PDF. Choose Edit text for outlined original text or Add text for new text.'),
    t('스캔본은 ‘OCR 수정’에서 인식한 줄을 눌러 고치세요. 주황색으로 표시된 줄은 한 번 더 확인하세요.',
      'Use Edit scan to recognize and correct lines on a scan. Review the lines marked in orange.'),
    t('기존 입력칸은 열면 바로 채울 수 있습니다. 인쇄된 빈칸은 ‘양식 인식’으로 찾아 확인한 뒤 추가하세요.',
      'Fill existing fields directly or use Find fields to review and add blanks from a printed form.'),
    t('Shift를 누르고 여러 개를 고른 뒤 속성에서 정렬하세요. 레이어에서 개체를 잠그거나 숨길 수 있습니다.',
      'Shift-click to select multiple objects and align them in Properties. Lock or hide objects in Layers.'),
    t('입력칸의 이름을 명단의 열 제목과 맞추면 Excel·CSV·JSON으로 개인별 PDF를 만들 수 있습니다.',
      'Match field names to column headings to create personalized PDFs from Excel, CSV or JSON.'),
    uiText('PDF를 넣고 위쪽에서 도구(글자·펜·형광펜·도형·서명 등)를 고릅니다.'),
    uiText('쪽 위를 누르거나 끌어서 넣습니다. 넣은 것은 ‘선택’ 도구로 옮기고 크기를 바꿀 수 있습니다.'),
    uiText('도장·서명처럼 모든 쪽에 필요한 것은 고른 뒤 ‘모든 쪽에 넣기’를 누릅니다.'),
    uiText('‘저장하기’ 또는 Ctrl+S(Mac은 ⌘S)를 누르고 결과 화면에서 새 PDF를 내려받으세요. 원본 파일은 바뀌지 않습니다.'),
  ],
  mount,
};
