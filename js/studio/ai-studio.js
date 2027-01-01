import { h, fill, icon } from '../core/dom.js';
import { download, fmtBytes } from '../core/files.js';
import { locale } from '../lang.js';
import { tools as t } from './tool-labels.js';
import { labels as l } from './messages.js';
import { aiText as a } from './ai-text.js';
import { prepareAI } from './ai-model.js';
import { lightStudio, observeCanvas } from './scene.js';
import { animationPlayer } from './animation.js';
import { zipSync } from './gltf-exporter.js';
import { Scene, Group, WebGLRenderer, PerspectiveCamera, OrbitControls } from './three.js';
import { renderGif, fps } from './gif-export.js';

const sides = ['front','right','back','left'];
const png = canvas => new Promise((resolve,reject) => canvas.toBlob(
  blob => blob ? resolve(blob) : reject(Error('png')), 'image/png'));

function preview(canvas, asset) {
  const renderer = new WebGLRenderer({canvas,alpha:true,antialias:true});
  const camera = new PerspectiveCamera(34,1,.01,60);
  const scene = new Scene(), env = lightStudio(scene,renderer);
  const holder = new Group();
  holder.scale.setScalar(1 / (asset.root.children[0].geometry.boundingSphere.radius || 1));
  holder.add(asset.root);
  scene.add(holder);
  const controls = new OrbitControls(camera,canvas);
  controls.minDistance = 1.3;
  controls.maxDistance = 20;
  let frame, capturing = false, disposed = false;
  function request() {
    if (!capturing && !disposed && !frame) frame = requestAnimationFrame(() => {
      frame = null;
      renderer.render(scene,camera);
    });
  }
  function resize() {
    if (capturing || disposed) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    camera.aspect = w/h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(devicePixelRatio,2));
    renderer.setSize(w,h,false);
    request();
  }
  function reset() {
    controls.target.set(0,0,0);
    camera.position.set(-.62,.42,1).setLength(3.95/Math.min(1,camera.aspect));
    controls.update();
    request();
  }
  const unobserve = observeCanvas(canvas,resize);
  controls.addEventListener('change',request);
  resize();
  reset();
  async function capture(player, options) {
    capturing = true;
    cancelAnimationFrame(frame);
    frame = null;
    try {
      camera.aspect = 1;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(1);
      renderer.setSize(options.size,options.size,false);
      return await player.capture(seek=>renderGif({...options,draw(time){
        seek(time);
        renderer.render(scene,camera);
        if (renderer.getContext().isContextLost()) throw Error('WebGL');
        return canvas;
      }}));
    } finally {
      capturing = false;
      resize();
    }
  }
  return {request,reset,capture,dispose(){
    disposed = true;
    unobserve();
    controls.dispose();
    cancelAnimationFrame(frame);
    holder.remove(asset.root);
    env.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }};
}

