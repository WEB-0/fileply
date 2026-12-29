import { h, fill, icon } from '../js/core/dom.js';
import { baseName, download, extOf } from '../js/core/files.js';
import { locale } from '../js/lang.js';
import { labels as l } from './messages.js';
import { tools as t } from './tool-labels.js';
import { checkPrint, exportModel } from './exports.js';
import { canFacet, facetedStep } from './faceted-step.js';
import { volumes, plateLayout } from './bambu.js';
import { sectionDXF, sectionSVG } from './sections.js';

// Keep CAD data intact when the target can read it. A mesh can be useful in
// either CAD app as a reference, but cannot restore sketch or feature history.
function destinations(info, ext) {
  const original = ['step','stp','igs','iges'];
  const step = !['step','stp'].includes(ext) && canFacet(info);
  function cad(extra) {
    const formats = [];
    if (original.concat(extra).includes(ext)) formats.push('original');
    if (step) formats.push('step');
    if (info.triangles) formats.push('stl');
    return formats;
  }
  const surface = (...formats) => info.triangles ? formats : [];
  return [
    ['blender','Blender','cube',['glb']],
    ['onshape','Onshape','layers',cad(['3dm'])],
    ['freecad','FreeCAD','wrench',cad(['fcstd','brep'])],
    ['cad','AutoCAD','drawing',surface('dxf')],
    ['printer','Bambu Lab','print',surface('3mf','stl')],
    ['laser',t.laser,'scan',surface('svg','dxf')],
  ].filter(row => row[3].length);
}

function sectionPreview({paths}) {
  const image = h('canvas',{width:720,height:304,'aria-label':t.show});
  const ctx = image.getContext('2d');
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const path of paths) for (const [x,y] of path) {
    minX = Math.min(minX,x); minY = Math.min(minY,y);
    maxX = Math.max(maxX,x); maxY = Math.max(maxY,y);
  }
  const scale = Math.min(656/(maxX-minX),250/(maxY-minY));
  ctx.translate(360,152);
  ctx.beginPath();
  for (const path of paths) {
    for (const [i,[x,y]] of path.entries()) {
      const px = (x - (minX+maxX)/2) * scale, py = ((minY+maxY)/2 - y) * scale;
      if (i) ctx.lineTo(px,py);
      else ctx.moveTo(px,py);
    }
  }
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#15579c';
  ctx.stroke();
  return image;
}

function printResult(check) {
  if (!check) return t.skipped;
  const labels = {open:t.edges,nonManifold:t.nonManifold,flipped:t.flipped,degenerate:t.degenerate};
  const results = Object.keys(check).filter(key => check[key]).map(key => labels[key] + ' ' + check[key].toLocaleString(locale));
  return results.join(' · ') || t.passed;
}

