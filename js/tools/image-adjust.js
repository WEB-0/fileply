import { english, uiText } from '../lang.js';
// 밝기·색 보정 — 밝기·대비·채도·색온도·선명하게, 흑백·세피아·반전, 자동 보정
import { confirmBox,h, icon, toast, debounce, clamp } from '../core/dom.js';
import { isRaw, baseName, describeError, tick } from '../core/files.js';
import { fileToCanvas, newCanvas, cloneCanvas, fitCanvas, encode, hasAlpha } from '../core/image.js';
import { optionsForm } from '../core/ui.js';
import { imageShell, loadItem, autoFit, thumbStrip, holdButton, pickFmt, FORMAT_FIELDS, boxBlur, percentileOf } from './_ix-common.js';

export const DEFAULTS = { brightness: 0, contrast: 0, saturation: 0, warmth: 0, sharpen: 0, shadows: 0, gray: false, sepia: false, invert: false, auto: false };
const isNeutral = s => Object.keys(DEFAULTS).every(k => (s[k] ?? DEFAULTS[k]) === DEFAULTS[k]);

/** 화소(RGBA)를 직접 보정합니다. s: DEFAULTS 와 같은 모양(슬라이더 값은 -100~100 / 0~100) */
export function adjustPixels(d, w, h, s0 = {}) {
  const s = { ...DEFAULTS, ...s0 }, n = w * h;
  // 자동 보정: 밝기 분포의 0.5%~99.5% 구간을 0~255로 폅니다.
  let lo = 0, hi = 255;
  if (s.auto) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < n * 4; i += 4) hist[(d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0]++;
    lo = percentileOf(hist, n, 0.005); hi = percentileOf(hist, n, 0.995);
    if (hi - lo < 16) { lo = 0; hi = 255; }
  }
  // 밝기·대비·어두운 부분은 표(LUT) 하나로
  const C = s.contrast * 1.6, cf = (259 * (C + 255)) / (255 * (259 - C));
  const gamma = 1 / (1 + s.shadows / 100 * 1.2), br = s.brightness / 100 * 0.4;
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) {
    let x = clamp((v - lo) / (hi - lo), 0, 1);
    if (gamma !== 1) x = Math.pow(x, gamma);
    x = (x + br - 0.5) * cf + 0.5;
    lut[v] = Math.round(x * 255);
  }
  const sat = s.gray ? 0 : 1 + s.saturation / 100, wm = s.warmth / 100 * 30;
  const color = sat !== 1 || wm !== 0 || s.sepia || s.invert;
  for (let i = 0; i < n * 4; i += 4) {
    let r = lut[d[i]], g = lut[d[i + 1]], b = lut[d[i + 2]];
    if (color) {
      if (sat !== 1) { const L = r * 0.299 + g * 0.587 + b * 0.114; r = L + (r - L) * sat; g = L + (g - L) * sat; b = L + (b - L) * sat; }
      if (wm) { r += wm; g += wm * 0.15; b -= wm; }
      if (s.sepia) {
        const R = r * 0.393 + g * 0.769 + b * 0.189, G = r * 0.349 + g * 0.686 + b * 0.168, B = r * 0.272 + g * 0.534 + b * 0.131;
        r = R; g = G; b = B;
      }
      if (s.invert) { r = 255 - clamp(r, 0, 255); g = 255 - clamp(g, 0, 255); b = 255 - clamp(b, 0, 255); }
    }
    d[i] = r; d[i + 1] = g; d[i + 2] = b;
  }
  // 선명하게: 밝기만 흐린 사본과의 차이를 더합니다(언샤프 마스크). 반지름은 그림 크기에 비례.
  if (s.sharpen > 0) {
    const L = new Float32Array(n);
    for (let p = 0, i = 0; p < n; p++, i += 4) L[p] = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
    const B = boxBlur(L, w, h, Math.max(1, Math.round(Math.max(w, h) / 1000)), 2), amt = s.sharpen / 100 * 1.8;
    for (let p = 0, i = 0; p < n; p++, i += 4) { const k = (L[p] - B[p]) * amt; d[i] += k; d[i + 1] += k; d[i + 2] += k; }
  }
  return d;
}

