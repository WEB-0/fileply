import { t } from './_studio.js';
import { ACCEPT, baseName, UserError } from '../core/files.js';
import { fileToCanvas, newCanvas, encode } from '../core/image.js';

export function drawFit(g, source, x, y, w, h, cover = true, offset = 0.5) {
  const sw = source.videoWidth || source.width,
    sh = source.videoHeight || source.height;
  const scale = (cover ? Math.max : Math.min)(w / sw, h / sh);
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.drawImage(source, x + (w - sw * scale) / 2, y + (h - sh * scale) * offset, sw * scale, sh * scale);
  g.restore();
}
async function preview({ files: [file], opts: o }) {
  const sign = o.mode === 'sign',
    src = await fileToCanvas(file, { maxSide: 3600 });
  const [w, h] = o.preset === 'custom' ? [o.width, o.height] : o.preset.split('x').map(Number);
  if (![w, h].every((n) => Number.isInteger(n) && n >= 30 && n <= 4000))
    throw new UserError(t('각 변은 30~4000px입니다.', 'Use 30 to 4000 pixels per side.'));
  const c = newCanvas(w, h),
    g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  if (sign) {
    const x = src.getContext('2d'),
      im = x.getImageData(0, 0, src.width, src.height),
      d = im.data;
    let l = src.width,
      r = -1,
      top = src.height,
      b = -1;
    for (let i = 0; i < d.length; i += 4) {
      const light = ((0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) * d[i + 3]) / 255 + 255 - d[i + 3];
      if (light >= o.threshold) d[i + 3] = 0;
      else {
        const u = (i / 4) % src.width,
          v = Math.floor(i / 4 / src.width);
        l = Math.min(l, u);
        r = Math.max(r, u);
        top = Math.min(top, v);
        b = Math.max(b, v);
        d[i] = d[i + 1] = d[i + 2] = 0;
        d[i + 3] = 255;
      }
    }
    if (r < l)
      throw new UserError(
        t('글씨를 찾지 못했습니다. 밝기 기준을 높여 보세요.', 'No strokes found. Increase the threshold.'),
      );
    const cut = newCanvas(r - l + 1, b - top + 1);
    cut.getContext('2d').putImageData(im, -l, -top);
    drawFit(g, cut, w * 0.05, h * 0.05, w * 0.9, h * 0.9, false);
  } else {
    const labels = [o.name, o.date].filter(Boolean),
      line = Math.round(Math.min(h * 0.095, w * 0.105));
    drawFit(g, src, 0, 0, w, h - labels.length * line, true, o.offset / 100);
    g.font = '600 ' + Math.round(line * 0.7) + 'px sans-serif';
    g.fillStyle = '#191919';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    labels.forEach((s, i) => g.fillText(s, w / 2, h - line * (labels.length - i - 0.5), w * 0.94));
  }
  return c;
}
const photo = (o) => o.mode === 'photo';
export default {
  accept: ACCEPT.image,
  dropHint: 'JPG · PNG · HEIC · WebP',
  help: [
    t(
      '제출처의 픽셀 크기와 용량 상한을 확인하세요.',
      'Check required dimensions and file size with the recipient.',
    ),
    t('서명은 흰 바탕에 검은 획만 남깁니다.', 'Signature mode isolates dark strokes on white.'),
  ],
  options: [
    {
      id: 'mode',
      type: 'seg',
      label: t('종류', 'Mode'),
      choices: [
        ['photo', t('증명사진', 'ID photo')],
        ['sign', t('서명', 'Signature')],
      ],
    },
    {
      id: 'preset',
      type: 'select',
      label: t('크기 (px)', 'Dimensions (px)'),
      choices: [
        ['200x230', '200 × 230'],
        ['140x60', '140 × 60'],
        ['350x350', '350 × 350'],
        ['413x531', '413 × 531'],
        ['custom', t('직접 지정', 'Custom')],
      ],
    },
    ...['width', 'height'].map((id, i) => ({
      id,
      type: 'number',
      label: i ? t('높이', 'Height') : t('너비', 'Width'),
      default: i ? 450 : 350,
      min: 30,
      max: 4000,
      showIf: (o) => o.preset === 'custom',
    })),
    { id: 'name', label: t('이름 (선택)', 'Name (optional)'), type: 'text', showIf: photo },
    { id: 'date', type: 'text', label: t('촬영일 (선택)', 'Photo date (optional)'), showIf: photo },
    {
      id: 'offset',
      label: t('세로 위치', 'Vertical offset'),
      type: 'range',
      min: 0,
      max: 100,
      default: 50,
      showIf: photo,
    },
    {
      id: 'threshold',
      label: t('밝기 기준', 'Threshold'),
      type: 'range',
      min: 20,
      max: 250,
      default: 145,
      showIf: (o) => !photo(o),
    },
    { id: 'limit', type: 'number', label: t('용량 상한 (KB)', 'Size limit (KB)'), default: 50, min: 1, max: 5000 },
  ],
  preview,
  action: t('제출용 JPG 만들기', 'Export JPEG'),
  async run(args) {
    const c = await preview(args),
      max = args.opts.limit * 1024;
    let lo = 0,
      hi = 1,
      blob;
    for (let i = 0; i < 9; i++) {
      const q = (lo + hi) / 2,
        b = await encode(c, 'jpg', q);
      if (b.size <= max) {
        blob = b;
        lo = q;
      } else hi = q;
    }
    if (!blob)
      throw new UserError(
        t(
          '이 크기에서 용량을 맞출 수 없습니다. 픽셀 크기를 줄여 보세요.',
          'Cannot fit this limit at the chosen dimensions.',
        ),
      );
    return {
      name: baseName(args.files[0].name) + '-form.jpg',
      blob,
      note: c.width + ' × ' + c.height + ' · ' + (blob.size / 1024).toFixed(1) + ' KB',
    };
  },
};
