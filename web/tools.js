import { h, fill } from '../js/core/dom.js';
import { baseName, download } from '../js/core/files.js';
import { locale } from '../js/lang.js';
import { labels as l } from './messages.js';
import { tools as t } from './tool-labels.js';
import { sourceAxis } from './geometry.js';
import { createRuler } from './measure.js';
import { sectionAt } from './sections.js';

export const mmText = value => value.toLocaleString(locale, { maximumSignificantDigits:6 }) + ' mm';
const axes = ['x','y','z'];

export function createTools({ viewer, canvas, button, stop, warn, refresh, pick }) {
  let info, file, ruler, view, mode, busy, unmounted;
  let axis, sign, fraction, section, timer;
  const overlay = h('canvas', {class:'mv-annotation', hidden:true, 'aria-hidden':'true'});
  const unit = h('select', {title:t.unit, 'aria-label':t.unit, onchange:units},
    h('option',{value:''},l.assumed),
    [ [1,'mm'],[10,'cm'],[1000,'m'],[25.4,'in'] ].map(([value,name]) => h('option',{value},name)));
  const up = h('select',{title:t.up,'aria-label':t.up,onchange:orientation},
    ['y','z'].map(v => h('option',{value:v},v.toUpperCase() + ' ↑')));
  const settings = h('div',{class:'mv-settings'},unit,up);

  function action(title, symbol, fn, caption = title) {
    return button(title, symbol, fn, h('span',null,caption));
  }
  const measure = action(t.measure, 'ruler', () => choose('measure'));
  const slice = action(t.section, 'section', () => choose('section'));
  const paper = action(t.drawing, 'drawing', print);
  const ai = action('AI 3D · Tripo / Meshy AI', 'ai', () => aiTools(), 'AI 3D');
  ai.className = 'mv-ai-button';
  const game = action(t.game, 'game', () => gameTools());
  game.className = 'mv-game-button';
  const save = action(t.title, 'download', () => programs(), t.export);
  save.className = 'mv-accent';
  const buttons = [measure,slice,paper,ai,game,save];
  buttons.forEach(btn => { btn.disabled = true; });
  const message = h('output', {class:'mv-readout','aria-live':'polite'});
  const again = action(t.reset,'undo',() => ruler.reset(info));
  const snap = h('input',{type:'checkbox',checked:true,onchange:e => ruler.setSnap(e.target.checked)});
  const measureRow = h('div',{class:'mv-row mv-measure', hidden:true},
    message, h('label', null, snap,t.snap), again, button(t.close,'close',() => setMode(null)));

  const selectAxis = axes.map(key => button(key.toUpperCase(), null, () => {
    axis = key;
    faceViewer();
    preview();
  }, key.toUpperCase()));
  const slider = h('input',{type:'range',min:0,max:1000,step:1,'aria-label':t.offset,oninput:() => {
    fraction = Number(slider.value) / 1000;
    preview(true);
  }});
  const offset = h('input',{type:'number',min:0,step:'any','aria-label':t.offset,title:t.offset,
    onchange:() => {
      if (Number.isFinite(offset.valueAsNumber) && Number(offset.max))
        fraction = Math.max(0,Math.min(1,offset.valueAsNumber / Number(offset.max)));
      preview();
    }});
  const reverse = button(t.reverse,'swap',() => { sign *= -1; preview(); });
  const out = action(t.cut,'download',() => programs('cad'),'DXF · SVG');
  const cutMessage = h('span',{class:'mv-empty',role:'status'});
  const sectionRow = h('div',{class:'mv-row mv-section', hidden:true},
    h('div',{class:'mv-axes',role:'group','aria-label':t.plane},selectAxis),slider,
    h('label', null,offset,'mm'), reverse,out,button(t.close,'close',() => setMode(null)),cutMessage);
  function faceViewer() {
    sign = sourceAxis(axis,info.zUp).dot(view.camera.position) > 0 ? -1 : 1;
  }
  function calculate() {
    clearTimeout(timer);
    if (!section) section = sectionAt(info,axis,fraction);
    if (mode === 'section') {
      view.contour(section.positions);
      out.disabled = !section.paths.length;
      cutMessage.textContent = out.disabled ? t.empty : '';
    }
    return section;
  }
  function preview(defer = false) {
    clearTimeout(timer);
    section = null;
    const limit = info.size[axis] * info.mm;
    offset.max = limit;
    offset.value = Number((fraction * limit).toPrecision(7));
    slider.value = fraction * 1000;
    slider.setAttribute('aria-valuetext', mmText(fraction * limit));
    slider.disabled = offset.disabled = !limit;
    selectAxis.forEach((btn,i) => btn.setAttribute('aria-pressed', axes[i] === axis));
    view.clip(axis,fraction,sign);
    cutMessage.textContent = '';
    out.disabled = true;
    const trace = () => {
      try { calculate(); }
      catch { cutMessage.textContent = t.complex; }
    };
    if (defer) timer = setTimeout(trace,90);
    else trace();
  }
  function setMode(next) {
    if (next) stop();
    clearTimeout(timer);
    if (mode === 'section') view.clip(null);
    mode = next;
    measureRow.hidden = next !== 'measure';
    sectionRow.hidden = next !== 'section';
    measure.setAttribute('aria-pressed', !measureRow.hidden);
    slice.setAttribute('aria-pressed', !sectionRow.hidden);
    ruler.reset(next === 'measure' ? info : null);
    if (next === 'section') {
      faceViewer();
      preview();
    }
  }
  function choose(next) { setMode(next === mode ? null : next); }
  function orientation() {
    info.zUp = up.value === 'z';
    stop();
    view.orient(info.zUp);
    setMode(mode);
  }
  function units() {
    info.mm = Number(unit.value || 1);
    info.assumed = !unit.value;
    refresh(info);
    section = null;
    if (mode === 'section') preview();
    if (mode === 'measure') ruler.update();
  }

  async function print() {
    if (busy) return;
    stop();
    const job = info, name = file?.name ?? l.camera;
    busy = paper.disabled = true;
    paper.setAttribute('aria-busy','true');
    try {
      const { drawingPDF } = await import('./drawing.js');
      if (unmounted || info !== job) return;
      const blob = await drawingPDF({info,name,locale,render:view.projection});
      if (!unmounted && info === job) download(blob, (file ? baseName(name) : 'Fileply-camera') + '-3view.pdf');
    } catch {
      if (!unmounted && info === job) warn(t.failed);
    } finally {
      busy = paper.disabled = false;
      paper.removeAttribute('aria-busy');
    }
  }
  async function aiTools(provider) {
    const job = info;
    stop();
    try {
      const { aiDialog } = await import('./ai-studio.js');
      if (unmounted || info !== job || viewer.querySelector('dialog[open]')) return;
      aiDialog({viewer,button,info,view,provider,pick,name:file ? baseName(file.name) : 'Fileply-camera'});
    } catch {
      if (!unmounted && info === job) warn(t.failed);
    }
  }
  async function gameTools(engine) {
    const job = info;
    stop();
    try {
      const { gameDialog } = await import('./game.js');
      if (unmounted || info !== job || viewer.querySelector('dialog[open]')) return;
      gameDialog({viewer,button,info,view,engine,name:file ? baseName(file.name) : 'Fileply-camera'});
    } catch {
      if (!unmounted && info === job) warn(t.failed);
    }
  }
  async function programs(initial) {
    const job = info;
    stop();
    try {
      const { exportDialog } = await import('./programs.js');
      if (unmounted || info !== job || viewer.querySelector('dialog')) return;
      exportDialog({viewer, button, info, file, initial, view, axis, fraction, calculate, gameTools, aiTools,
        adjust() { setMode('section'); slider.focus(); }});
    } catch {
      if (!unmounted && info === job) warn(t.failed);
    }
  }
  return {
    measure, slice, paper, ai, game, save, overlay, settings, measureRow, sectionRow,
    start(scene) {
      view = scene;
      ruler = createRuler(canvas,overlay,view.camera,(n,label,miss) => {
        fill(message,miss ? t.miss : n === 0 ? t.first : n === 1 ? t.second :
          [t.distance, h('strong',null,label), info.assumed && h('small',null,'(' + l.assumed + ')')]);
        again.disabled = n === 0;
      }, mmText);
    },
    show(next, source) {
      setMode(null);
      viewer.querySelector('dialog')?.close();
      info = next;
      file = source;
      section = null;
      axis = info.size.x ? 'x' : info.size.y ? 'y' : 'z';
      fraction = .5;
      up.value = info.zUp ? 'z' : 'y';
      unit.value = '';
      unit.hidden = !info.assumed;
      settings.hidden = !file;
      save.disabled = measure.disabled = ai.disabled = game.disabled = false;
      paper.disabled = !!busy;
      slice.disabled = !info.triangles;
    },
    escape() {
      if (!mode) return false;
      setMode(null);
      return true;
    },
    measuring:() => mode === 'measure',
    draw:() => ruler?.draw(),
    dispose() {
      unmounted = true;
      clearTimeout(timer);
      viewer.querySelector('dialog')?.close();
    },
  };
}