/** 보정한 새 캔버스 */
export function adjustCanvas(src, s) {
  const out = cloneCanvas(src);
  if (isNeutral({ ...DEFAULTS, ...s })) return out;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, out.width, out.height);
  adjustPixels(img.data, out.width, out.height, s);
  ctx.putImageData(img, 0, 0);
  return out;
}

async function open(files, api) {
  const items = [], kept = api.kept(files);
  let raw = kept?.raw ?? {ev:0,wb:'camera',half:false};
  const load = async (f, options = raw) => {
    let it;
    if(isRaw(f)) {
      try{
        const prev=await fileToCanvas(f,{maxSide:1200,raw:{...options,preview:true}});
        it={file:f,prev,W:prev._orig.width,H:prev._orig.height,large:prev._large || f.size>100*1024**2};
      }catch(e){
        if(options!==raw || !f.size)throw e;
        const {embeddedPreview}=await import('./_camera-preview.js');
        const copy=await embeddedPreview(f);
        if(!copy || !await confirmBox(english?'Open embedded JPEG?':'내장 JPEG로 열까요?',
          f.name+(english?' · RAW decoding failed. Only the camera preview will be editable. Its size and quality can differ.':' · RAW 현상에 실패했어요. 카메라 미리보기만 보정할 수 있고 해상도와 화질이 달라질 수 있어요.'),
          english?'Open JPEG':'JPEG로 열기'))throw e;
        it=await loadItem(copy);it.cameraPreview=true;
      }
    }else it=await loadItem(f);
    it.small=fitCanvas(it.prev,1000);
    return it;
  };
  for (const f of files) items.push(await load(f));
  let cur = Math.max(0, files.indexOf(kept?.current)), holding = false;

  const view = newCanvas(1, 1);
  const wrap = h('div', { class: 'ix-wrap checker' }, view);
  const fit = autoFit(wrap, view);

  const pm = v => (v > 0 ? '+' : '') + v;
  const rng = (id, label, min = -100) => ({ id, type: 'range', label, min, max: 100, step: 1, default: 0, fmt: pm });
  const form = optionsForm([
    rng('brightness', uiText('밝기')), rng('contrast', uiText('대비')), rng('saturation', uiText('채도')), rng('warmth', uiText('따뜻함 (색온도)')),
    rng('sharpen', uiText('선명하게'), 0), rng('shadows', uiText('어두운 부분 살리기'), 0),
    { id: 'gray', type: 'check', label: uiText('흑백'), default: false },
    { id: 'sepia', type: 'check', label: uiText('세피아 (옛 사진 느낌)'), default: false },
    { id: 'invert', type: 'check', label: uiText('색 반전'), default: false },
    { type: 'heading', label: uiText('저장') },
    ...FORMAT_FIELDS,
  ], kept, (v, id) => { if (id !== 'format' && id !== 'quality') render(); });

  let auto = !!kept?.auto;
  const settings = () => ({ ...form.values, auto });
  const draw = () => {
    const it = items[cur], c = holding ? it.small : adjustCanvas(it.small, settings());
    view.width = c.width; view.height = c.height;
    view.getContext('2d').drawImage(c, 0, 0);
    fit();
  };
  const render = debounce(draw, 60);

  const depth=h('button',{class:'btn btn-block raw-tiff',type:'button',async onclick(){
    const item=items[cur];
    if(!isRaw(item.file)||!develop.disabled)return;
    const estimate=Math.ceil(item.W*item.H*6/1000000);
    if(!await confirmBox(english?'Export 16-bit TIFF?':'16비트 TIFF로 저장할까요?',
      item.file.name+' · '+estimate+' MB · '+(english?'Uses RAW exposure, white balance and size only. The later color filters are excluded.':'RAW 노출·화이트 밸런스·크기만 반영해요. 아래의 일반 색상 보정은 제외돼요.'),english?'Export':'저장'))return;
    try{
      const output=await api.busy(async()=>{
        const {workerTask}=await import('../core/task.js');
        const {blob,width,height}=await workerTask(new URL('../core/raw-worker.js',import.meta.url),{file:item.file,raw,highDepth:true},api.ctx);
        return {name:baseName(item.file.name)+'-16bit.tiff',blob,note:width+'×'+height+' · 16-bit RGB'};
      },english?'Developing 16-bit TIFF…':'16비트 TIFF로 현상 중…');
      api.result([output],{inputs:[item.file]});
    }catch(e){toast(describeError(e),'error',6000);}
  }},english?'Current RAW → 16-bit TIFF':'현재 RAW → 16비트 TIFF');
  const rawForm = optionsForm([
    {type:'heading',label:english?'Develop RAW':'RAW 현상'},
    {type:'seg',id:'wb',default:'camera',label:english?'White balance':'화이트 밸런스',
      choices:[['camera',english?'As shot':'카메라 설정'],['auto',english?'Auto':'자동']]},
    {type:'range',id:'ev',label:english?'Exposure':'노출',min:-3,max:3,step:.25,default:0,unit:' EV'},
    {type:'check',id:'half',default:false,label:english?'Half width and height':'가로·세로 절반 크기',hint:english?'Required for very large files (up to 200 MB / 160 MP input).':'큰 파일은 이 설정이 필요해요. 최대 200MB · 1억 6천만 화소까지 시도할 수 있어요.'},
  ],raw,()=>{ develop.disabled = false; runBtn.disabled = depth.disabled = true; });
  const develop = h('button',{class:'btn btn-block',type:'button',disabled:true,async onclick(){
    const next={...rawForm.values};
    if(!next.half && items.some(it=>it.large))return toast(english?'Enable half size for large RAW images.':'큰 RAW 파일은 절반 크기를 선택해 주세요.','warn');
    try {
      const updated=await api.busy(async progress=>{
        const list=[];
        for(const [i,it] of items.entries()){
          progress(i/items.length,it.file.name);
          list.push(isRaw(it.file) ? await load(it.file,next) : it);
        }
        return list;
      },english?'Developing RAW…':'RAW 현상 중…');
      items.splice(0,items.length,...updated);
      raw=next;
      develop.disabled=true; runBtn.disabled=false;
      show();
    } catch(e){toast(describeError(e),'error',6000);}
  }},english?'Apply RAW settings':'현상 설정 적용');
  const rawPanel=h('div',{class:'panel'},rawForm.el,develop,depth,h('p',{class:'note'},english
    ? 'Applies to RAW files only. Original format saves an 8-bit JPG. Camera and compression support varies.'
    : 'RAW에만 적용해요. 원래 형식을 선택하면 8비트 JPG로 저장해요. 카메라 기종과 압축 방식에 따라 열리지 않을 수 있어요.'));
  const autoBtn = h('button', { type: 'button', class: 'btn btn-sm' + (auto ? ' on' : ''), onclick: () => { auto = !auto; autoBtn.classList.toggle('on', auto); draw(); } }, icon('spark'), uiText('자동 보정'));
  const resetBtn = h('button', {
    type: 'button', class: 'btn btn-sm',
    onclick: () => {
      auto = false; autoBtn.classList.remove('on');
      for (const k of Object.keys(DEFAULTS)) if (k !== 'auto') form.set(k, DEFAULTS[k]);
      if (!rawPanel.hidden) {
        rawForm.set('ev',0); rawForm.set('wb','camera');
        rawForm.set('half',items.some(it=>it.large));
        develop.disabled = !raw.ev && raw.wb === 'camera' && raw.half===rawForm.values.half;
        depth.disabled=!develop.disabled;
        runBtn.disabled = !develop.disabled;
        if (!develop.disabled) develop.click();
      }
      draw();
    },
  }, icon('undo'), uiText('처음으로'));
  const hold = holdButton(uiText('원본과 비교'), () => { holding = true; draw(); }, () => { holding = false; draw(); });

  const strip = thumbStrip({
    items, current: () => cur,
    onPick: i => { cur = i; show(); },
    onRemove: i => { items.splice(i, 1); cur = Math.min(cur, items.length - 1); show(); },
    onAdd: add,
  });
  function show() {
    draw(); strip.render();
    rawPanel.hidden = !items.some(it=>isRaw(it.file));
    if(!raw.half && items.some(it=>it.large) && develop.disabled) {
      rawForm.set('half',true); develop.disabled=false;
    }
    depth.hidden=!isRaw(items[cur].file);
    depth.disabled=!develop.disabled;
    runBtn.disabled = !rawPanel.hidden && !develop.disabled;
    multiNote.hidden = items.length < 2;
    runBtn.lastChild.textContent = items.length > 1 ? uiText`모두 저장 (${items.length}장)` : uiText('저장');
  }
  async function add(fs) {
    try { for (const f of fs) items.push(await load(f)); }
    catch (e) { toast(describeError(e), 'error', 6000); }
    show();
  }

  async function run() {
    const s = settings();
    try {
      const outputs = await api.busy(async progress => {
        const outs = [];
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          progress(i / items.length, items.length > 1 ? uiText`${i + 1} / ${items.length}장 보정하는 중` : uiText('보정하는 중'));
          await tick();
          const full = await fileToCanvas(it.file,{raw});
          const out = adjustCanvas(full, s);
          const fmt = pickFmt(s.format, it.file, s.format === 'orig' && hasAlpha(out));
          outs.push({ name: uiText`${baseName(it.file.name)}_보정.${fmt}`, blob: await encode(out, fmt, s.quality / 100), note: `${out.width}×${out.height}px`+(it.cameraPreview?(english?' · Embedded JPEG':' · 내장 JPEG'):'') });
          full.width = full.height = out.width = out.height = 0;
        }
        return outs;
      }, uiText('보정하고 있어요…'));
      api.result(outputs, { inputs: items.map(i => i.file) });
    } catch (e) { console.error(e); toast(describeError(e), 'error', 6000); }
  }

  const multiNote = h('p', { class: 'note' }, uiText('같은 보정을 모든 사진에 적용합니다. ‘자동 보정’은 사진마다 따로 계산합니다.'));
  const runBtn = h('button', { class: 'btn btn-primary btn-lg btn-block', onclick: run }, icon('download'), uiText('저장'));
  const main = h('div', { class: 'work-main' },
    h('div', { class: 'panel ix-pane' }, h('div', { class: 'ix-bar' }, autoBtn, resetBtn, h('span', { class: 'spacer' }), hold), wrap, strip.el));
  const side = h('aside', { class: 'work-side ix-side' }, rawPanel,
    h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, uiText('보정')), form.el, multiNote, runBtn,
      h('button', { class: 'btn btn-block ix-again', onclick: api.reset }, uiText('다른 이미지'))));
  const el = h('div', { class: 'work' }, main, side);
  show();
  return { el, add, shown: fit, destroy: () => fit.stop(), files: () => items.map(it => it.file),
    current: () => items[cur].file, settings: () => ({ ...settings(), raw, current: items[cur].file }) };
}

export default {
  help: [
    uiText('사진을 넣습니다(여러 장이면 같은 보정을 모두에 적용).'),
    uiText('‘자동 보정’을 눌러 보거나, 오른쪽 막대를 움직여 밝기·대비·색을 맞춥니다.'),
    uiText('‘원본과 비교’를 누르고 있으면 보정 전 모습이 보입니다. 마음에 들면 ‘저장’을 누릅니다.'),
  ],
  mount(root, ctx) {
    imageShell(root, ctx, { multiple: true, open, title: uiText('보정할 사진을 골라 주세요'), hint: english ? 'Photos and camera RAW · DNG, ARW, NEF, CR2, CR3, RAF and more' : '일반 사진과 카메라 RAW · DNG, ARW, NEF, CR2, CR3, RAF 등' });
  },
};
