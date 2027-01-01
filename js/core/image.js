import { english, localize, uiText } from '../lang.js';
// 이미지 공통 기능: 읽기(HEIC·SVG 포함) · 크기 바꾸기 · 저장 · 목표 용량 맞추기
import { lib } from './libs.js';
import { isRaw, extraImages, extOf, UserError, MIME } from './files.js';
import { canvasBlob } from './pdf.js';

export { canvasBlob };

async function convertRaster(file, from, to, quality = 0.9, ctx) {
  const { workerTask } = await import('./task.js');
  const { bytes } = await workerTask(new URL('./raster-worker.js', import.meta.url),
    { file, from, to, quality: Math.round(quality * 100) }, ctx);
  return new Blob([bytes], { type: MIME[to] || 'application/octet-stream' });
}

// Also used to predict export dimensions without decoding a full-size second copy.
export function rasterSize(w, h, maxSide) {
  let k = maxSide ? Math.min(1, maxSide / Math.max(w,h)) : 1;
  if (w * k * h * k > 6e7) k = Math.sqrt(6e7 / (w * h));
  return { width:Math.max(1, Math.round(w*k)), height:Math.max(1, Math.round(h*k)) };
}

export function newCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

const isHeic = f => /hei[cf]/i.test(f.type || '') || /^hei[cf]$/.test(extOf(f.name));
const isSvg = f => /svg/i.test(f.type || '') || extOf(f.name) === 'svg';

function loadImg(url) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new UserError(uiText('이미지를 열 수 없습니다. 지원하지 않는 형식이거나 손상된 파일입니다.')));
    img.src = url;
  });
}

/**
 * 이미지 파일을 캔버스로 읽습니다. 사진의 회전 정보(EXIF)는 자동으로 반영됩니다.
 * maxSide: 긴 변이 이보다 크면 줄여서 읽습니다.  svgScale: SVG를 몇 배로 그릴지.  task: 작업자를 멈출 때(workerTask의 ctx).
 */
