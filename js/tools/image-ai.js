import { h, icon, clamp, toast } from '../core/dom.js';
import { baseName, describeError } from '../core/files.js';
import { newCanvas, fileToCanvas, scaleCanvas, encode } from '../core/image.js';
import { english, localize } from '../lang.js';
import { autoFit, holdButton, loadItem, imageShell } from './_ix-common.js';

const t = (ko,en) => english ? localize(en) : ko;

// Prefer a disposable worker. A custom desktop URL scheme need not support
// module workers, so keep an in-page path with cancellable tile boundaries.
async function predict(input, signal, progress) {
  let worker;
  if (/^https?:$/.test(location.protocol) && typeof Worker === 'function') {
    try { worker = new Worker(new URL('./photo-ai-worker.js', import.meta.url), {type:'module'}); }
    catch { /* custom or restricted WebView */ }
  }
  if (!worker) {
    const { infer } = await import('./_ai-inference.js');
    return infer(input, progress, () => signal.aborted);
  }
  try {
    return await new Promise((resolve,reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('Stopped','AbortError')), {once:true});
      worker.onmessage = ({data}) => {
        if (data.error) reject(Error(data.error === 'subject' ? 'No subject' : 'Model failed'));
        else if (data.output) resolve(data.output);
        else progress(data.progress);
      };
      worker.onerror = () => reject(Error('Worker failed'));
      worker.postMessage(input,[input.pixels.buffer]);
    });
  } finally { worker.terminate(); }
}

function prepare(source, cutout, denoise) {
  const width = cutout ? 320 : source.width, height = cutout ? 320 : source.height;
  const c = newCanvas(width, height);
  const context = c.getContext('2d');
  context.imageSmoothingQuality = 'high';
  if (cutout) {
    context.fillStyle = '#fff';
    context.fillRect(0,0,width,height);
  }
  context.drawImage(source,0,0,width,height);
  const pixels = context.getImageData(0,0,width,height).data;
  c.width = 0;
  if (denoise && !cutout) {
    // Blend only neighbours close in colour, preserving hard edges.
    const original = pixels.slice();
    for (let y=1; y<height-1; y++) for (let x=1; x<width-1; x++) {
      const i = (y*width+x)*4;
      let r = 2*original[i], g = 2*original[i+1], b = 2*original[i+2], n = 2;
      for (let k=-1; k<=1; k++) for (let j=i+4*(k*width-1); j<=i+4*(k*width+1); j+=4) {
        if (j===i || !original[j+3]) continue;
        const d = (original[i]-original[j])**2+(original[i+1]-original[j+1])**2+(original[i+2]-original[j+2])**2;
        const weight = Math.max(0,1-d/2400);
        r += original[j]*weight; g += original[j+1]*weight; b += original[j+2]*weight; n += weight;
      }
      pixels[i]=r/n; pixels[i+1]=g/n; pixels[i+2]=b/n;
    }
  }
  return { mode: cutout ? 'cutout' : 'enhance', pixels, width, height };
}

function applyMask(source, mask, margin) {
  const matte = newCanvas(320,320), m = matte.getContext('2d');
  const image = m.createImageData(320,320);
  const threshold = 128 - margin;
  for (let i=0; i<mask.length; i++)
    image.data[i*4+3] = (mask[i] - threshold) * 1.45 + 128;
  m.putImageData(image,0,0);
  const out = newCanvas(source.width,source.height), g = out.getContext('2d');
  g.drawImage(source,0,0);
  g.globalCompositeOperation = 'destination-in';
  g.imageSmoothingQuality = 'high';
  g.drawImage(matte,0,0,out.width,out.height);
  matte.width = 0;
  return out;
}

function enhance(source, light) {
  const out = scaleCanvas(source,source.width*3,source.height*3);
  const g = out.getContext('2d');
  for (let y=0; y<out.height; y+=192) {
    const stripe = g.getImageData(0,y,out.width,Math.min(192,out.height-y));
    const d = stripe.data;
    for (let i=0, j=y*out.width; i<d.length; i+=4,j++) {
      const diff = light[j] - (0.299*d[i] + 0.587*d[i+1] + 0.114*d[i+2]);
      d[i]+=diff; d[i+1]+=diff; d[i+2]+=diff;
    }
    g.putImageData(stripe,0,y);
  }
  return out;
}

