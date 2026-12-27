import { t, canvasVideo, stop } from './_studio.js';
import { ACCEPT, UserError } from '../core/files.js';
import { fileToCanvas, newCanvas, encode } from '../core/image.js';
import { drawFit } from './photo-form.js';
import { videoTypes } from './video-edit.js';
const isClip = (f) => f.type.startsWith('video/') || /\.(mp4|mov|webm|mkv|m4v|ogv|ts)$/i.test(f.name);
async function compose({ files, opts: o, ctx, progress }, preview) {
  const [w, h] = o.size.split('x').map(Number),
    c = newCanvas(w, h),
    g = c.getContext('2d');
  if (files.length > 16) throw new UserError(t('한 번에 16개까지 넣으세요.', 'Use up to 16 items.'));
  let closed = false,
    stream,
    rec;
  const urls = [],
    clips = [],
    parts = [];
  const cleanup = () => {
    closed = true;
    clips.forEach((v) => v.pause());
    stop(stream);
    urls.forEach((u) => URL.revokeObjectURL(u));
  };
  ctx?.onCleanup?.(cleanup);
  try {
    for (const f of files) {
      if (!isClip(f)) {
        parts.push(await fileToCanvas(f, { maxSide: 2160 }));
        continue;
      }
      const v = canvasVideo();
      clips.push(v);
      urls.push(URL.createObjectURL(f));
      v.loop = true;
      await new Promise((resolve, reject) => {
        v.onloadeddata = resolve;
        v.onerror = () => reject(new UserError(t('영상을 읽지 못했습니다.', 'Video cannot be decoded.')));
        v.src = urls.at(-1);
      });
      parts.push(v);
    }
    function paint() {
      g.fillStyle = o.bg;
      g.fillRect(0, 0, w, h);
      const gap = o.gap;
      const paintTile = (item, x, y, width, height) =>
        drawFit(g, item, x + gap / 2, y + gap / 2, width - gap, height - gap, o.fit === 'cover');
      const lead = o.lead !== 'none' && parts.length > 1,
        side = ['side', 'right', 'narrow', 'wide'].includes(o.lead),
        ox = lead && side ? w * (o.lead === 'narrow' ? 0.33 : o.lead === 'wide' ? 0.67 : 0.52) : 0,
        oy = lead && !side ? h * 0.48 : 0;
      if (lead)
        paintTile(parts[0], o.lead === 'right' ? w - ox : 0, o.lead === 'bottom' ? h - oy : 0, ox || w, oy || h);
      const rest = parts.slice(lead ? 1 : 0);
      const cols = Math.max(1, Math.min(5, Math.floor(o.columns), rest.length)),
        rows = Math.ceil(rest.length / cols);
      rest.forEach((v, i) => {
        const r = Math.floor(i / cols),
          n = Math.min(cols, rest.length - r * cols),
          tw = (w - ox) / n,
          th = (h - oy) / rows;
        paintTile(
          v,
          (o.lead === 'right' ? 0 : ox) + (i % cols) * tw,
          (o.lead === 'bottom' ? 0 : oy) + r * th,
          tw,
          th,
        );
      });
    }
    paint();
    if (preview) return c;
    if (!clips.length && o.output === 'png') return { name: 'collage.png', blob: await encode(c, 'png') };
    const chunks = [];
    stream = c.captureStream(24);
    rec = new MediaRecorder(stream);
    const done = new Promise((resolve, reject) => {
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      rec.onstop = resolve;
      rec.onerror = reject;
    });
    await Promise.all(clips.map((v) => v.play()));
    rec.start();
    const start = performance.now();
    while (performance.now() - start < o.seconds * 1000 && !closed) {
      paint();
      progress((performance.now() - start) / o.seconds / 1000, 'REC');
      await new Promise((r) => setTimeout(r, 40));
    }
    if (rec.state !== 'inactive') rec.stop();
    await done;
    if (!chunks.length || closed) throw Error('Stopped');
    const type = chunks[0].type;
    return { name: type.includes('mp4') ? 'collage.mp4' : 'collage.webm', blob: new Blob(chunks, { type }) };
  } finally {
    cleanup();
  }
}
export default {
  accept: ACCEPT.image + ',' + videoTypes,
  multiple: true,
  sortable: true,
  rawFiles: true,
  dropHint: 'JPG · PNG · MP4 · WebM',
  help: [
    t(
      '순서와 첫 장의 위치, 열 수를 바꿔 배치합니다.',
      'Reorder, choose a lead tile and set the number of columns.',
    ),
  ],
  options: [
    {
      id: 'size',
      type: 'select',
      label: t('캔버스', 'Canvas'),
      choices: ['1080x1080', '1080x1920', '1080x1350', '1920x1080', '1280x720'].map((v) => [
        v,
        v.replace('x', ' × '),
      ]),
    },
    {
      id: 'lead',
      type: 'select',
      label: t('첫 장', 'Lead tile'),
      choices: [
        ['none', t('동일', 'Equal')],
        ['side', t('왼쪽', 'Left')],
        ['top', t('위', 'Top')],
        ['right', t('오른쪽', 'Right')],
        ['bottom', t('아래', 'Bottom')],
        ['narrow', t('왼쪽 1/3', 'Left third')],
        ['wide', t('왼쪽 2/3', 'Left two thirds')],
      ],
    },
    { id: 'columns', type: 'range', label: t('열', 'Columns'), min: 1, max: 5, default: 2 },
    {
      id: 'fit',
      type: 'seg',
      label: t('맞춤', 'Fit'),
      choices: [
        ['cover', t('채우기', 'Fill')],
        ['contain', t('전체', 'Contain')],
      ],
    },
    { id: 'gap', type: 'range', label: t('간격', 'Spacing'), min: 0, max: 26, default: 8 },
    { id: 'bg', type: 'color', label: t('배경', 'Background'), default: '#f8f8f8' },
    {
      id: 'output',
      type: 'select',
      label: t('사진만 넣었을 때', 'Photo-only output'),
      choices: [
        ['png', 'PNG'],
        ['movie', t('동영상', 'Movie')],
      ],
    },
    { id: 'seconds', type: 'range', label: t('영상 길이 (초)', 'Movie length (s)'), min: 1, max: 60, default: 6 },
  ],
  note: t(
    '동영상이 있으면 무음으로 반복해 녹화합니다. 이 탭을 유지하세요. 음원은 오디오 편집실에서 추가할 수 있습니다.',
    'Video tiles loop in silence. Keep this tab active. Add a soundtrack in Audio studio.',
  ),
  action: t('콜라주 만들기', 'Create collage'),
  preview: (a) => compose(a, true),
  run: (a) => compose(a, false),
};
