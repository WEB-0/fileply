import { h, fill, icon } from '../js/core/dom.js';
import { download, fmtBytes } from '../js/core/files.js';
import { locale } from '../js/lang.js';
import { tools as t } from './tool-labels.js';
import { labels as l } from './messages.js';
import { aiText as a } from './ai-text.js';
import { prepareAI } from './ai-model.js';
import { lightStudio } from './scene.js';
import { animationPlayer } from './animation.js';
import { zipSync } from './gltf-exporter.js';
import { Scene, Group, WebGLRenderer, PerspectiveCamera, OrbitControls } from './three.js';

// No provider SDK, credentials, upload URLs or prefetches. The two studios
// receive only ordinary user-initiated navigation without a referrer.
const services = {
  tripo:{name:'Tripo',url:'https://studio.tripo3d.ai/',mb:150},
  meshy:{name:'Meshy AI',url:'https://www.meshy.ai/workspace',mb:100},
};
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
  let frame;
  function request() {
    if (!frame) frame = requestAnimationFrame(() => {
      frame = null;
      renderer.render(scene,camera);
    });
  }
  function resize() {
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
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  controls.addEventListener('change',request);
  resize();
  reset();
  return {request,reset,dispose(){
    observer.disconnect();
    controls.dispose();
    cancelAnimationFrame(frame);
    holder.remove(asset.root);
    env.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }};
}

export function aiDialog({viewer,button,info,view,provider='tripo',pick,name}) {
  const dialog = h('dialog',{class:'mv-ai', 'aria-label':a.title});
  const style = h('link',{rel:'stylesheet',href:new URL('./ai-studio.css',import.meta.url).href});
  const controller = new AbortController();
  const {signal} = controller;
  let mode = info.triangles ? 'model' : 'views', asset, scene, saving = false;
  const close = () => dialog.close();
  const header = h('div',{class:'mv-head'},icon('cube'),h('strong',null,a.title),
    h('span',{title:name},name),button(t.close,'close',close));
  const tabs = h('div',{class:'ai-tabs'});
  for (const key of ['model','views','motion']) {
    const b = button(a[key],null,() => {mode=key; update();},a[key]);
    b.dataset.mode = key;
    if (!info.triangles && key !== 'views') {
      b.disabled = true;
      b.title = a.noMesh;
    }
    tabs.append(b);
  }
  const providers = h('div',{class:'ai-providers',role:'group','aria-label':a.source});
  for (const [key,{name:brand}] of Object.entries(services)) {
    const b = button(brand,null,() => {provider=key; service();},brand);
    b.dataset.provider = key;
    providers.append(b);
  }
  const guide = h('p'), detail = h('p'), tip = h('p',{class:'ai-tip'});
  const link = h('a',{class:'ai-visit',target:'_blank',rel:'noopener noreferrer'});
  const external = h('div',{class:'ai-options'},providers,detail,guide,tip,link,h('small',null,a.privacy));
  function select(name,rows) {
    return h('select',{name,onchange:update},rows.map(([value,title])=>h('option',{value},title)));
  }
  const motion = select('motion',['spin','float','rock'].map(key=>[key,a[key]]));
  const seconds = select('seconds',[2,4,6,8].map(s=>[s,s+a.seconds]));
  seconds.value = '4';
  const local = h('div',{class:'ai-options'},h('label',null,a.effect,motion),
    h('label',null,a.duration,seconds),h('p',{class:'ai-tip'},a.motionTip));
  const canvas = h('canvas',{'aria-label':t.show});
  const player = animationPlayer({button,locale,request:()=>scene?.request()});
  const loading = h('div',{class:'spinner',role:'status','aria-label':t.busy});
  const stage = h('div',{class:'ai-stage'},canvas,loading,button(l.reset,'fit',()=>scene?.reset()));
  const images = h('div',{class:'ai-views'});
  const caption = h('div',{class:'ai-caption'});
  const main = h('div',{class:'ai-body'},h('div',{class:'ai-left'},stage,player.element,images,caption),external,local);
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

  function service() {
    const item = services[provider];
    for (const b of providers.children) b.setAttribute('aria-pressed',b.dataset.provider===provider);
    link.href = item.url;
    link.textContent = item.name+' '+a.visit+' ↗';
    message.textContent = '';
    detail.textContent = mode==='views' ? a.viewsTip : a.modelTip;
    guide.hidden = tip.hidden = mode==='views';
    guide.textContent = a[provider];
    tip.textContent = provider==='meshy' ? a.multi : a.rigTip;
    if (mode==='model') caption.textContent = 'GLB  ·  Y ↑  ·  m  ·  '+item.name+' ≤ '+item.mb+' MB';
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
    const label = (mode==='views' ? 'ZIP' : 'GLB')+' '+t.download;
    submit.disabled = saving || (mode==='views' ? !images.childElementCount : !asset);
    submit.setAttribute('aria-label',label);
    fill(submit,saving ? h('div',{class:'spinner'}) : icon('download'),saving ? t.busy : label);
  }
  function update() {
    player.dispose();
    const refs = mode==='views', moving = mode==='motion';
    for (const b of tabs.children) b.setAttribute('aria-pressed',b.dataset.mode===mode);
    images.hidden = !refs;
    local.hidden = !moving;
    stage.hidden = refs;
    external.hidden = moving;
    message.textContent = error.textContent = '';
    service();
    if (refs) {
      try { makeViews(); } catch { error.textContent = t.failed; }
      caption.textContent = '4 PNG  ·  1024 × 1024 px';
    } else if (asset) {
      asset.setMotion(moving ? motion.value : 'none',+seconds.value);
      if (moving) {
        caption.textContent = 'GLB  ·  '+a[motion.value]+'  ·  '+seconds.value+a.seconds;
        player.show({model:asset.root});
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches) player.play();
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
        suffix = provider+'-views.zip';
      } else {
        file = await asset.encode();
        if (mode==='model' && file.size>services[provider].mb*1e6) {
          error.textContent = fmtBytes(file.size)+' · '+a.limit;
          return;
        }
        suffix = (mode==='model' ? provider : motion.value)+'.glb';
      }
      if (!signal.aborted) {
        download(file,name+'-'+suffix);
        message.textContent = a.success+' '+fmtBytes(file.size);
      }
    } catch {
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
