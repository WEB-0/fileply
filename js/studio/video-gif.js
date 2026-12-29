import { h, bindSaveShortcut, icon } from '../core/dom.js';
import { dropzone } from '../core/ui.js';
import { baseName, extOf } from '../core/files.js';
import { videoGifAccept } from '../core/file-actions.js';
import { requestDownload } from './download.js';
import { loadVideo, releaseVideo, seekFrame, withDecoder, videoPlan, videoGif } from './video-frames.js';
import { text as t } from './video-gif-text.js';

const round = s=>Math.round(s*100)/100;
function clock(s) {
  const ticks=Math.round(s*100);
  return Math.floor(ticks/6000)+':'+((ticks%6000)/100).toFixed(2).padStart(5,'0');
}
function button(label,run,extra='') {
  return h('button',{type:'button',class:'btn btn-sm '+extra,onclick:run},label);
}
function choice(name,values,initial,suffix,onchange) {
  const field=h('select',{name,class:'inp',onchange},values.map(v=>h('option',{value:v},v+suffix)));
  field.value=initial;
  return field;
}

async function thumbnails(target,url,duration,signal) {
  const ctx=target.getContext('2d');
  const cells=10, w=target.width/cells, h=target.height;
  await withDecoder(url,signal,async media=>{
    const scale=Math.max(w/media.videoWidth,h/media.videoHeight);
    const width=media.videoWidth*scale,height=media.videoHeight*scale;
    for (let i=0;i<cells;i++) {
      await seekFrame(media,duration*(i+.5)/cells,signal);
      signal.throwIfAborted();
      ctx.save();
      ctx.beginPath();
      ctx.rect(i*w,0,w,h);
      ctx.clip();
      ctx.drawImage(media,i*w+(w-width)/2,(h-height)/2,width,height);
      ctx.restore();
    }
  });
}

