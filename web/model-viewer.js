import { h, fill, icon } from '../js/core/dom.js';
import { baseName, download, extOf, filterAccept, fmtBytes } from '../js/core/files.js';
import { acceptFor } from '../js/core/file-actions.js';
import { dropzone } from '../js/core/ui.js';
import { locale } from '../js/lang.js';
import { labels as l } from './messages.js';
import { readModel } from './read-model.js';
import { createScene, inspect, release } from './scene.js';
import { sampleCamera } from './sample-camera.js';
import { modelUnits } from './geometry.js';
import { createTools } from './tools.js';
import { tools as text } from './tool-labels.js';
import { animationPlayer } from './animation.js';

const formats = 'STL · OBJ · PLY · GLB · glTF · DAE · FBX · 3DS · 3MF · STEP · IGES · BREP · FCStd · 3DM · BIM';
const customIcons = {
  ai:'<path d="M10 4c.7 5.3 2.7 7.3 8 8-5.3.7-7.3 2.7-8 8-.7-5.3-2.7-7.3-8-8 5.3-.7 7.3-2.7 8-8ZM19 2v5m-2.5-2.5h5M19 17v5m-2.5-2.5h5"/>',
  game:'<path d="M8 6h8c3 0 4 2 5 6l1 5c.4 3-2 4-4 2l-3-3H9l-3 3c-2 2-4.4 1-4-2l1-5c1-4 2-6 5-6Z"/><path d="M6 11h4m-2-2v4m7-1h.3m2-2h.3"/>',
  ruler:'<path d="m3 15 12-12 6 6-12 12zM6 12l2 2m1-5 3 3m0-6 2 2"/>',
  section:'<path d="m2 12 10-5 10 5-10 5zM5 8V5l7-3 7 3v3M5 16v3l7 3 7-3v-3"/>',
  drawing:'<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M2 12h20M12 4v16M5 9V7h4v2zm0 8v-2h4v2zm10 0v-2h3v2z"/>',
  fit: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/><circle cx="12" cy="12" r="3"/>',
  wire: '<path d="M12 3 2.5 19h19L12 3Zm0 0v12m-9.5 4 9.5-4 9.5 4"/>',
  spin: '<path d="M12 3v18M5 8c-4 1.7-4 6.2 4 7m6 0c8-1.5 9-6 0-7.6M6 11l3 4-4 2"/>',
};

function button(title, symbol, fn, text = '') {
  const svg = symbol && icon(symbol);
  if (customIcons[symbol]) svg.innerHTML = customIcons[symbol];
  return h('button', { type:'button', title, 'aria-label':title, onclick:fn }, svg, text);
}

function details(info) {
  const unit = info.assumed ? l.assumed : info.mm === 1000 ? 'm' : 'mm';
  const length = n => n.toLocaleString(locale, { maximumSignificantDigits: 5 });
  const count = info.triangles || info.points || info.vertices;
  return h('div', { class:'mv-metrics' },
    h('span', { title:'X × Y × Z' }, info.size.toArray().map(n => length(n * (unit === 'm' ? 1 : info.mm))).join(' × ') + ' ' + unit),
    h('span', null, (info.triangles ? l.triangles : info.points ? l.points : l.vertices) + ' ' + count.toLocaleString(locale)));
}

