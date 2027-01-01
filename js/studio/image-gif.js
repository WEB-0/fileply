import { h, fill, icon, bindSaveShortcut } from '../core/dom.js';
import { dropzone } from '../core/ui.js';
import { ACCEPT, baseName, download, fmtBytes } from '../core/files.js';
import { imageGifLimit } from '../core/file-actions.js';
import { fileToCanvas } from '../core/image.js';
import { imagePainter, imageSequence } from './image-frames.js';
import { encodeFrames } from './gif-export.js';
import { text as t } from './image-gif-text.js';

const button = (label,run,...children) => h('button',{
  type:'button', title:label, 'aria-label':label, onclick:run,
},children.length ? children : label);

function mount(root,ctx) {
  const sheet = h('link',{rel:'stylesheet',href:new URL('./image-gif.css?v=2',import.meta.url).href});
  const sources = [];
  let job, reading = false, dragging, multiple, sequence, paint, timer, position = 0;
  let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const picker = dropzone({accept:ACCEPT.image,multiple:true,title:t.pick,hint:t.hint,onFiles:add});
  const empty = h('div',{class:'ig-empty'},picker);
  const status = h('div',{class:'ig-status',role:'status'});
  const strip = h('div',{class:'ig-strip','aria-label':t.frames});
  const count = h('strong');
  const clear = button(t.clear,()=>{ for (const source of sources) source.width=0; sources.length=0; refresh(); });
  const header = h('div',{class:'ig-header'},count,clear);
  const timeline = h('input',{type:'range',min:0,step:1,'aria-label':t.seek,oninput:()=>{
    playing=false;
    show(+timeline.value);
  }});
  const play = button(t.start,()=>{ playing=!playing; show(position); });
  const clock = h('span');
  const preview = h('canvas',{'aria-label':t.player});
  const previewCtx = preview.getContext('2d',{alpha:false});
  const player = h('div',{class:'ig-player'},play,timeline,clock);
  const left = h('section',{class:'ig-left'},h('div',{class:'ig-preview'},preview),player,header,strip);

  const fields = {};
  const values = ()=>Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.value]));
  function field(name,label,options,value) {
    const select = h('select',{class:'inp',name,onchange:()=>rebuild()});
    if (options) {
      fill(select,options.map(([v,s])=>h('option',{value:v},s)));
      select.value=value;
    }
    fields[name]=select;
    return h('label',null,h('span',null,label),select);
  }
  const effect = field('effect',''), duration = field('duration','');
  const bg = h('input',{type:'color',value:'#ffffff',name:'background','aria-label':t.bg,oninput:()=>rebuild()});
  const options = h('div',{class:'ig-options'},
    effect,duration,
    field('ratio',t.ratio,[['original',t.original],['square','1 ∶ 1'],['wide','16 ∶ 9'],['tall','9 ∶ 16']],'original'),
    field('size',t.size,[320,480,640,800,960].map(n=>[n,n+' px']),640),
    field('fit',t.fit,[['contain',t.contain],['cover',t.cover]],'contain'),
    h('label',null,h('span',null,t.bg),bg));
  const summary = h('div',{class:'ig-summary'});
  const save = button(t.save,exportGif,icon('download'),t.save);
  save.className='btn btn-primary ig-save';
  const cancel = button(t.cancel,()=>job?.abort());
  cancel.className='btn';
  cancel.hidden=true;
  const result = h('div',{class:'ig-result'},summary,save,cancel);
  const settings = h('section',{class:'ig-settings'},options,result);
  const editor = h('div',{class:'ig-editor',hidden:true},left,settings);
  const app = h('div',{class:'ig'},empty,editor,status);
  root.append(sheet,app);

  function setBusy() {
    const busy = !!reading || !!job;
    left.inert = options.inert = empty.inert = save.disabled = busy;
    cancel.hidden = !job;
    save.hidden = !!job;
    if (busy) clearTimeout(timer);
  }
  async function add(files) {
    if (job || reading || !files.length) return;
    if (sources.length+files.length>imageGifLimit) return ctx.toast(t.limit,'warn');
    reading=files;
    setBusy();
    const skipped=[];
    try {
      for (let i=0;i<files.length && ctx.active;i++) {
        const file=files[i];
        status.textContent=t.reading+' · '+(i+1)+' / '+files.length;
        try {
          const canvas=await fileToCanvas(file,{maxSide:960});
          if (!ctx.active) { canvas.width=0; return; }
          canvas.file=file;
          sources.push(canvas);
        } catch { skipped.push(file.name); }
      }
    } finally {
      reading=false;
      if (ctx.active) {
        setBusy();
        refresh();
        if (skipped.length) ctx.toast(t.failed+' · '+skipped.slice(0,3).join(', '),'warn');
      }
    }
  }

  function move(from,to) {
    if (!Number.isInteger(from) || from===to || to<0 || to>=sources.length) return;
    sources.splice(to,0,sources.splice(from,1)[0]);
    refresh(to);
    strip.children[to].querySelector('button').focus({preventScroll:true});
    strip.children[to].scrollIntoView({block:'nearest',inline:'nearest'});
  }
  function card(source,i) {
    const thumb = h('canvas',{width:160,height:100});
    const k=Math.min(160/source.width,100/source.height);
    const w=source.width*k, height=source.height*k;
    thumb.getContext('2d').drawImage(source,(160-w)/2,(100-height)/2,w,height);
    const jump = button(source.file.name,()=>{
      playing=false;
      show(sequence.frames.findIndex(f=>f.index===i));
    },thumb,h('span',null,i+1));
    const actions = [
      ['left','arrowL',()=>move(i,i-1),i===0],
      ['right','arrowR',()=>move(i,i+1),i===sources.length-1],
      ['remove','close',()=>{
        sources.splice(i,1)[0].width=0;
        refresh(Math.min(i,sources.length-1));
      },false],
    ].map(([key,symbol,run,disabled])=>{
      const b=button(t[key]+' · '+source.file.name,run,icon(symbol));
      b.dataset.act=key;
      b.disabled=disabled;
      return b;
    });
    const tile = h('div',{class:'ig-frame',draggable:true,
      ondragstart:e=>{ dragging=i; e.dataTransfer.setData('text/plain',String(i)); },
      ondragend:()=>{dragging=undefined;},
      ondragover:e=>{if (dragging!=null) { e.preventDefault(); tile.classList.add('ig-over'); }},
      ondragleave:()=>tile.classList.remove('ig-over'),
      ondrop:e=>{
        if (dragging==null) return;
        e.preventDefault(); e.stopPropagation();
        tile.classList.remove('ig-over');
        move(dragging,i);
        dragging=undefined;
      },
    },jump,h('div',null,actions));
    return tile;
  }
  function refresh(index=0) {
    clearTimeout(timer);
    status.textContent='';
    const has=!!sources.length;
    empty.hidden=has;
    editor.hidden=!has;
    picker.classList.toggle('compact',has);
    picker.querySelector('.dz-title').textContent=has?t.add:t.pick;
    (has?header:empty).append(picker);
    fill(strip,sources.map(card));
    if (!has) {
      paint=sequence=multiple=null;
      preview.width=0;
      playing=!matchMedia('(prefers-reduced-motion: reduce)').matches;
      return;
    }
    if (multiple!==(sources.length>1)) {
      multiple=sources.length>1;
      effect.firstChild.textContent=multiple?t.transition:t.motion;
      duration.firstChild.textContent=multiple?t.interval:t.duration;
      const effects=multiple?['cut','fade']:['zoom','pan'];
      const times=multiple?[.1,.2,.3,.5,.8,1,1.5,2,3]:[1,2,3,4,6,8];
      fill(fields.effect,effects.map(v=>h('option',{value:v},t[v])));
      fill(fields.duration,times.map(v=>h('option',{value:v},v+t.sec)));
      fields.duration.value=multiple?'0.5':'3';
    }
    count.textContent=t.frames+' · '+sources.length;
    clear.hidden=!multiple;
    rebuild(index);
  }
  function rebuild(index=0) {
    sequence=imageSequence(sources,values());
    const {width,height,frames,total}=sequence;
    preview.width=width;
    preview.height=height;
    paint=imagePainter(sources,sequence,{...values(),background:bg.value});
    timeline.max=frames.length-1;
    summary.textContent=width+' × '+height+' px  ·  '+total/100+t.sec+'  ·  ∞';
    status.textContent='';
    show(frames.findIndex(f=>f.index===index));
  }
  function show(i) {
    clearTimeout(timer);
    position=i;
    const {frames,total}=sequence;
    const frame=frames[i];
    paint(previewCtx,i);
    timeline.value=i;
    clock.textContent=(frame.start/100).toFixed(1)+' / '+(total/100).toFixed(1)+t.sec;
    timeline.setAttribute('aria-valuetext',clock.textContent);
    play.title=playing?t.pause:t.start;
    play.setAttribute('aria-label',play.title);
    play.textContent=playing?'Ⅱ':'▶';
    strip.querySelector('.ig-current')?.classList.remove('ig-current');
    strip.children[frame.index].classList.add('ig-current');
    if (playing && !reading && !job) timer=setTimeout(()=>show((i+1)%frames.length),frame.delay*10);
  }
  async function exportGif() {
    if (reading || job || !sources.length) return;
    job=new AbortController();
    setBusy();
    const {width,height,frames}=sequence;
    const {signal}=job;
    status.textContent='GIF · 0%';
    try {
      const gif=await encodeFrames({width,height,signal,delays:frames.map(f=>f.delay),draw:paint,
        progress(done,total) { status.textContent='GIF · '+Math.round(done/total*100)+'%'; }});
      if (!ctx.active || signal.aborted) return;
      download(gif,baseName(sources[0].file.name)+'-Fileply.gif');
      status.textContent=t.saved+' · '+fmtBytes(gif.size);
    } catch {
      status.textContent=signal.aborted?'':t.retry;
    } finally {
      job=null;
      if (ctx.active) { setBusy(); show(position); }
    }
  }
  ctx.currentFiles=()=>[...new Set([...sources.map(s=>s.file),...reading || []])];
  ctx.shareForm?.(ctx.currentFiles,()=>({...values(),background:bg.value}));
  bindSaveShortcut(ctx,root,()=>!!sources.length,exportGif);
  ctx.onCleanup(()=>{
    clearTimeout(timer);
    job?.abort();
    for (const s of sources) s.width=0;
    preview.width=0;
  });
  if (ctx.initialFiles?.length) add(ctx.initialFiles).then(()=>{
    const kept=ctx.modeDrafts?.get(ctx.id);
    if (!kept || !ctx.active || !sources.length) return;
    bg.value=kept.background;
    for (const [k,field] of Object.entries(fields)) {
      if ([...field.options].some(o=>o.value===kept[k])) field.value=kept[k];
    }
    rebuild();
  });
}

export default {mount,help:[t.hint,t.order,t.help,t.still]};