function mount(root,ctx) {
  const css=h('link',{rel:'stylesheet',href:new URL('./video-gif.css',import.meta.url).href});
  let source, loading, thumbs, job, duration=0, plan, looping=false, animation;
  const picker=dropzone({accept:videoGifAccept,title:t.pick,hint:'MP4 · MOV · WebM · M4V · MKV · OGV',
    onFiles:([file])=>open(file)});
  const empty=h('div',null,picker);
  const name=h('strong');
  const header=h('div',{class:'vg-header'},name);
  const makeVideo=()=>h('video',{controls:true,playsInline:true,preload:'auto',muted:true,'aria-label':t.pick});
  let video=makeVideo();
  const film=h('canvas',{width:1200,height:92,'aria-hidden':'true'});
  const selection=h('div',{class:'vg-selection'});
  const cursor=h('div',{class:'vg-cursor'});
  const now=h('span'), length=h('strong');
  const loop=button(t.loop,toggle,'vg-loop');
  const full=button(t.full,()=>{ start.value=0; end.value=duration; changed(start); });
  const start=number('start'), end=number('end');
  const from=handle(start), to=handle(end);
  const track=h('div',{class:'vg-track'},h('div',{class:'vg-film'},film,selection,cursor),from,to);
  const info=h('div',{class:'vg-info'},now,length);
  const player=h('section',{class:'vg-player'},header,video,info,track,
    h('div',{class:'vg-actions'},loop,full));
  const size=choice('size',[240,320,480,640,800,960],480,' px',refresh);
  const fps=choice('fps',[1,3,6,10,12,15,20,24],12,' fps',refresh);
  const options=h('div',{class:'vg-fields'},
    endpoint(start,t.from),endpoint(end,t.to),
    h('label',null,t.size,size),h('label',null,t.fps,fps));
  const summary=h('div',{class:'vg-summary'});
  const save=button(t.save,exportGif,'btn-primary vg-save');
  save.prepend(icon('download'));
  save.disabled=true;
  const cancel=button(t.cancel,()=>job?.abort(),'vg-cancel');
  cancel.hidden=true;
  const report=h('div',{class:'vg-report',role:'status'});
  const settings=h('section',{class:'vg-settings'},h('p',null,t.tip),options,summary,save,cancel,
    report,h('small',null,t.note));
  const editor=h('div',{class:'vg-editor',hidden:true},player,settings);
  const status=h('div',{class:'vg-status',role:'status'});
  const app=h('div',{class:'vg'},empty,status,editor);
  root.append(css,app);
  function number(key) {
    const field=h('input',{name:key,class:'inp',type:'number',min:0,step:.01,required:true,
      oninput(){stop();refresh();},onchange(){changed(field);}});
    return field;
  }
  function endpoint(field,label) {
    return h('div',null,h('label',null,t[field.name],field),button(label,()=>{
      field.value=round(video.currentTime);
      changed(field);
    }));
  }
  function handle(field) {
    return h('input',{type:'range',min:0,step:.01,'aria-label':t[field.name],
      oninput:e=>{
        let value=e.target.valueAsNumber;
        if (field===start && end.value) value=Math.min(value,end.valueAsNumber-.04);
        if (field===end && start.value) value=Math.max(value,start.valueAsNumber+.04);
        field.value=round(Math.min(duration,Math.max(0,value)));
        changed(field);
      }});
  }
  function changed(field) {
    stop();
    if (field.value && field.validity.valid) video.currentTime=field.valueAsNumber;
    refresh();
  }
  function progress() {
    now.textContent=clock(video.currentTime)+' / '+clock(duration);
    cursor.style.left=Math.min(100,video.currentTime/duration*100)+'%';
  }
  function scrub(event) {
    const box=film.getBoundingClientRect();
    video.currentTime=duration*Math.min(1,Math.max(0,(event.clientX-box.left)/box.width));
    progress();
  }
  film.onpointerdown=event=>{
    if (!event.isPrimary || event.button!==0) return;
    stop();
    film.setPointerCapture(event.pointerId);
    scrub(event);
  };
  film.onpointermove=event=>{
    if (film.hasPointerCapture(event.pointerId)) scrub(event);
  };
  function refresh() {
    report.textContent='';
    const a=start.valueAsNumber,b=end.valueAsNumber;
    const valid=start.validity.valid && end.validity.valid;
    plan=valid ? videoPlan({start:a,end:b,duration,sourceWidth:video.videoWidth,sourceHeight:video.videoHeight,
      size:+size.value,fps:+fps.value}) : {error:'range'};
    const range=plan.error!=='range';
    loop.disabled=!range;
    save.disabled=!!plan.error || !!job || !!loading;
    from.value=Number.isFinite(a)?a:0;
    to.value=Number.isFinite(b)?b:duration;
    from.setAttribute('aria-valuetext',clock(+from.value));
    to.setAttribute('aria-valuetext',clock(+to.value));
    selection.hidden=!range;
    selection.style.left=from.value/duration*100+'%';
    selection.style.right=(1-to.value/duration)*100+'%';
    length.textContent=range ? t.length+' · '+round(b-a)+t.unit : '—';
    summary.classList.toggle('vg-warning',!!plan.error);
    summary.textContent=plan.error ? t[plan.error].replace('@',plan.maxSeconds)
      : plan.width+' × '+plan.height+' px · '+plan.delays.length+' '+t.frames;
    progress();
  }
  function stop() {
    looping=false;
    cancelAnimationFrame(animation);
    video.pause();
    loop.textContent=t.loop;
    loop.setAttribute('aria-pressed','false');
  }
  function replay() {
    video.currentTime=start.valueAsNumber;
    video.play().catch(()=>{if (looping) { stop(); report.textContent=t.failed; }});
  }
  function tick() {
    if (!looping) return;
    if (!video.seeking && (video.ended || video.currentTime>=end.valueAsNumber ||
        video.currentTime<start.valueAsNumber-.01)) replay();
    progress();
    animation=requestAnimationFrame(tick);
  }
  function toggle() {
    if (looping) return stop();
    looping=true;
    video.muted=true;
    loop.textContent=t.pause;
    loop.setAttribute('aria-pressed','true');
    replay();
    animation=requestAnimationFrame(tick);
  }
  function release() {
    stop();
    thumbs?.abort();
    loading?.abort();
    job?.abort();
    video.ontimeupdate=video.onpause=video.onended=null;
    releaseVideo(video);
    if (source) URL.revokeObjectURL(source.url);
    source=null;
    duration=0;
  }
  function drawStrip() {
    thumbs=new AbortController();
    const {signal}=thumbs;
    // A thumbnail seek failure must not prevent editing a playable file.
    thumbnails(film,source.url,video.duration,signal).catch(()=>{}).finally(()=>{
      if (!signal.aborted) thumbs=null;
    });
  }
  async function open(file,range) {
    if (!file || job) return;
    // Keep the working clip, scrub position and trim points until the new
    // decoder has produced a frame. A newer pick can supersede this one.
    loading?.abort();
    loading=new AbortController();
    const {signal}=loading;
    const next=makeVideo();
    const url=URL.createObjectURL(file);
    save.disabled=true;
    status.textContent=t.loading;
    try {
      await loadVideo(next,url,signal);
      signal.throwIfAborted();
      if (round(next.duration)<.04) throw Error('Too short');
    } catch {
      releaseVideo(next);
      URL.revokeObjectURL(url);
      if (!signal.aborted) {
        loading=null;
        save.disabled=!source || !!plan.error;
        status.textContent=extOf(file.name)==='ogv' ? t.ogv : t.invalid;
      }
      return;
    }
    loading=null;
    release();
    video.replaceWith(next);
    video=next;
    video.ontimeupdate=()=>{if (duration && !looping) progress();};
    video.onpause=()=>{if (looping && !video.ended && video.paused) stop();};
    video.onended=()=>{if (looping && video.ended) replay();};
    source={file,url};
    duration=round(video.duration);
    for (const field of [start,end,from,to]) field.max=duration;
    start.value=round(range?.start || 0);
    end.value=range ? Math.min(duration,round(range.end || duration)) : Math.min(duration,5);
    name.title=name.textContent=file.name;
    picker.classList.add('compact');
    picker.querySelector('.dz-title').textContent=t.replace;
    header.append(picker);
    empty.hidden=true;
    editor.hidden=false;
    status.textContent='';
    changed(start);
    film.getContext('2d').clearRect(0,0,film.width,film.height);
    drawStrip();
  }
  async function exportGif() {
    if (job || !source || save.disabled || !plan || plan.error) return;
    status.textContent='';
    stop();
    thumbs?.abort();
    job=new AbortController();
    const {signal}=job;
    player.inert=options.inert=save.hidden=true;
    cancel.hidden=false;
    report.textContent='GIF · 0%';
    try {
      const blob=await videoGif(source.url,plan,signal,(done,total)=>{
        report.textContent='GIF · '+Math.round(done/total*100)+'%';
      });
      if (!ctx.active || signal.aborted) return;
      requestDownload(blob,baseName(source.file.name)+'-'+start.value+'s-'+end.value+'s.gif',report);
    } catch {
      report.textContent=signal.aborted?'':t.failed;
    } finally {
      job.abort();
      job=null;
      player.inert=options.inert=save.hidden=false;
      cancel.hidden=true;
      if (thumbs && source && ctx.active) drawStrip();
    }
  }
  ctx.currentFiles=()=>source?[source.file]:[];
  bindSaveShortcut(ctx,root,()=>!editor.hidden,exportGif);
  ctx.onCleanup(release);
  if (ctx.initialFiles?.length) open(ctx.initialFiles[0],ctx.modeDrafts.get(ctx.id));
}
export default {mount,help:[t.tip,t.help,t.note]};
