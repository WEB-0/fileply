import { english, localize } from '../lang.js';
import { h, icon, clamp } from '../core/dom.js';
import { download } from '../core/files.js';

const t = (ko, en) => english ? localize(en) : ko;
const mmPerPoint = 25.4 / 72;
const length = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
const units = { distance: 'mm', area: 'mm²' };
const names = { distance: t('거리', 'Distance'), area: t('면적', 'Area'), scale: t('축척', 'Scale') };
const format = new Intl.NumberFormat(english ? 'en' : 'ko', { maximumFractionDigits: 2 });
const display = n => n > 0 && n < 0.01 ? '<0.01' : format.format(n);

// Points are in the displayed page's PDF coordinates. Recalculate from those
// points when calibrating, so previously measured areas scale quadratically.
function value({ kind, points }, factor) {
  if (kind === 'distance') return length(points[0], points[1]) * factor;
  let twiceArea = 0, prev = points[points.length - 1];
  for (const p of points) {
    twiceArea += prev.x * p.y - prev.y * p.x;
    prev = p;
  }
  return Math.abs(twiceArea) / 2 * factor * factor;
}

// A self-crossing outline would subtract one part of the area from another.
function crosses(points, end, closing = false) {
  const start = points[points.length - 1];
  const side = (a, b, p) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  for (let i = closing ? 1 : 0; i < points.length - 2; i++) {
    const a = points[i], b = points[i + 1];
    if (side(a, b, start) * side(a, b, end) < 0 && side(start, end, a) * side(start, end, b) < 0) return true;
  }
  return false;
}

function svg(tag, attrs = {}) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, v] of Object.entries(attrs)) node.setAttribute(key, v);
  return node;
}