export function exportDialog({viewer,button,info,file,initial,view,axis,fraction,calculate,adjust,gameTools,aiTools}) {
  const name = file ? baseName(file.name) : 'Fileply-camera';
  const ext = file ? extOf(file.name) : '';
  const apps = destinations(info,ext);
  const dialog = h('dialog',{class:'mv-export','aria-label':t.title});
  const close = () => dialog.close();
  const num = n => n.toLocaleString(locale,{maximumSignificantDigits:6});
  function dimensions(format) {
    const [x,y,z] = info.size.toArray();
    const swap = format !== 'original' && (format === 'glb' ? info.zUp : !info.zUp);
    return (swap ? [x,z,y] : [x,y,z]).map(n => num(n*info.mm)).join(' × ') + ' mm';
  }
  const choices = h('div',{class:'mv-targets'});
  const preview = h('div',{class:'mv-preview'});
  const caption = h('div',{class:'mv-caption'});
  const formats = h('div',{class:'mv-types',role:'group','aria-label':t.format});
  const note = h('p');
  const details = h('div',{class:'mv-report'});
  const error = h('p',{class:'mv-error',role:'alert'});
  const move = button(t.move,'sliders',() => { close(); adjust(); },t.move);
  const submit = button(t.download,'download',save);
  submit.className = 'mv-accent';
  const main = h('div',{class:'mv-options'},preview,caption,formats,note,details);
  dialog.append(
    h('div',{class:'mv-head'},h('strong',null,t.title),button(t.close,'close',close)),
    h('div',{class:'mv-columns'},choices,main),
    error,h('div',{class:'mv-actions'},move,submit)
  );
  dialog.addEventListener('close', () => dialog.remove(),{once:true});
  dialog.addEventListener('click',event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) close();
  });
  let format, image, section, target, plate, printer = 'P2S', shrink = false;
  const reports = new Map();
  function printerPanel() {
    const refresh = () => select(apps.find(([id]) => id === 'printer'), format);
    const profiles = Object.keys(volumes).map(id => {
      const pick = button(id,null,() => {
        printer = id;
        shrink = false;
        refresh();
      },id);
      pick.setAttribute('aria-pressed',printer === id);
      return pick;
    });
    plate = plateLayout(info,printer,shrink);
    const {limit,dimensions,over,factor,output} = plate;
    const exceeded = over.some(Boolean);
    const scale = n => (100*n).toLocaleString(locale,{maximumSignificantDigits:5}) + '%';
    const size = h('div',{class:'mv-volume'},
      h('div',{class:'mv-machine'}, profiles, h('span',null,limit.join(' × ') + ' mm')),
      dimensions.map((n,i) => {
        const tooBig = over[i] && !shrink;
        return h('div',{class:'mv-gauge' + (tooBig ? ' over' : '')},
          'XYZ'[i], h('div',null,h('i',{style:{width:Math.min(n/limit[i]*100,100)+'%'}})),
          h('span',null,num(n) + ' mm'));
      }),
      exceeded && h('label',null,h('input',{type:'checkbox', checked:shrink, onchange:e => {
        shrink = e.target.checked;
        refresh();
      }}), t.reduce, shrink && h('strong',null,scale(factor))));
    fill(preview,size);
    const tooBig = exceeded && !shrink;
    caption.classList.toggle('over',tooBig);
    caption.setAttribute('role','status');
    caption.textContent = printer + ' · ' + (tooBig ? t.oversize + ' (' +
      [...'XYZ'].filter((k,i) => over[i]).join(', ') + ')' : t.fits) + ' · ' + scale(factor);
    if (!reports.has(factor)) reports.set(factor,printResult(checkPrint(output)));
    details.textContent = reports.get(factor);
  }
  const label = f => f === 'original' ? ext.toUpperCase() : f.toUpperCase();
  function select(app, selected) {
    const [id,,,types] = app;
    target = id;
    caption.classList.remove('over');
    caption.removeAttribute('role');
    format = selected || types[0];
    const cut = format === 'dxf' || format === 'svg', original = format === 'original';
    error.textContent = '';
    move.hidden = !cut;
    for (const btn of choices.children) btn.setAttribute('aria-pressed',btn.dataset.app === id);
    fill(formats,types.map(type => {
      const item = button(label(type),null,() => select(app,type),label(type));
      item.setAttribute('aria-pressed',format === type);
      return item;
    }), h('span',null,original ? t.native : cut ? '1:1 · mm' : format === 'glb' ? 'Y ↑ · m' : 'Z ↑ · mm'));
    note.textContent = original ? t.original : cut ? t.caution : format === 'step' ? t.facet :
      id === 'printer' ? t.print : id === 'blender' ? t.blender : t.mesh;
    details.textContent = '';
    fill(submit,icon('download'),label(format) + ' ' + t.download);
    submit.disabled = false;
    try {
      if (id === 'printer') {
        printerPanel();
      } else if (cut) {
        const value = num(info.size[axis]*info.mm*fraction);
        caption.textContent = [t.onlyCut,axis.toUpperCase() + ' + ' + value + ' mm',num(fraction*100)+'%'].join(' · ');
        section = calculate();
        if (!section.paths.length) {
          submit.disabled = true;
          fill(preview,t.empty);
          return;
        }
        fill(preview,sectionPreview(section));
        const n = section.paths.length;
        details.textContent = [t.paths+' '+n,t.closed+' '+section.closed,t.open+' '+(n-section.closed)].join(' · ');
      } else {
        if (!image) image = view.projection('home',720,304,info.size.length()*1.08 || 1);
        fill(preview,image);
        caption.textContent = t.whole + ' · ' + dimensions(format);
        if (types.length === 1 && format === 'stl') {
          details.textContent = t.stepLimit;
        }
      }
      if (info.assumed && !original) {
        details.append(h('div',null,l.assumed + ' · ' + t.check));
      }
    } catch {
      fill(preview,cut ? t.complex : t.failed);
      submit.disabled = true;
    }
  }
  async function save() {
    if (submit.disabled) return;
    choices.inert = main.inert = submit.disabled = true;
    move.disabled = true;
    fill(submit,h('div',{class:'spinner'}),t.busy);
    try {
      const blob = format === 'original' ? file : format === 'step' ? facetedStep(info) : format === 'dxf' ? sectionDXF(section) :
        format === 'svg' ? sectionSVG(section) : await exportModel(target === 'printer' ? plate.output : info,format);
      if (!dialog.open) return;
      const suffix = target === 'printer' ? 'Bambu-' + printer + (shrink ? '-scaled' : '') :
        move.hidden ? target : axis.toUpperCase() + '-' + Number((fraction*100).toFixed(3)) + 'pct';
      download(blob,format === 'original' ? file.name : name + '-' + suffix + '.' + format);
      close();
    } catch {
      error.textContent = t.failed;
      choices.inert = main.inert = submit.disabled = move.disabled = false;
      fill(submit,icon('download'),label(format) + ' ' + t.download);
    }
  }
  for (const app of apps) {
    const [id,title,symbol] = app;
    const pick = button(title,symbol,() => select(app),title);
    if (id === 'printer') pick.title = t.printer + ' · Bambu Studio';
    pick.dataset.app = id;
    choices.append(pick);
  }
  for (const [id,title] of [['unity','Unity'],['unreal','Unreal Engine'],['godot','Godot']]) {
    const pick = button(title,'game',() => { close(); gameTools(id); },title);
    pick.dataset.app = id;
    choices.append(pick);
  }
  for (const [id,title] of [['tripo','Tripo'],['meshy','Meshy AI']]) {
    const pick = button(title,'ai',() => { close(); aiTools(id); },title);
    pick.dataset.app = id;
    choices.append(pick);
  }
  select(apps.find(([id]) => id === initial) || apps[0]);
  viewer.append(dialog);
  dialog.showModal();
}
