import { h, fill } from '../js/core/dom.js';

const labels = {
  ko: {
    sheet:'스프라이트 시트', icon:'단일 아이콘', directions:'방향 수', tile:'크기', columns:'열 수',
    elevation:'고도각', azimuth:'시작 각도', padding:'투명 여백', split:'프레임별 PNG를 ZIP으로 저장',
    preview:'투명 배경 미리보기', frames:'프레임', failed:'미리보기를 만들지 못했습니다.',
  },
  en: {
    sheet:'Sprite sheet', icon:'Single icon', directions:'Directions', tile:'Tile size', columns:'Columns',
    elevation:'Elevation', azimuth:'Start angle', padding:'Padding', split:'Save individual PNGs in a ZIP',
    preview:'Transparent preview', frames:'Frames', failed:'Could not create the preview.',
  },
  ja: {
    sheet:'スプライトシート', icon:'アイコン', directions:'方向数', tile:'サイズ', columns:'列数',
    elevation:'仰角', azimuth:'開始角度', padding:'透明な余白', split:'各フレームのPNGをZIPで保存',
    preview:'背景透過プレビュー', frames:'フレーム', failed:'プレビューを作成できませんでした。',
  },
  'zh-CN': {
    sheet:'精灵图集', icon:'单个图标', directions:'方向数', tile:'尺寸', columns:'列数',
    elevation:'仰角', azimuth:'起始角度', padding:'透明边距', split:'将各帧 PNG 打包为 ZIP',
    preview:'透明背景预览', frames:'帧数', failed:'无法生成预览。',
  },
  'zh-TW': {
    sheet:'精靈圖集', icon:'單一圖示', directions:'方向數', tile:'尺寸', columns:'欄數',
    elevation:'仰角', azimuth:'起始角度', padding:'透明邊距', split:'將每一幀的 PNG 打包為 ZIP',
    preview:'透明背景預覽', frames:'影格數', failed:'無法產生預覽。',
  },
};

// A single orthographic scale keeps the pivot and relative size stable. Fit
// the projected bounding box across *all* frames, including oblique angles.
function framing({ size, zUp }, count, start, elevation) {
  const w = size.x, h = zUp ? size.z : size.y, d = zUp ? size.y : size.z;
  const radians = Math.PI / 180, pitch = elevation * radians;
  const angles = Array.from({length:count}, (_, i) => (start + i * 360 / count) % 360);
  let span = Math.hypot(w,h,d) * 1e-6;
  for (const angle of angles) {
    const c = Math.abs(Math.cos(angle * radians)), s = Math.abs(Math.sin(angle * radians));
    span = Math.max(span, w*c + d*s, h*Math.cos(pitch) + (w*s + d*c)*Math.abs(Math.sin(pitch)));
  }
  return { angles, span:span || 1 };
}

function png(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(Error('png')), 'image/png');
  });
}