export function measureTool({ onChange } = {}) {
  const pages = new Map();
  let view, data, drag, mode = 'distance', points = [];
  const count = page => pages.get(page)?.items.length || 0;
  const button = (text, action, cls = '', symbol) => h('button', { type: 'button', class: cls,
    title: text, 'aria-label': text, onclick: action }, symbol ? icon(symbol) : text);
  const modes = Object.keys(names).map(kind => {
    const b = button(names[kind], () => { mode = kind; cancel(); });
    b.dataset.mode = kind;
    return b;
  });
  const scaleText = h('strong');
  const reset = button(t('축척 초기화', 'Reset scale'), () => {
    data.factor = mmPerPoint;
    points = [];
    update();
  }, 'ed-ms-icon', 'undo');
  const hint = h('div', { class: 'ed-ms-hint', role: 'status' });
  const known = h('input', { class: 'ed-ms-known', type: 'number', min: '0.000001', max: '1000000000',
    step: 'any', inputMode: 'decimal', required: true, autocomplete: 'off',
    placeholder: t('실제 길이', 'Real length'), 'aria-label': t('실제 길이 (mm)', 'Real length (mm)') });
  const apply = button(t('적용', 'Apply'), calibrate, 'ed-ms-accent');
  known.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); calibrate(); }
  });
  const calibration = h('div', { class: 'ed-ms-row' }, known, 'mm', apply);
  const finish = button(t('면적 계산', 'Finish area'), finishArea, 'ed-ms-accent');
  const cancelBtn = button(t('취소', 'Cancel'), cancel);
  const actions = h('div', { class: 'ed-ms-row' }, finish, cancelBtn);
  const results = h('div', { class: 'ed-ms-items' });
  const clear = button(t('모두 삭제', 'Clear all'), () => {
    data.items = [];
    points = [];
    update();
  });
  const save = button(t('CSV 저장', 'Save CSV'), exportCsv);
  const heading = h('strong');
  const panel = h('div', { class: 'ed-measure-panel' },
    h('div', { class: 'ed-ms-modes', role: 'group', 'aria-label': t('측정 도구', 'Measurement tools') }, modes),
    h('div', { class: 'ed-ms-row ed-ms-scale' }, scaleText, reset), hint, calibration, actions,
    h('div', { class: 'ed-ms-results' }, heading, results, h('div', { class: 'ed-ms-row' }, save, clear)),
    h('p', null, t('측정값은 참고용입니다. 이 기기에서만 계산되며 PDF에는 저장되지 않습니다.',
      'For reference only. Measurements stay on this device and are not saved to the PDF.')));

  const layer = h('div', { class: 'ed-measure-layer' });
  const drawing = svg('svg', { 'aria-hidden': 'true', preserveAspectRatio: 'none' });
  const saved = svg('g'), draft = svg('g', { class: 'ed-ms-draft' });
  drawing.append(saved, draft);
  layer.append(drawing);

  function label(item) { return display(value(item, data.factor)) + ' ' + units[item.kind]; }

  function draw(parent, vertices, kind, index) {
    const { scale, size: { W, H } } = view;
    if (!vertices.length) return;
    const area = kind === 'area';
    if (vertices.length > 1) {
      parent.append(svg(area ? 'polygon' : 'polyline', {
        points: vertices.map(p => p.x + ',' + p.y).join(' '), 'vector-effect': 'non-scaling-stroke',
        fill: area ? 'currentColor' : 'none', 'fill-opacity': '.12', stroke: 'currentColor', 'stroke-width': 2,
      }));
    }
    for (const p of vertices) parent.append(svg('circle', {
      cx: p.x, cy: p.y, r: 3.5 / scale, fill: '#fff', stroke: 'currentColor', 'stroke-width': 2 / scale,
    }));
    if (vertices.length < (area ? 3 : 2)) return;
    const text = (index ? index + ' · ' : '') + label({ kind: area ? 'area' : 'distance', points: vertices });
    const width = Math.min(W, (text.length * 7 + 16) / scale);
    const margin = 12 / scale;
    const x = clamp(vertices.reduce((sum, p) => sum + p.x, 0) / vertices.length, width / 2, W - width / 2);
    const y = clamp(vertices.reduce((sum, p) => sum + p.y, 0) / vertices.length - (area ? 0 : 17 / scale), margin, H - margin);
    const caption = svg('text', { x, y: y + 4 / scale, 'text-anchor': 'middle', fill: '#fff',
      'font-size': 12 / scale, 'font-weight': 600 });
    caption.textContent = text;
    parent.append(svg('rect', { x: x - width / 2, y: y - 10 / scale, width, height: 20 / scale,
      rx: 5 / scale, fill: 'currentColor' }), caption);
  }

  function showDraft(vertices = points) {
    draft.replaceChildren();
    draw(draft, vertices, mode);
  }
  function controls() {
    for (const b of modes) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
    const ready = mode === 'scale' && points.length === 2;
    calibration.hidden = !ready;
    actions.hidden = !points.length;
    finish.hidden = mode !== 'area';
    finish.disabled = points.length < 3;
    const ratio = data.factor / mmPerPoint;
    scaleText.textContent = names.scale + '   ' + (ratio >= 1 ? '1 ∶ ' + display(ratio) : display(1 / ratio) + ' ∶ 1');
    reset.hidden = data.factor === mmPerPoint;
    if (mode === 'area') {
      hint.textContent = points.length ? t('모서리를 더 찍거나 첫 점을 눌러 마치세요.', 'Add corners or tap the first point to finish.')
        : t('모서리를 차례로 찍거나 직사각형을 드래그하세요.', 'Tap corners in order or drag a rectangle.');
    } else if (ready) {
      hint.textContent = t('선의 실제 길이를 입력하면 이 쪽의 측정값이 모두 바뀝니다.', 'Enter the real length to update this page’s measurements.');
    } else {
      hint.textContent = mode === 'scale' ? t('실제 길이를 아는 선의 양 끝을 찍으세요.', 'Mark both ends of a known length.')
        : t('두 점을 찍거나 선을 드래그하세요.', 'Tap two points or drag a line.');
    }
    showDraft();
  }

  function update(notify = true) {
    saved.replaceChildren();
    results.replaceChildren();
    data.items.forEach((item, i) => {
      draw(saved, item.points, item.kind, i + 1);
      const name = (i + 1) + ' · ' + names[item.kind];
      const del = button(name + ' ' + t('삭제', 'Delete'), () => {
        data.items.splice(i, 1);
        update();
      }, 'ed-ms-icon', 'trash');
      results.append(h('div', { class: 'ed-ms-row' }, h('span', null, name), h('b', null, label(item)), del));
    });
    heading.textContent = (english ? 'Page ' + view.page : view.page + '쪽') + ' · ' + t('측정값', 'Results') +
      ' (' + data.items.length + ')';
    clear.disabled = save.disabled = !data.items.length;
    controls();
    if (notify) { data.dirty = data.items.length > 0; onChange?.(view.page); }
  }

  function exportCsv() {
    const rows = [['Page', 'Index', 'Type', 'Value', 'Unit', 'mm per point']];
    data.items.forEach((item, i) => rows.push([view.page, i + 1, names[item.kind],
      +value(item, data.factor).toPrecision(12), units[item.kind], +data.factor.toPrecision(12)]));
    const csv = '\ufeff' + rows.map(row => row.join(',')).join('\r\n') + '\r\n';
    download(new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'measurements-p' + view.page + '.csv');
    data.dirty = false; onChange?.(view.page);
  }

  function cancel() { drag = null; points = []; known.value = ''; controls(); }
  function calibrate() {
    if (mode !== 'scale' || points.length !== 2 || !known.reportValidity()) return;
    data.factor = known.valueAsNumber / length(...points);
    known.value = '';
    mode = 'distance';
    points = [];
    update();
  }
  function invalidOutline() {
    showDraft();
    hint.textContent = t('선이 교차합니다. 겹치지 않게 모서리를 찍으세요.', 'The outline crosses itself. Choose a different corner.');
  }
  function finishArea() {
    if (mode !== 'area' || points.length < 3) return;
    if (crosses(points, points[0], true)) return invalidOutline();
    add(points);
  }
  function add(vertices) {
    const item = { kind: mode, points: vertices };
    if (value(item, 1) < 1e-7) {
      showDraft();
      hint.textContent = t('측정할 수 없는 모양입니다. 점을 다시 찍으세요.', 'No measurable size. Try different points.');
      return;
    }
    data.items.push(item);
    points = [];
    update();
  }

  function point(e) {
    const rect = layer.getBoundingClientRect(), { W, H } = view.size;
    const x = clamp((e.clientX - rect.left) / rect.width * W, 0, W);
    const y = clamp((e.clientY - rect.top) / rect.height * H, 0, H);
    return { x, y };
  }
  const box = (a, b) => [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];
  const moved = p => length(drag.start, p) * view.scale >= 4;
  function place(p) {
    if (mode === 'area' && points.length >= 3 && length(points[0], p) * view.scale < 9) return finishArea();
    if (points.length && length(points[points.length - 1], p) * view.scale < 2) return;
    if (mode === 'area' && crosses(points, p)) return invalidOutline();
    points.push(p);
    if (mode === 'distance' && points.length === 2) return add(points);
    controls();
    if (mode === 'scale' && points.length === 2) known.focus({ preventScroll: true });
  }

  for (const event of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'mousedown', 'click', 'dblclick', 'drop']) {
    layer.addEventListener(event, e => {
      e.stopPropagation();
      if (event === 'drop' || event === 'mousedown') e.preventDefault();
    });
  }
  layer.addEventListener('pointerdown', e => {
    if (e.button || drag || (mode === 'scale' && points.length === 2)) return;
    e.preventDefault();
    drag = { start: point(e), id: e.pointerId };
    layer.setPointerCapture(e.pointerId);
  });
  layer.addEventListener('pointermove', e => {
    if (drag && drag.id !== e.pointerId || mode === 'scale' && points.length === 2) return;
    const p = point(e);
    if (points.length) showDraft([...points, p]);
    else if (drag && moved(p)) showDraft(mode === 'area' ? box(drag.start, p) : [drag.start, p]);
  });
  layer.addEventListener('pointerup', e => {
    if (drag?.id !== e.pointerId) return;
    const p = point(e), { start } = drag;
    const dragged = !points.length && moved(p);
    drag = null;
    if (dragged && mode === 'area') return add(box(start, p));
    if (dragged) points.push(start);
    place(p);
  });
  layer.addEventListener('pointercancel', e => {
    if (drag?.id === e.pointerId) { drag = null; showDraft(); }
  });
  layer.addEventListener('dblclick', finishArea);
  function shortcut(e) {
    if (!view || !layer.isConnected || (!points.length && !drag) || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.querySelector('.modal-back')) return;
    if (e.key === 'Escape') cancel();
    else if (e.key === 'Backspace' && mode === 'area' && !e.target.matches('input, textarea, [contenteditable]')) {
      points.pop();
      controls();
    }
    else if (e.key === 'Enter' && mode === 'area' && !panel.contains(e.target)) finishArea();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  function show({ stage, page, scale, size }) {
    if (!view || view.page !== page || view.stage !== stage) {
      hide();
      if (!pages.has(page)) pages.set(page, { factor: mmPerPoint, items: [] });
      data = pages.get(page);
      stage.append(layer);
      document.addEventListener('keydown', shortcut, true);
    } else if (scale === view.scale && size.W === view.size.W && size.H === view.size.H) return;
    view = { stage, page, scale, size };
    drawing.setAttribute('viewBox', '0 0 ' + size.W + ' ' + size.H);
    update(false);
  }
  function hide() {
    document.removeEventListener('keydown', shortcut, true);
    layer.remove();
    view = data = drag = null;
    points = [];
    known.value = '';
  }
  function destroy() {
    hide();
    pages.clear();
    panel.remove();
  }
  return { show, hide, destroy, panel, count, dirty: () => [...pages.values()].some(page=>page.dirty) };
}
