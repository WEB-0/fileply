import { h,fill,icon } from '../core/dom.js';
import { download } from '../core/files.js';
import { locale } from '../lang.js';
import { labels as l } from './messages.js';
import { tools as t } from './tool-labels.js';
import { gameText as g } from './game-text.js';
import { prepareGame,disposeGame } from './game-model.js';
import { colliderGeometry } from './game-collision.js';
import { gameFiles,engineNames,levels,packed } from './game-files.js';
import { gamePreview } from './game-preview.js';

const remembered = new WeakMap();
const num = n => n.toLocaleString(locale,{maximumSignificantDigits:5});
const field = (title,control) => h('label',{class:'ga-field'},title,control);
function list(name,title,items) {
  return h('select',{name,'aria-label':title},items.map(([value,label]) => h('option',{value},label)));
}
function flag(name,title) {
  const input = h('input',{type:'checkbox',name});
  return {input, label:h('label',{class:'ga-check'},input,title)};
}

export function gameDialog({viewer,button,info,view,engine,name}) {
  // Flag source features to review in Unreal without inferring support from a
  // triangle count. Only offer the Godot helper when it can copy a surface.
  const blended = new Set();
  let skinned = 0, morphs = 0, walkable = false;
  info.model.traverseVisible(node => {
    if (!node.isMesh) return;
    if (node.isSkinnedMesh) skinned++;
    else if (!node.isInstancedMesh) walkable = true;
    if (Object.keys(node.geometry.morphAttributes).length) morphs++;
    for (const mat of [node.material].flat()) {
      if (mat?.transparent || mat?.transmission > 0) blended.add(mat);
    }
  });
  const review = [[g.blended,blended.size],[g.skinned,skinned],[g.morphs,morphs]]
    .filter(([,n]) => n).map(([label,n]) => label+' '+n.toLocaleString(locale)).join(' · ');
  const dialog = h('dialog',{class:'ga', 'aria-label':t.game});
  const style = h('link',{rel:'stylesheet',href:new URL('./game.css',import.meta.url).href});
  const close = () => dialog.close();
  const top = h('div',{class:'mv-head'},icon('cube'),h('strong',null,t.game),h('span',{title:name},name),
    button(t.close,'close',close));
  const tabs = h('div',{class:'ga-tabs'},
    button(g.model,'game',() => tab(false),g.model),button(g.sprites,'grid',() => tab(true),g.sprites));
  const submit = button(t.download,'download',save);
  submit.className = 'mv-accent';
  const error = h('p',{class:'mv-error',role:'alert'});
  const notify = message => {error.textContent = message || '';};
  const reset = button(g.reset,'undo',() => {restore(); update();},g.reset);
  const bottom = h('div',{class:'mv-actions'},reset,submit);
  const canvas = h('canvas',{'aria-label':t.show,tabIndex:0});
  const marker = h('i',{class:'ga-marker',hidden:true,title:g.pivot});
  const loading = h('div',{class:'ga-loading',role:'status'},h('div',{class:'spinner'}),g.building);
  const stats = h('div',{class:'ga-stats','aria-live':'polite'});
  const before = button(g.compare,null,() => compare(true),g.compare);
  const after = button(g.result,null,() => compare(false),g.result);
  const wire = button(l.wire,'wire',() => {
    const value = wire.getAttribute('aria-pressed') !== 'true';
    wire.setAttribute('aria-pressed',value);
    preview.wire(value);
  });
  const stage = h('div',{class:'ga-stage'},canvas,marker,loading,
    h('div',{class:'ga-overlay'},h('div',{class:'ga-switch'},before,after),
      h('div',{class:'ga-view'},wire,button(l.reset,'fit',() => preview.reset()))));
  const left = h('div',{class:'ga-left'},stage,stats);
  const engines = h('div',{class:'ga-switch ga-engines',role:'group','aria-label':g.engine});
  for (const [id,title] of Object.entries(engineNames)) {
    const btn = button(title,null,() => {target=id; update(false);},title);
    btn.dataset.engine = id;
    engines.append(btn);
  }
  const tip = h('p',{class:'ga-tip'});
  const up = list('up',t.up,[['y','Y ↑'],['z','Z ↑']]);
  const unit = list('unit',t.unit,[[1,'mm'],[10,'cm'],[1000,'m'],[25.4,'in']]);
  unit.value = info.mm;
  unit.disabled = !info.assumed;
  const scale = h('input',{type:'number',name:'scale',min:.01,max:100000,step:'any',required:true,'aria-label':g.scale});
  const pivot = list('pivot',g.pivot,['bottom','center','origin','custom'].map(key => [key,g[key]]));
  const point = ['x','y','z'].map(axis => h('input',{type:'number',name:axis,required:true,step:'any','aria-label':axis.toUpperCase()}));
  const coords = h('div',{class:'ga-coords'},h('p',null,g.pick),
    h('div',{class:'ga-fields'},point.map(input => field(input.name.toUpperCase(),input))));
  const ratio = list('ratio',g.ratio,levels.map(n => [n,100*n+'%']));
  const ratioTitle = h('span',null,g.ratio);
  const texture = list('texture',g.texture,[4096,2048,1024,512,256].map(n => [n,n+' px']));
  const collision = list('collision',g.collision,['none','box','sphere','capsule','hull'].map(key => [key,g[key]]));
  const anim = flag('animation',g.animation), lod = flag('lod',g.lod), prefab = flag('prefab',g.prefab), nav = flag('nav',g.nav);
  const options = h('div',{class:'ga-options'},
    engines, h('div',{class:'ga-fields'},
      field(t.unit,unit),field(t.up,up),field(g.scale+' (%)',scale)),
    h('div',{class:'ga-fields'},field(g.pivot,pivot),field(g.collision,collision)),
    coords,h('div',{class:'ga-fields'},field(ratioTitle,ratio),field(g.texture,texture)),
    h('div',{class:'ga-flags'},lod.label,anim.label,prefab.label,nav.label),tip);
  const panel = h('div',{class:'ga-layout'},left,options);
  const content = h('div',{class:'ga-body'},panel);
  dialog.append(top,tabs,content,error,bottom);
  viewer.append(style,dialog);
  dialog.showModal();
  let preview, pending, timer, prepared, shape, target, sprites, spriteMode = false;
  let saving = false, ready = false, disposed = false, session = new AbortController();
  // A source unit set in the viewer belongs to the model. Never restore or
  // remember an override for a locked field when reopening this dialog.
  const inputs = [...options.querySelectorAll('select:enabled,input:enabled')];
  dialog.addEventListener('close',dispose,{once:true});
  dialog.addEventListener('click',e => {
    if (e.target !== dialog || saving) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) close();
  });
  function clearPreview() {
    preview?.clear();
    if (prepared) disposeGame(prepared);
    shape?.dispose();
    shape = prepared = null;
  }
  function dispose() {
    disposed = true;
    clearTimeout(timer);
    pending?.abort();
    session.abort();
    sprites?.dispose();
    clearPreview();
    preview?.dispose();
    dialog.remove();
    style.remove();
  }
  function compare(original) {
    before.setAttribute('aria-pressed',original);
    after.setAttribute('aria-pressed',!original);
    preview.compare(original);
  }
  function restore(saved) {
    const defaults = {unit:info.mm,up:info.zUp ? 'z':'y',scale:100,pivot:'bottom',
      x:info.center.x,y:info.center.y,z:info.center.z,ratio:1,texture:2048,collision:'none',
      animation:!!info.model.animations.length,lod:false,prefab:false,nav:false};
    target = saved?.target ?? 'unity';
    for (const el of inputs) {
      const v = saved?.[el.name] ?? defaults[el.name];
      if (el.type === 'checkbox') el.checked = v;
      else el.value = v;
    }
    preview?.reset();
    preview?.wire(false);
    wire.setAttribute('aria-pressed','false');
  }
  function settings() {
    return {
      engine:target,scale:scale.valueAsNumber / 100,pivot:pivot.value,point:point.map(p => p.valueAsNumber),
      ratio:Number(ratio.value),texture:Number(texture.value),collision:collision.value,
      animation:anim.input.checked,lod:lod.input.checked,prefab:target==='unity' && prefab.input.checked,
      nav:target==='godot' && walkable && nav.input.checked,
    };
  }
  const source = () => ({...info,mm:Number(unit.value),zUp:up.value==='z'});
  function action(progress) {
    const type = spriteMode ? sprites?.submitText() : packed(settings()) ? 'ZIP' : 'GLB';
    submit.disabled = saving || (spriteMode ? !sprites : !ready);
    fill(submit,saving ? h('div',{class:'spinner'}) : icon('download'),progress || (type ? type+' '+t.download : t.busy));
  }
  function statsFor(model,src) {
    const [x,y,z] = src.size.toArray();
    const unitScale = target==='unreal' ? 100 : 1;
    const dims = (src.zUp ? [x,z,y] : [x,y,z]).map(n => num(n * model.meters * unitScale));
    const count = model.triangles.toLocaleString(locale);
    const saved = info.triangles ? Math.round((1-model.triangles/info.triangles)*1000)/10 : 0;
    fill(stats,h('div',null,h('span',null,g.mesh),h('strong',null,info.triangles.toLocaleString(locale)+' → '+count,
      saved>0 && h('small',{class:'ga-reduced'},'−'+saved.toLocaleString(locale)+'%'))),
      h('div',null,h('span',null,g.dims),h('strong',null,dims.join(' × ') + (unitScale===100?' cm':' m'))),
      Number(ratio.value)<1 && model.triangles>info.triangles*Number(ratio.value)*1.05 && h('p',null,g.preserve),
      target==='unreal' && review && h('p',null,g.nanite+' · '+review),
      model.skippedTracks>0 && h('p',null,g.skipped+' '+model.skippedTracks));
  }
  function update(rebuild=true,delay=0) {
    if (saving || disposed) return;
    const opts = settings();
    const custom = opts.pivot==='custom';
    coords.hidden = !custom;
    canvas.classList.toggle('mv-picking',custom);
    for (const el of engines.children) el.setAttribute('aria-pressed',el.dataset.engine===target);
    anim.label.hidden = !info.model.animations.length;
    nav.label.hidden = target!=='godot' || !walkable;
    prefab.label.hidden = target!=='unity';
    lod.label.hidden = collision.disabled = ratio.disabled = !info.triangles;
    ratioTitle.textContent = opts.lod ? g.lodPreview : g.ratio;
    ratio.setAttribute('aria-label',ratioTitle.textContent);
    const tips = [g[target]];
    if (opts.lod) tips.push(g.lodHint);
    if (opts.nav) tips.push(g.navTip);
    if (opts.prefab) tips.push('Model_LOD0.glb → Assets › Fileply › Create Prefab');
    if (opts.collision !== 'none' && !opts.prefab) tips.push(target==='godot' ? g.godotCollision :
      target==='unreal' ? g.ueCollision : g.separate);
    tip.textContent = tips.join(' ');
    if (!scale.checkValidity() || (custom && point.some(input => !input.checkValidity()))) {
      clearTimeout(timer);
      pending?.abort();
      ready = false;
      loading.hidden = true;
      notify(g.valid);
      action();
      return;
    }
    remembered.set(info,{target,...Object.fromEntries(inputs.map(el => [el.name,el.type==='checkbox' ? el.checked : el.value]))});
    if (!rebuild) {
      if (prepared) statsFor(prepared,source());
      action();
      return;
    }
    notify();
    ready = false;
    loading.hidden = false;
    compare(false);
    action();
    clearTimeout(timer);
    pending?.abort();
    const controller = pending = new AbortController();
    const src = source();
    timer = setTimeout(async() => {
      let next;
      try {
        next = await prepareGame(src,{...opts,signal:controller.signal});
        controller.signal.throwIfAborted();
        const geometry = opts.collision==='none' ? null : colliderGeometry(src,next,opts.collision);
        clearPreview();
        prepared = next;
        next = null;
        shape = geometry;
        preview.show(prepared,src,geometry);
        statsFor(prepared,src);
        ready = true;
      } catch {
        if (next) disposeGame(next);
        if (!controller.signal.aborted) notify(g.loadError);
      } finally {
        if (!controller.signal.aborted) {
          loading.hidden = true;
          if (!spriteMode) action();
        }
      }
    },delay);
  }
  async function tab(useSprites) {
    spriteMode = useSprites;
    tabs.firstChild.setAttribute('aria-pressed',!useSprites);
    tabs.lastChild.setAttribute('aria-pressed',useSprites);
    panel.hidden = reset.hidden = useSprites;
    notify();
    action();
    if (!useSprites) {
      if (sprites) sprites.element.hidden = true;
      preview?.resize();
      return;
    }
    if (!sprites) {
      try {
        const { spritePanel } = await import('./sprites.js');
        if (!spriteMode || disposed || sprites) return;
        sprites = spritePanel({info,name,button,locale,render:view.sprite,notify});
        content.append(sprites.element);
        sprites.element.addEventListener('change',() => action());
      } catch { notify(t.failed);return; }
    }
    sprites.element.hidden = false;
    action();
  }
  async function save() {
    if (saving || submit.disabled) return;
    saving = content.inert = tabs.inert = reset.disabled = true;
    action(t.busy);
    notify();
    try {
      const result = spriteMode ? await sprites.save() :
        await gameFiles(source(),name,{...settings(),signal:session.signal},shape,
          (step,total) => action(t.busy + (total>1?' '+step+'/'+total:'')));
      if (!dialog.open) return;
      download(result.blob,result.name);
      close();
    } catch (e) {
      if (!disposed) notify(e.message==='limit'?g.tooBig:t.failed);
    } finally {
      saving = content.inert = tabs.inert = reset.disabled = false;
      action();
    }
  }
  options.addEventListener('change',e => update(!['lod','nav','prefab'].includes(e.target.name)));
  options.addEventListener('input',e => { if (e.target.type==='number') update(true,180); });
  try {
    preview = gamePreview(canvas,marker,info,values => {
      point.forEach((el,i) => {el.value = Number(values[i].toPrecision(7));});
      update();
    });
    restore(remembered.get(info));
    if (engine) target = engine;
    tab(false);
    update();
  } catch {
    panel.hidden = true;
    notify(l.webgl);
    submit.disabled = true;
  }
}