export function spritePanel({ info, name, render, button, locale, notify }) {
  const l = labels[locale] ?? labels.en;
  const canvas = h('canvas', { class:'mv-sp-sheet', 'aria-label':l.preview });
  const caption = h('output', { class:'mv-sp-caption' });
  const progress = h('span', { class:'mv-sp-progress', hidden:true });
  const preview = h('div', { class:'mv-sp-preview' },
    h('div', { class:'mv-sp-board' }, canvas, progress), caption);
  const directions = select('directions'), tile = select('tile'), columns = select('columns');
  const elevation = slider('elevation', -90, 90, 24);
  const azimuth = slider('azimuth', 0, 359, 0);
  const padding = slider('padding', 0, 85, 12);
  const split = h('input', { type:'checkbox', name:'split', onchange:updateCaption });
  const separate = h('label', { class:'mv-sp-split' }, split, l.split);
  let lastSheet = 8, timer, frame, disposed = false, saving = false;
  const sheet = button(l.sheet, 'grid', () => choose(lastSheet), l.sheet);
  const icon = button(l.icon, 'camera', () => choose(1), l.icon);
  const panel = h('div', { class:'mv-sp-controls' },
    h('div', { class:'mv-sp-mode' }, sheet, icon),
    h('div', { class:'mv-sp-grid' }, [directions,tile,columns].map(el => h('label', null, l[el.name], el))),
    [azimuth,elevation,padding].map(el =>
      h('label', { class:'mv-sp-range' }, l[el.name], el, h('span', { 'aria-hidden':'true' }))),
    separate);
  const element = h('div', { class:'mv-sprites' },
    h('div', { class:'mv-sp-layout' }, preview, panel));
  function select(name) {
    return h('select', { name, 'aria-label':l[name], onchange:configure });
  }
  function slider(name, min, max, value) {
    return h('input', { type:'range', name, min, max, value, 'aria-label':l[name], oninput:() => refresh(90) });
  }
  function options(el, choices, value, suffix = '') {
    fill(el, choices.map(n => h('option', { value:n, selected:n === value }, n + suffix)));
  }
  function choose(n) {
    if (+directions.value === n) return;
    directions.value = n;
    directions.dispatchEvent(new Event('change', { bubbles:true }));
  }
  function configure(event) {
    const n = +directions.value, single = n === 1;
    icon.setAttribute('aria-pressed', single);
    sheet.setAttribute('aria-pressed', !single);
    if (!single) lastSheet = n;
    separate.hidden = columns.parentElement.hidden = directions.parentElement.hidden = single;
    // Bound both dimensions of the output and cap the composite at 16 MP.
    const max = single ? 2048 : n > 16 ? 512 : 1024;
    const px = Math.min(max, +tile.value || 256);
    options(tile, [32,64,128,256,512,1024,2048].filter(v => v <= max), px, ' px');
    const limit = 4096 / px, low = Math.ceil(n / limit), high = Math.min(n, limit);
    const cols = event?.target === directions || !columns.value ? (n >= 32 ? 8 : n >= 8 ? 4 : 2) : +columns.value;
    options(columns, Array.from({length:high-low+1}, (_,i) => low + i), Math.min(high, Math.max(low,cols)));
    padding.max = Math.floor(px/3);
    refresh();
  }
  const asZip = () => +directions.value > 1 && split.checked;
  function updateCaption() {
    const count = +directions.value, cols = +columns.value, px = +tile.value;
    caption.textContent = (count > 1 ? l.frames + ' ' + count + '  ·  ' : '') + (asZip()
      ? px + ' × ' + px + ' px  ·  ZIP'
      : cols * px + ' × ' + Math.ceil(count / cols) * px + ' px  ·  PNG');
  }
  function layout(preview) {
    const count = +directions.value, cols = +columns.value, rows = Math.ceil(count / cols);
    const px = +tile.value;
    const side = preview ? Math.min(px, Math.floor(1100 / cols), Math.floor(600 / rows)) : px;
    const pad = Math.round(+padding.value * side / px);
    const pitch = +elevation.value;
    const { angles, span } = framing(info, count, +azimuth.value, pitch);
    const inner = side - 2*pad;
    // Leave half a pixel on either side for edge antialiasing. The padding
    // itself stays fully transparent because nothing is drawn into it.
    function draw(ctx, index, single = false) {
      const x = single ? 0 : index % cols, y = single ? 0 : Math.floor(index / cols);
      const image = render(angles[index], pitch, inner, inner, span * inner / (inner - 1));
      try { ctx.drawImage(image, side*x + pad, side*y + pad, inner, inner); }
      finally { image.width = image.height = 0; }
    }
    return { count, draw, width:cols*side, height:rows*side, side };
  }
  function stop() {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
  }
  // Draw progressively. Scrubbing the angle cancels the previous preview.
  function refresh(delay = 0) {
    for (const el of [azimuth,elevation,padding]) {
      const value = el.value + (el === padding ? ' px' : '°');
      el.setAttribute('aria-valuetext', value);
      el.nextElementSibling.textContent = value;
    }
    updateCaption();
    if (saving || disposed) return;
    stop();
    timer = setTimeout(() => {
      const job = layout(true);
      canvas.width = job.width;
      canvas.height = job.height;
      const ctx = canvas.getContext('2d');
      let i = 0;
      function next() {
        const start = performance.now();
        try {
          do { job.draw(ctx, i++); } while (i < job.count && performance.now() - start < 10);
          if (i < job.count) frame = requestAnimationFrame(next);
        } catch { notify(l.failed); }
      }
      frame = requestAnimationFrame(next);
    }, delay);
  }
  async function save() {
    if (saving || disposed) throw Error('cancelled');
    stop();
    saving = true;
    const job = layout(false), zip = asZip();
    const output = h('canvas', { width:zip ? job.side : job.width, height:zip ? job.side : job.height });
    const ctx = output.getContext('2d'), files = {};
    progress.hidden = job.count === 1;
    try {
      for (let i = 0; i < job.count; i++) {
        if (disposed) throw Error('cancelled');
        progress.textContent = (i + 1) + ' / ' + job.count;
        if (zip) ctx.clearRect(0,0,job.side,job.side);
        job.draw(ctx, i, zip);
        if (zip) {
          const blob = await png(output);
          files['frame-' + String(i + 1).padStart(2, '0') + '.png'] = new Uint8Array(await blob.arrayBuffer());
        } else if (i + 1 < job.count) await new Promise(resolve => setTimeout(resolve,0));
      }
      if (zip) {
        const { zipSync } = await import('./gltf-exporter.js');
        if (disposed) throw Error('cancelled');
        const blob = new Blob([zipSync(files, { level:0 })], { type:'application/zip' });
        return { blob, name:name + '-frames.zip' };
      }
      return { blob:await png(output), name:name + (job.count === 1 ? '-icon.png' : '-sprites.png') };
    } finally {
      output.width = output.height = 0;
      progress.hidden = true;
      saving = false;
      if (!disposed) refresh();
    }
  }
  function dispose() {
    disposed = true;
    stop();
    canvas.width = canvas.height = 0;
  }
  options(directions, [1,4,8,16,32], 8);
  configure();
  return { element, save, dispose, submitText:() => asZip() ? 'ZIP' : 'PNG' };
}