export async function fileToCanvas(file, { maxSide, svgScale = 2, raw, task } = {}) {
  let src = file, w, h, drawable;
  const kind = extOf(file.name).replace(/^tif$/, 'tiff');
  if (isRaw(file)) {
    const preview=!!raw?.preview;
    if (file.size > ((preview||raw?.half)?200:100) * 1024 ** 2) throw new UserError(english ? localize('RAW limit is 100 MB, or 200 MB at half size in Light & color.') : 'RAW는 100MB까지, 밝기·색 보정의 절반 크기는 200MB까지 열 수 있어요.');
    const { workerTask } = await import('./task.js');
    const {width,height,pixels,orig,large} = await workerTask(new URL('./raw-worker.js', import.meta.url),{file,raw,preview},task);
    const canvas = newCanvas(width,height);
    canvas.getContext('2d').putImageData(new ImageData(pixels,width,height),0,0);
    if (maxSide && Math.max(width,height)>maxSide) {
      drawable=canvas; w=width; h=height;
      const small=finish();
      small._orig=orig; small._large=large;
      canvas.width=canvas.height=0;
      return small;
    }
    canvas._orig=orig; canvas._large=large;
    return canvas;
  }
  if (extraImages.includes(kind) && !['gif', 'bmp', 'avif'].includes(kind)) {
    src = await convertRaster(file, kind, 'png', undefined, task);
  }
  if (isHeic(file)) {
    const heicTo = await lib.heic();
    // Some apps give a JPG this name. The browser reads those below.
    drawable = await heicTo({ blob: file, type: 'bitmap' }).catch(() => null);
  }
  if (isSvg(file)) {
    const url = URL.createObjectURL(new Blob([await file.arrayBuffer()], { type: 'image/svg+xml' }));
    try {
      const img = await loadImg(url);
      w = (img.naturalWidth || 300) * svgScale; h = (img.naturalHeight || 150) * svgScale;
      drawable = img;
      return finish();
    } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  try {
    drawable ||= await createImageBitmap(src, { imageOrientation: 'from-image' });
  } catch {
    if (kind === 'avif') src = await convertRaster(file, kind, 'png', undefined, task);
    const url = URL.createObjectURL(src);
    try { drawable = await loadImg(url); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  w = drawable.width || drawable.naturalWidth; h = drawable.height || drawable.naturalHeight;
  return finish();

  function finish() {
    const size = rasterSize(w,h,maxSide);
    const c = newCanvas(size.width, size.height);
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(drawable, 0, 0, c.width, c.height);
    if (drawable.close) drawable.close();
    c._orig = { width: Math.round(w), height: Math.round(h) };   // 줄이기 전의 원래 크기
    return c;
  }
}

/** 캔버스를 새 크기로(부드럽게) 줄이거나 늘립니다. */
export function scaleCanvas(src, w, h) {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  let cur = src;
  // 절반씩 여러 번 줄이면 한 번에 줄이는 것보다 깨끗합니다.
  while (cur.width / 2 > w && cur.height / 2 > h) {
    const half = newCanvas(cur.width / 2, cur.height / 2);
    const hc = half.getContext('2d');
    hc.imageSmoothingQuality = 'high';
    hc.drawImage(cur, 0, 0, half.width, half.height);
    cur = half;
  }
  const out = newCanvas(w, h);
  const ctx = out.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(cur, 0, 0, w, h);
  return out;
}

/** 90° 단위 회전(시계 방향). 0이면 원본을 그대로 돌려줍니다. */
export function rotateCanvas(src, deg) {
  deg = ((deg % 360) + 360) % 360;
  if (!deg) return src;
  const swap = deg === 90 || deg === 270;
  const c = newCanvas(swap ? src.height : src.width, swap ? src.width : src.height);
  const ctx = c.getContext('2d');
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate(deg * Math.PI / 180);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

/** 긴 변이 maxSide 를 넘으면 줄입니다(넘지 않으면 그대로). */
export function fitCanvas(src, maxSide) {
  const m = Math.max(src.width, src.height);
  return !maxSide || m <= maxSide ? src : scaleCanvas(src, src.width * maxSide / m, src.height * maxSide / m);
}

/** 투명한 부분을 색으로 채운 새 캔버스(JPG 저장용). */
export function flatten(src, bg = '#ffffff') {
  const c = newCanvas(src.width, src.height);
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(src, 0, 0);
  return c;
}

/** 투명한 화소가 있는지 */
export function hasAlpha(canvas) {
  const s = scaleCanvas(canvas, Math.min(canvas.width, 200), Math.min(canvas.height, 200));
  const d = s.getContext('2d').getImageData(0, 0, s.width, s.height).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
}

/** 'jpg' | 'png' | 'webp' → MIME */
export const mimeOf = fmt => MIME[fmt === 'jpeg' ? 'jpg' : fmt] || 'image/png';

// 투명한 부분을 담지 못하는 형식
const opaque = new Set(['jpg', 'jpeg', 'ppm', 'pbm', 'pcx', 'hdr']);

/** 캔버스를 형식에 맞게 저장합니다. JPG처럼 투명을 담지 못하는 형식은 흰색으로 채웁니다. quality 0~1 */
export async function encode(canvas, fmt = 'png', quality = 0.9, bg = '#ffffff', task) {
  const c = opaque.has(fmt) ? flatten(canvas, bg) : canvas;
  if (extraImages.includes(fmt)) {
    const input = fmt === 'ico' ? fitCanvas(c, 256) : c;
    return convertRaster(await canvasBlob(input, 'image/png'), 'png', fmt, quality, task);
  }
  const type = mimeOf(fmt);
  const blob = await canvasBlob(c, type, quality);
  if (blob.type !== type) throw new UserError(uiText`이 브라우저는 ${fmt.toUpperCase()} 저장을 지원하지 않습니다. 다른 형식을 골라 주세요.`);
  return blob;
}

/**
 * 목표 용량(maxBytes) 이하가 되도록 화질과 크기를 줄여 저장합니다.
 * → { blob, quality, width, height, reached }
 */
export async function encodeUnder(canvas, { fmt = 'jpg', maxBytes, minQuality = 0.4, bg = '#ffffff' }) {
  let cur = canvas, best = null;
  for (let round = 0; round < 8; round++) {
    let lo = minQuality, hi = 0.95;
    let blob = await encode(cur, fmt, hi, bg);
    if (blob.size <= maxBytes) return { blob, quality: hi, width: cur.width, height: cur.height, reached: true };
    if (fmt !== 'png') {
      const low = await encode(cur, fmt, lo, bg);
      best = { blob: low, quality: lo, width: cur.width, height: cur.height };
      if (low.size <= maxBytes) {
        for (let i = 0; i < 6; i++) {
          const mid = (lo + hi) / 2;
          blob = await encode(cur, fmt, mid, bg);
          if (blob.size <= maxBytes) { best = { blob, quality: mid, width: cur.width, height: cur.height }; lo = mid; } else hi = mid;
        }
        return { ...best, reached: true };
      }
      blob = low;
    } else best = { blob, quality: 1, width: cur.width, height: cur.height };
    // 화질만으로 안 되면 크기를 줄입니다(용량은 대략 넓이에 비례).
    const k = Math.max(0.5, Math.min(0.9, Math.sqrt(maxBytes / blob.size) * 0.95));
    if (cur.width * k < 16 || cur.height * k < 16) break;
    cur = scaleCanvas(cur, cur.width * k, cur.height * k);
  }
  return { ...best, reached: false };
}

/** 캔버스의 화소 전체에 함수를 적용합니다. fn(data: Uint8ClampedArray) */
export function mapPixels(canvas, fn) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  fn(img.data, img.width, img.height);
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** 자주 쓰는 색 변환 */
export const PIXEL = {
  gray(d) { for (let i = 0; i < d.length; i += 4) { const v = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114; d[i] = d[i + 1] = d[i + 2] = v; } },
  invert(d) { for (let i = 0; i < d.length; i += 4) { d[i] = 255 - d[i]; d[i + 1] = 255 - d[i + 1]; d[i + 2] = 255 - d[i + 2]; } },
  /** 흑백 2단계. t: 0~255 */
  threshold(d, t = 160) { for (let i = 0; i < d.length; i += 4) { const v = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114 >= t ? 255 : 0; d[i] = d[i + 1] = d[i + 2] = v; } },
};

/** 복사본 캔버스 */
export function cloneCanvas(src) {
  const c = newCanvas(src.width, src.height);
  c.getContext('2d').drawImage(src, 0, 0);
  return c;
}