export function animationDialog({viewer,button,info,view,pick,name}) {
  const dialog = h('dialog',{class:'mv-ai', 'aria-label':a.title});
  const style = h('link',{rel:'stylesheet',href:new URL('./ai-studio.css?v=2',import.meta.url).href});
  const controller = new AbortController();
  const {signal} = controller;
  let mode = info.triangles ? 'motion' : 'views', asset, scene, saving = false;
  const close = () => dialog.close();
  const header = h('div',{class:'mv-head'},icon('cube'),h('strong',null,a.title),
    h('span',{title:name},name),button(t.close,'close',close));
  const tabs = h('div',{class:'ai-tabs'});
  for (const key of ['motion','model','views']) {
    const b = button(a[key],null,() => {mode=key; update();},a[key]);
    b.dataset.mode = key;
    if (!info.triangles && key !== 'views') {
      b.disabled = true;
      b.title = a.noMesh;
    }
    tabs.append(b);
  }
  function select(name,rows) {
    return h('select',{name,onchange:update},rows.map(([value,title])=>h('option',{value},title)));
  }
  const motion = select('motion',['spin','float','rock'].map(key=>[key,a[key]]));
  const seconds = select('seconds',[2,4,6,8].map(s=>[s,s+a.seconds]));
  seconds.value = '4';
  const format = select('format',[['gif','GIF'],['glb','GLB']]);
  const size = select('size',[256,384,512].map(n=>[n,n+' × '+n+' px']));
  size.value = '384';
  const background = select('background',[['#ffffff',a.white],['#f1f3f7',a.gray],['#282d38',a.dark]]);
  const gifOptions = h('div',{class:'ai-pair'},h('label',null,a.size,size),h('label',null,a.background,background));
  const tip = h('p',{class:'ai-tip'});
  const controls = h('div',{class:'ai-options'},
    h('label',null,t.format,format),
    h('div',{class:'ai-pair'},h('label',null,a.effect,motion),h('label',null,a.duration,seconds)),gifOptions,tip);
  const detail = h('p',{class:'ai-tip'});
  const canvas = h('canvas',{'aria-label':t.show});
  const player = animationPlayer({button,locale,request:()=>scene?.request()});
  const loading = h('div',{class:'spinner',role:'status','aria-label':t.busy});
  const stage = h('div',{class:'ai-stage'},canvas,loading,button(l.reset,'fit',()=>scene?.reset()));
  const images = h('div',{class:'ai-views'});
  const caption = h('div',{class:'ai-caption'});
  const main = h('div',{class:'ai-body'},h('div',{class:'ai-left'},stage,player.element,images,caption),detail,controls);
  const message = h('span',{class:'ai-status',role:'status'});
  const error = h('div',{class:'mv-error',role:'alert'});
  const open = button(a.open,'plus',()=>{close();pick();},a.open);
  const submit = button(t.download,'download',save);
  submit.className = 'mv-accent';
  dialog.append(header,tabs,main,error,h('div',{class:'mv-actions'},open,message,submit));
  viewer.append(style,dialog);
  dialog.addEventListener('close',()=>{
    controller.abort();
    player.dispose();
    scene?.dispose();
    asset?.dispose();
    style.remove();
    dialog.remove();
  },{once:true});
  dialog.addEventListener('click',e=>{
    if (e.target!==dialog || saving) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) close();
  });
  dialog.showModal();

  function outputType() {
    if (mode==='views') return 'zip';
    return mode==='motion' ? format.value : 'glb';
  }
  function makeViews() {
    if (images.childElementCount===4) return;
    // Use orthographic cameras at the same scale. No rulers or section planes.
    const span = Math.max(...info.size.toArray())*1.12 || 1;
    const tiles = sides.map((key,i) => {
      const c = view.sprite(i*90,0,1024,1024,span);
      const b = button(a[key]+' PNG',null,async()=>{
        try {
          const file = await png(c);
          if (!signal.aborted) download(file,name+'-'+key+'.png');
        } catch { error.textContent = t.failed; }
      },[c,h('span',null,a[key],icon('download'))]);
      return b;
    });
    fill(images,tiles);
  }
  function action() {
    const label = outputType().toUpperCase()+' '+t.download;
    submit.disabled = saving || (mode==='views' ? !images.childElementCount : !asset);
    submit.setAttribute('aria-label',label);
    fill(submit,saving ? h('div',{class:'spinner'}) : icon('download'),saving ? t.busy : label);
  }
  function update(event) {
    // Changing the output, resolution or background should not restart playback.
    const restart = !event || event.target === motion || event.target === seconds;
    if (restart) player.dispose();
    const refs = mode==='views', moving = mode==='motion', gif = outputType()==='gif';
    for (const b of tabs.children) b.setAttribute('aria-pressed',b.dataset.mode===mode);
    images.hidden = !refs;
    controls.hidden = !moving;
    detail.hidden = moving;
    detail.textContent = refs ? a.viewsTip : a.modelTip;
    gifOptions.hidden = !gif;
    tip.textContent = gif ? a.gifTip : a.motionTip;
    stage.hidden = refs;
    stage.style.background = gif ? background.value : '';
    message.textContent = error.textContent = '';
    if (refs) {
      try { makeViews(); } catch { error.textContent = t.failed; }
      caption.textContent = '4 PNG  ·  1024 × 1024 px';
    } else if (asset) {
      if (restart) asset.setMotion(moving ? motion.value : 'none',+seconds.value);
      caption.textContent = 'GLB  ·  Y ↑  ·  m';
      if (moving) {
        const type = gif ? 'GIF  ·  '+fps+' fps' : 'GLB';
        caption.textContent = type+'  ·  '+a[motion.value]+'  ·  '+seconds.value+a.seconds;
        if (restart) {
          player.show({model:asset.root});
          if (!matchMedia('(prefers-reduced-motion: reduce)').matches) player.play();
        }
      }
      scene.request();
    } else if (loading.hidden) error.textContent = a.noMesh;
    action();
  }
  async function save() {
    if (submit.disabled) return;
    saving = main.inert = tabs.inert = open.disabled = true;
    message.textContent = error.textContent = '';
    action();
    try {
      let file, suffix;
      if (mode==='views') {
        const files = {};
        for (const [i, c] of [...images.querySelectorAll('canvas')].entries()) {
          files[(i+1)+'-'+sides[i]+'.png'] = new Uint8Array(await (await png(c)).arrayBuffer());
          signal.throwIfAborted();
        }
        file = new Blob([zipSync(files,{level:0})],{type:'application/zip'});
        suffix = 'views.zip';
      } else if (outputType()==='gif') {
        file = await scene.capture(player,{
          size:+size.value,seconds:+seconds.value,background:background.value,signal,
          progress(done,total) { message.textContent = 'GIF · '+Math.round(done/total*100)+'%'; },
        });
        suffix = motion.value+'.gif';
      } else {
        file = await asset.encode();
        suffix = (mode==='model' ? 'model' : motion.value)+'.glb';
      }
      if (dialog.open && !signal.aborted) {
        download(file,name+'-'+suffix);
        message.textContent = a.success+' '+fmtBytes(file.size);
      }
    } catch {
      message.textContent = '';
      if (!signal.aborted) error.textContent = t.failed;
    } finally {
      saving = main.inert = tabs.inert = open.disabled = false;
      action();
    }
  }
  update();
  if (info.triangles) {
    prepareAI(info,{signal}).then(result=>{
      if (signal.aborted) return result.dispose();
      try { scene = preview(canvas,result); }
      catch (e) { result.dispose(); throw e; }
      asset = result;
      loading.hidden = true;
      update();
    }).catch(()=>{
      if (signal.aborted) return;
      loading.hidden = true;
      if (mode!=='views') error.textContent = t.failed;
    });
  }
}