function mount(root, ctx) {
  const css = h('link', { rel:'stylesheet', href:new URL('./model-viewer.css', import.meta.url).href });
  const canvas = h('canvas', { class:'mv-canvas', tabIndex:0, 'aria-label':ctx.info.title + ' · ' + l.drag });
  const compass = h('canvas', { class:'mv-compass', width:160, height:160, 'aria-hidden':'true' });
  const meta = h('div', { class:'mv-meta', 'aria-live':'polite' });
  const zoom = h('span', { class:'mv-zoom' });
  const reset = button(l.reset, 'cube', () => preset('home'), '3D');
  const presets = [reset, ...['front','side','top'].map(key => button(l[key], '', () => preset(key), l[key]))];
  const controls = h('div', { class:'mv-dock' },
    button(l.zoomOut, 'minus', () => view.zoom(1/1.2)), zoom,
    button(l.zoomIn, 'plus', () => view.zoom(1.2)), h('i'), presets, h('i'),
    button(l.fit, 'fit', () => view.fit()));
  const spin = toggle(l.spin, 'spin', state => view.spin(state));
  const wire = toggle(l.wire, 'wire', state => view.wire(state));
  const grid = toggle(l.grid, 'grid', state => view.grid(state), true);
  const convert = button(l.convert, 'swap', () => ctx.go('model-convert', [current]), h('span',null,l.convert));
  convert.hidden = true;
  const save = button(l.pngTitle, 'camera', snapshot, h('span', null, l.png));
  const full = button(l.full, 'expand', toggleFull);
  const picker = dropzone({ accept:acceptFor(ctx.id), title:l.open, hint:formats, onFiles:([file]) => open(file) });
  picker.setAttribute('aria-label', l.open);
  picker.title = formats + ' · 64 MiB';
  picker.querySelector('.dz-icon').replaceWith(icon('plus'));
  const viewer = h('section', { class:'mv', 'aria-label':ctx.info.title });
  const player = animationPlayer({button, locale, request:() => view?.request(),
    beforePlay() { stopSpin(); tools.escape(); }});
  const tools = createTools({viewer,canvas,button,warn,pick:() => picker.querySelector('input[type=file]').click(),
    stop() { stopSpin(); player.stop(); },
    refresh: info => meta.querySelector('.mv-metrics').replaceWith(details(info))});
  const status = h('div', { class:'mv-status', role:'status', hidden:true });
  const stage = h('div', { class:'mv-stage' }, canvas, tools.overlay, meta, compass, controls, status,
    h('div', { class:'mv-drop' }, icon('cube'), l.drop));
  const footer = h('div', { class:'mv-footer' }, spin, wire, grid, tools.settings,
    h('span', { class:'mv-hint' }, matchMedia('(pointer: coarse)').matches ? l.touch : l.drag));
  save.className = convert.className = 'mv-secondary';
  const bar = h('div', { class:'mv-bar' }, picker,tools.measure,tools.slice,
    h('i'),convert,save,tools.paper,tools.ai,tools.game,tools.save,full);
  viewer.append(bar,tools.measureRow,tools.sectionRow,stage,player.element,footer);
  root.append(css, viewer);

  let view, current, pending;
  ctx.currentFiles = () => current ? [current] : [];
  ctx.onCleanup(() => {
    pending?.abort();
    document.removeEventListener('fullscreenchange', syncFull);
    document.removeEventListener('keydown', escape);
    tools.dispose();
    player.dispose();
    view?.dispose();
  });

  function toggle(label, symbol, change, pressed = false) {
    const el = button(label, symbol, () => {
      const enabled = el.getAttribute('aria-pressed') !== 'true';
      el.setAttribute('aria-pressed', String(enabled));
      change(enabled);
    }, label);
    el.setAttribute('aria-pressed', String(pressed));
    return el;
  }
  function stopSpin() {
    if (spin.getAttribute('aria-pressed') === 'true') spin.click();
  }
  function preset(key) {
    stopSpin();
    view.fit(key);
  }
  function snapshot() {
    const name = (current ? baseName(current.name) : 'Fileply-camera') + '.png';
    view.snapshot(blob => {
      if (blob) download(blob, name);
      else warn(l.saveError);
    }, tools.overlay);
  }
  function syncFull() {
    const expanded = document.fullscreenElement === viewer || viewer.classList.contains('mv-expanded');
    full.title = expanded ? l.exit : l.full;
    full.setAttribute('aria-label', full.title);
    fill(full, icon(expanded ? 'shrink' : 'expand'));
  }
  function escape(event) {
    if (event.key !== 'Escape' || viewer.querySelector('dialog[open]')) return;
    if (tools.escape() || !viewer.classList.contains('mv-expanded')) return;
    viewer.classList.remove('mv-expanded');
    syncFull();
  }
  async function toggleFull() {
    if (document.fullscreenElement === viewer) return document.exitFullscreen();
    if (!viewer.classList.contains('mv-expanded') && document.fullscreenEnabled) {
      try { await viewer.requestFullscreen(); return; } catch { /* Enlarge within the page. */ }
    }
    viewer.classList.toggle('mv-expanded');
    syncFull();
  }
  document.addEventListener('fullscreenchange', syncFull);
  document.addEventListener('keydown', escape);
  // Forward drops on the model itself through Fileply's single-file review
  // and Work files intake, just like drops on the picker.
  stage.ondragover = event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    stage.classList.add('over');
  };
  stage.ondragleave = event => {
    if (!stage.contains(event.relatedTarget)) stage.classList.remove('over');
  };
  stage.ondrop = event => {
    event.preventDefault();
    stage.classList.remove('over');
    picker.dispatchEvent(new DragEvent('drop', { dataTransfer:event.dataTransfer, cancelable:true }));
  };
  canvas.ondblclick = () => { if (!tools.measuring()) view.fit(); };
  canvas.onkeydown = event => {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.key === 'Home') preset('home');
    else if (['+', '=', '-'].includes(event.key)) view.zoom(event.key === '-' ? 1/1.2 : 1.2);
    else return;
    event.preventDefault();
  };

  function ensurePreview() {
    if (!meta.hasChildNodes()) show(sampleCamera());
  }
  function warn(message) {
    ensurePreview();
    fill(status, icon('warn'), h('span', null, message),
      button(l.cancel, 'close', () => { status.hidden = true; }));
    status.hidden = false;
  }
  function show(model, file) {
    const ext = file ? extOf(file.name) : '';
    const info = { ...inspect(model), ...modelUnits(ext,model) };
    stopSpin();
    wire.setAttribute('aria-pressed', 'false');
    wire.disabled = !info.triangles;
    tools.show(info,file);
    player.show(info);
    view.show(info);
    current = file;
    canvas.inert = controls.inert = footer.inert = save.disabled = false;
    convert.hidden = !file || !info.triangles || (ext === '3mf' && model.userData.project) ||
      !filterAccept([file], acceptFor('model-convert')).length;
    fill(meta, h('div', { class:'mv-name' },
      h('span', null, file ? ext.toUpperCase() : l.sample),
      h('strong', { title:file?.name }, file?.name ?? l.camera), file && h('small', null, fmtBytes(file.size))),
      details(info));
    status.hidden = true;
  }
  async function open(file) {
    pending?.abort();
    const controller = pending = new AbortController();
    if (file.size > 64 * 1024 ** 2) return warn(l.limit);
    fill(status, h('div', { class:'spinner' }), l.loading, button(l.cancel, 'close', () => {
      controller.abort();
      ensurePreview();
      status.hidden = true;
    }));
    status.hidden = false;
    let model;
    try {
      model = await readModel(file, controller.signal);
      if (controller.signal.aborted) return release(model);
      show(model, file);
    } catch (error) {
      if (model) release(model);
      if (controller.signal.aborted) return;
      if (error.name === 'LibError' || error.message === 'cad') warn(l.network);
      else if (error.message === 'limit' || error.message === 'external') warn(l[error.message]);
      else warn(['fcstd','3dm','bim'].includes(extOf(file.name)) ? l.invalid + ' ' + l.help4 : l.invalid);
    }
  }
  try {
    view = createScene(canvas, compass, percent => {
      if (zoom.textContent !== percent + '%') zoom.textContent = percent + '%';
      tools.draw();
    });
    tools.start(view);
  } catch {
    fill(viewer, h('p', { class:'empty', role:'alert' }, l.webgl));
    return;
  }
  canvas.addEventListener('webglcontextlost', () => { if (ctx.active) warn(l.webgl); });
  canvas.addEventListener('webglcontextrestored', () => { status.hidden = true; });
  // Skip constructing the demo and its GPU resources on a file handoff.
  if (ctx.initialFiles?.length) {
    canvas.inert = controls.inert = footer.inert = save.disabled = true;
    open(ctx.initialFiles[0]);
  } else ensurePreview();
}

export default { mount, help:[l.help1, text.howMeasure, text.howSection, text.howGame, formats, l.help2, l.help4, l.help3, l.limit] };
