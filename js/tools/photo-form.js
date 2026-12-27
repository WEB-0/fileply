import { t, h } from './_studio.js';
import { profiles, selectedProfile, density } from '../core/photo-specs.js';
import { ACCEPT, baseName, UserError } from '../core/files.js';
import { fileToCanvas, newCanvas, encode } from '../core/image.js';

export function drawFit(g, source, x, y, w, h, cover = true, offset = 0.5, horizontal = 0.5, zoom = 1) {
  const sw = source.videoWidth || source.width,
    sh = source.videoHeight || source.height;
  const scale = (cover ? Math.max : Math.min)(w / sw, h / sh) * zoom;
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.drawImage(source, x + (w - sw * scale) * horizontal, y + (h - sh * scale) * offset, sw * scale, sh * scale);
  g.restore();
}
async function preview({ files: [file], opts: o }) {
  const sign = o.mode === 'sign',
    src = await fileToCanvas(file, { maxSide: 3600 });
  const profile = selectedProfile(o);
  const [w, h] = profile ? [profile.width, profile.height]
    : o.preset === 'custom' ? [o.width, o.height] : o.preset.split('x').map(Number);
  const zoom = profile ? (o.zoom || 100) / 100 : 1;
  if (profile && (src._orig.width < w * zoom || src._orig.height < h * zoom))
    throw new UserError(t('이 비율로 자르기에는 원본이 작습니다. 확대를 줄이거나 큰 사진을 선택하세요.',
      'Too few source pixels. Reduce zoom or choose a larger photo.'));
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
    const labels = profile ? [] : [o.name, o.date].filter(Boolean),
      line = Math.round(Math.min(h * 0.095, w * 0.105));
    drawFit(g, src, 0, 0, w, h - labels.length * line, true, (o.offset ?? 50) / 100, profile ? (o.horizontal ?? 50) / 100 : 0.5, zoom);
    g.font = '600 ' + Math.round(line * 0.7) + 'px sans-serif';
    g.fillStyle = '#191919';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    labels.forEach((s, i) => g.fillText(s, w / 2, h - line * (labels.length - i - 0.5), w * 0.94));
  }
  return c;
}
const photo = (o) => o.mode === 'photo';
const manualPhoto = o => photo(o) && !selectedProfile(o);
const profileNotes = () => profiles.map(p => ({
  type: 'note', showIf: o => selectedProfile(o) === p,
  label: h('span', null,
    h('strong', null, [p.width + ' × ' + p.height + ' px', 'JPG',
      p.kb ? p.kb + t('KB 이하', ' KB max') : t('용량 직접 설정', 'Choose size limit'),
      p.dpi && p.dpi + ' DPI'].filter(Boolean).join(' · ')),
    h('br'),
    t('얼굴 위치와 배경은 직접 확인하세요. 시험별 공고가 우선입니다. ',
      'Check the face, background and any exam-specific rules. '),
    h('a', { href: p.url, target: '_blank', rel: 'noopener noreferrer', style: { textDecoration: 'underline' } },
      t('기관 안내 ↗', 'Official guide (Korean) ↗'))),
}));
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
  options: () => [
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
      id: 'destination', type: 'select', label: t('제출처', 'Application'), showIf: photo,
      choices: [['manual', t('직접 설정', 'Manual')], ...profiles.map(p => [p.id, t(p.ko, p.en)])],
    },
    ...profileNotes(),
    {
      id: 'preset', showIf: o => !selectedProfile(o),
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
      showIf: (o) => !selectedProfile(o) && o.preset === 'custom',
    })),
    { id: 'name', label: t('이름 (선택)', 'Name (optional)'), type: 'text', showIf: manualPhoto },
    { id: 'date', type: 'text', label: t('촬영일 (선택)', 'Photo date (optional)'), showIf: manualPhoto },
    { id: 'zoom', type: 'range', label: t('확대', 'Zoom'), min: 100, max: 200, default: 100, unit: '%', showIf: selectedProfile },
    { id: 'horizontal', type: 'range', label: t('가로 위치', 'Horizontal offset'), min: 0, max: 100, default: 50, showIf: selectedProfile },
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
    { id: 'limit', type: 'number', label: t('용량 상한 (KB)', 'Size limit (KB)'), default: 50, min: 1, max: 5000, showIf: o => !selectedProfile(o)?.kb },
  ],
  preview,
  action: t('제출용 JPG 만들기', 'Export JPEG'),
  async run(args) {
    const profile = selectedProfile(args.opts);
    const limit = profile?.kb ?? args.opts.limit;
    if (!Number.isInteger(limit) || limit < 1 || limit > 5000)
      throw new UserError(t('용량은 1~5000KB 사이 정수로 입력하세요.', 'Enter a whole number from 1 to 5000 KB.'));
    const c = await preview(args);
    const max = limit * (profile ? 1000 : 1024);
    let lo = 0,
      hi = 1,
      blob;
    for (let i = 0; i < 9; i++) {
      const q = (lo + hi) / 2,
        b = await density(await encode(c, 'jpg', q), profile?.dpi);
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
      sheet: profile?.sheet,
      note: [profile && t(profile.ko, profile.en),
        profile?.dpi && profile.dpi + ' DPI', t('상한 ', 'Limit ') + limit + ' KB'].filter(Boolean).join(' · '),
    };
  },
};
