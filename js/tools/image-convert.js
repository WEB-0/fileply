import { english, uiText, localize } from '../lang.js';
// 이미지 형식 바꾸기 — HEIC·WEBP·PNG·JPG·GIF·BMP·SVG·AVIF → JPG / PNG / WEBP
import { imageFormats, ACCEPT, baseName, extOf, fmtBytes, tick } from '../core/files.js';
import { fileToCanvas, fitCanvas, encode } from '../core/image.js';
import { free } from './_im-util.js';

export default {
  accept: ACCEPT.image,
  multiple: true,
  sortable: false,
  dropTitle: uiText('형식을 바꿀 이미지를 골라 주세요'),
  dropHint: 'HEIC · JPG · PNG · SVG · TIFF · PSD · AVIF · JXL · ICO · WebP …',
  note: english ? localize('GIF and WebP preserve animation between them. For separate layers use PSD layers. Other conversions export one still image.') :
    'GIF와 WebP 사이에는 움직임을 유지합니다. 레이어별 저장은 PSD 레이어 추출을 이용하세요. 나머지는 정지 이미지 한 장으로 저장합니다.',
  action: uiText('형식 바꾸기'),
  help: [
    uiText('이미지를 넣습니다(여러 장 가능). 아이폰 사진(HEIC)도 그대로 넣으면 됩니다.'),
    uiText('바꿀 형식을 고릅니다. 사진은 JPG, 투명한 배경을 살리려면 PNG가 알맞습니다.'),
    uiText('결과를 하나씩 또는 ZIP으로 받습니다.'),
  ],
  options: [
    { id: 'format', type: 'select', label: uiText('바꿀 형식'), default: 'jpg', choices: imageFormats.map(id => [id, id.toUpperCase()]) },
    { id: 'quality', type: 'range', label: uiText('화질'), min: 10, max: 100, step: 5, default: 90, unit: '%', showIf: o => ['webp', 'jpg', 'avif', 'jxl', 'jp2'].includes(o.format) },
    { id: 'bg', type: 'color', label: uiText('투명한 부분을 채울 색'), default: '#ffffff', swatches: ['#ffffff', '#000000', '#f3f6fa', '#fff7e6'], showIf: o => o.format === 'jpg', hint: uiText('JPG는 투명한 배경을 담지 못해서 이 색으로 채웁니다.') },
    { id: 'svgScale', type: 'seg', label: uiText('SVG 크기 배율'), default: 2, choices: [[1, '1×'], [2, '2×'], [4, '4×']], hint: uiText('SVG(벡터 그림)를 넣었을 때만 쓰입니다. 숫자가 클수록 크고 선명하게 바뀝니다.') },
    { id: 'max', type: 'select', label: uiText('긴 변 줄이기'), default: 0, choices: [[0, uiText('원래 크기 그대로')], [3000, uiText('3000px 이하로')], [2000, uiText('2000px 이하로')], [1280, uiText('1280px 이하로')]] },
  ],
  async run({ files, opts, progress, ctx }) {
    const fmt = opts.format;
    const out = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      progress(i / files.length, uiText`${i + 1} / ${files.length}장 바꾸는 중`);
      const ext = extOf(f.name);
      if (ext === 'psd' && fmt === 'psd' && !opts.max) {
        out.push({name:baseName(f.name)+'-original.psd',blob:f});
        continue;
      }
      if (['gif','webp'].includes(ext) && ['gif','webp'].includes(fmt)) {
        const {workerTask}=await import('../core/task.js');
        const {bytes,count}=await workerTask(new URL('../core/raster-worker.js',import.meta.url),
          {file:f,from:ext,to:fmt,quality:opts.quality,animation:true,max:opts.max},ctx);
        out.push({name:baseName(f.name)+'-frames.'+fmt,blob:new Blob([bytes],{type:'image/'+fmt}),note:count+(english?' frames':' 프레임')});
        continue;
      }
      const src = await fileToCanvas(f, { svgScale: +opts.svgScale || 2, task: ctx });
      const canvas = fitCanvas(src, +opts.max);
      progress((i + 0.3) / files.length);
      const blob = await encode(canvas, fmt, opts.quality / 100, opts.bg, ctx);
      const from = (extOf(f.name) || uiText('이미지')).toUpperCase();
      const same = extOf(f.name).replace('jpeg', 'jpg') === fmt;
      out.push({
        name: baseName(f.name) + (same ? uiText('_변환') : '') + '.' + fmt,
        blob,
        note: `${from} → ${fmt.toUpperCase()} · ${canvas.width}×${canvas.height} · ${fmtBytes(f.size)} → ${fmtBytes(blob.size)}`,
      });
      free(src, canvas);
      await tick();
    }
    return out;
  },
};
