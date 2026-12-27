import { t } from './_studio.js';
import { ACCEPT, baseName } from '../core/files.js';
import { fileToCanvas, newCanvas, encode } from '../core/image.js';
import { drawFit } from './photo-form.js';
export default {
  accept: ACCEPT.image,
  dropHint: 'JPG · HEIC · PNG',
  help: [t('사진을 중앙 기준으로 자릅니다. 게시 순서를 고르세요.', 'Center crop and choose posting order.')],
  options: [
    {
      id: 'mode',
      type: 'seg',
      label: t('형식', 'Layout'),
      choices: [
        ['grid', '3 × 3'],
        ['strip', t('슬라이드', 'Carousel')],
      ],
    },
    {
      id: 'count',
      type: 'range',
      label: t('슬라이드 수', 'Slides'),
      min: 2,
      max: 10,
      default: 3,
      showIf: (o) => o.mode === 'strip',
    },
    {
      id: 'shape',
      type: 'seg',
      label: t('각 장 비율', 'Tile ratio'),
      choices: [
        [1, '1:1'],
        [1.25, '4:5'],
        [4 / 3, '3:4'],
      ],
    },
    { id: 'reverse', type: 'check', label: t('끝 장부터 게시', 'Post last tile first') },
  ],
  action: t('분할 저장', 'Export tiles'),
  async run({ files: [file], opts: o, progress }) {
    const src = await fileToCanvas(file),
      w = 1080,
      h = Math.round(w * o.shape),
      cols = o.mode === 'grid' ? 3 : o.count,
      rows = o.mode === 'grid' ? 3 : 1,
      out = [];
    for (let i = 0; i < cols * rows; i++) {
      const j = o.reverse ? rows * cols - i - 1 : i;
      const c = newCanvas(w, h);
      drawFit(c.getContext('2d'), src, -(j % cols) * w, -Math.floor(j / cols) * h, cols * w, rows * h);
      progress(i / (cols * rows), String(i + 1));
      out.push({
        name: baseName(file.name) + '-' + String(i + 1).padStart(2, '0') + '.jpg',
        blob: await encode(c, 'jpg', 0.94),
      });
    }
    return out;
  },
};