async function open([file], api) {
  const cutout = api.ctx.id === 'ai-cutout';
  const {prev, W, H} = await loadItem(file);
  if (!api.ctx.active) throw new DOMException('Stopped','AbortError');
  // Keep the work of the model while another tab is open.
  const kept = api.kept([file]);
  let active = null, mask = kept?.mask, result = mask ? prev : kept?.result ?? null, showingOriginal = false, closed = false, handed;
  const view = newCanvas(1,1);
  view.className='checker';
  view.style.maxWidth='100%';
  const wrap = h('div',{class:'ix-wrap bg-checker'},view);
  const fit = autoFit(wrap,view);
  const pixels = W*H*(cutout ? 1 : 9);
  const sizeOK = pixels <= 16000000 && Math.max(W,H)*(cutout ? 1 : 3) <= 8192;
  const dims = (w,h) => w+' × '+h+' px';
  const label = h('strong', {class:'small'},dims(W,H));
  const status = h('p',{class:'note',role:'status'});
  const meter = h('progress',{max:1,hidden:true,style:{width:'100%'}});
  const compare = holdButton(t('원본과 비교','Compare original'), () => {showingOriginal=true; paint();}, () => {showingOriginal=false; paint();});
  const noise = h('input',{type:'checkbox',checked:kept?.noise ?? true});
  const amount = h('input',{type:'range',min:-65,max:65,value:kept?.amount ?? 0,style:{width:'100%'}, oninput:paint});
  const tuning = h('label',{class:'field',hidden:true},t('피사체 영역 조절','Adjust subject boundary'),amount);
  const action = h('button',{class:'btn btn-primary btn-block btn-lg',onclick:run},
    cutout ? t('AI로 배경 제거','Remove background') : t('AI로 3배 확대','Enhance 3×'));
  const stop = h('button',{class:'btn btn-block',hidden:true,onclick:() => active?.abort()},t('중지','Stop'));
  const save = h('button',{class:'btn btn-primary btn-block btn-lg',hidden:true,onclick:finish},icon('download'),t('PNG로 저장','Save PNG'));
  const reset = h('button',{class:'btn btn-block ix-again',onclick:api.reset},t('다른 이미지','Another image'));
  const layout = h('div',{class:'work'},
    h('div',{class:'work-main'},h('div',{class:'panel ix-pane'},
      h('div',{class:'ix-bar'},label,h('span',{class:'spacer'}),compare),wrap)),
    h('aside',{class:'work-side ix-side'},h('div',{class:'panel'},
      h('h2',{class:'panel-h'},t('결과 설정','Output settings')),
      h('p',{class:'note'},cutout
        ? t('인물이나 사물이 배경과 뚜렷하게 구분되는 사진을 써 보세요.', 'Use a photo whose subject stands out from the background.')
        : t('작은 사진을 확대하고 윤곽을 보정합니다. 글자나 얼굴의 세부 모습은 원본과 다를 수 있어요.', 'Enlarge a small image and refine edges. Text and facial details may differ.')),
      cutout ? tuning : h('label',{class:'field'},h('span',null,noise,' ',t('노이즈 줄이기','Reduce noise'))),
      h('p',{class:'small muted',style:{margin:'12px 0'}}, t('첫 실행 시 AI 파일을 받습니다. 사진은 전송하지 않습니다.', 'First use downloads AI files. Photos are not uploaded.')),
      status,meter,action,stop,save,reset)));
  function paint() {
    const changed = !!result && !showingOriginal;
    const temp = changed && cutout ? applyMask(prev,mask,+amount.value) : null;
    const src = temp || (changed ? result : prev);
    const zoom = Math.min(1,1600/Math.max(src.width,src.height));
    view.width = Math.max(1,Math.round(src.width*zoom)); view.height = Math.max(1,Math.round(src.height*zoom));
    const g = view.getContext('2d');
    g.imageSmoothingQuality='high';
    g.drawImage(src,0,0,view.width,view.height);
    if (temp) temp.width=0;
    label.textContent = changed && !cutout ? dims(result.width,result.height) : dims(W,H);
    fit();
  }
  function refresh() {
    action.hidden=!!active || !!result;
    action.disabled=!sizeOK;
    compare.hidden=!result;
    meter.hidden=stop.hidden=!active;
    noise.disabled=!!active;
    save.hidden=!result;
    tuning.hidden=!cutout||!result;
    if (!sizeOK) status.textContent = t('결과가 1,600만 픽셀 또는 한 변 8,192px을 넘습니다. 더 작은 사진을 선택해 주세요.', 'Output exceeds 16 MP or 8,192 px per side. Choose a smaller image.');
    else if (!result && !active) status.textContent = cutout ? 'PNG · '+dims(W,H) : 'PNG · '+dims(W*3,H*3);
  }
  function discard() {
    if (result && result !== prev && result !== handed) result.width=0;
    result=null; mask=null; showingOriginal=false;
  }
  noise.onchange = () => { discard(); refresh(); paint(); };
  async function run() {
    if (!sizeOK || active) return;
    active = new AbortController();
    const {signal} = active;
    meter.removeAttribute('value'); refresh();
    status.textContent=t('AI 준비 중…','Preparing AI…');
    let src;
    try {
      src = cutout || (prev.width===W && prev.height===H) ? prev : await fileToCanvas(file);
      if (signal.aborted) return;
      const data = await predict(prepare(src,cutout,noise.checked), signal, fraction => {
        meter.value=clamp(fraction,0,1);
        status.textContent=t('사진 처리 중…','Processing photo…');
      });
      if (signal.aborted || closed) return;
      if (cutout) { mask=data; result=prev; }
      else result=enhance(src,data);
      paint();
      status.textContent=t('원본과 비교한 뒤 저장하세요.','Compare with the original before saving.');
    } catch (e) {
      if (!signal.aborted && !closed) toast(e.message==='No subject'
        ? t('피사체를 찾지 못했습니다. 다른 사진을 선택해 주세요.', 'No clear subject found. Choose another photo.')
        : t('AI 파일을 열 수 없거나 메모리가 부족합니다. 연결과 사진 크기를 확인하세요.', 'Check the connection, available memory and image size.'),'error',6000);
    } finally {
      if (src && src!==prev) src.width=0;
      active=null;
      if (!closed) refresh();
    }
  }
  async function finish() {
    if (!result || save.disabled) return;
    save.disabled=true; noise.disabled=amount.disabled=true;
    let full, out;
    try {
      if (cutout) full=await fileToCanvas(file);
      if (closed) return;
      out = cutout ? applyMask(full,mask,+amount.value) : result;
      const blob = await encode(out,'png');
      if (!closed) api.result([{name:baseName(file.name)+(cutout?'_cutout.png':'_3x.png'),blob,note:dims(out.width,out.height)}],{inputs:[file]});
    } catch (e) { if (!closed) toast(describeError(e),'error',6000); }
    finally {
      if (full) full.width=0;
      if (cutout && out) out.width=0;
      save.disabled=noise.disabled=amount.disabled=false;
    }
  }
  refresh(); paint();
  return {el:layout,shown:fit,files:() => [file],settings() {
    handed=result;
    return {noise:noise.checked,amount:+amount.value,mask,result:cutout ? null : result};
  },destroy() {
    closed=true; active?.abort(); fit.stop(); discard(); prev.width=view.width=0;
  }};
}

export default {
  help: [
    t('첫 실행 시 AI 파일을 받습니다. 사진은 전송하지 않습니다.', 'First use downloads AI files. Photos are not uploaded.'),
    t('원본과 비교한 뒤 저장하세요.', 'Compare with the original before saving.'),
  ],
  mount(root,ctx) { imageShell(root,ctx,{open}); },
};
