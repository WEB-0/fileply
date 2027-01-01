import { kindOf } from './file-actions.js';
import { extOf, isRaw } from './files.js';

const MiB = 1024 ** 2;
const scan = /스캔|(?:^|[^a-z])(?:scan(?:ned)?|camscanner)(?![a-z])/i;
const capture = /캡[처쳐]|스크린\s?샷|(?:^|[^a-z])(?:screen[ _-]?(?:shot|capture)|capture)(?![a-z])/i;

// Names and sizes are hints, never eligibility checks. No file is decoded or
// written to storage here. A partial match must not steer the whole selection.
function priorities(files) {
  const [first] = files;
  if (!first) return [];
  const kinds = new Set(files.map(kindOf));
  const one = files.length === 1;
  const all = expression => files.every(f => expression.test(f.name.normalize('NFC')));
  if (kinds.size > 1) return ['hwp-mailmerge','word-batch','merge','batch-convert','collage','organize','share-check'];
  switch (kindOf(first)) {
    case 'pdf':
      if (!one) return ['merge','organize','compress','batch-convert','share-check'];
      return [
        ...(all(scan) ? ['ocr'] : []),
        ...(first.size >= 10 * MiB ? ['compress'] : []),
        'edit','organize','pdf-to-image','compress','split','pdf-text-edit','share-check','ocr',
      ];
    case 'image': {
      const hints = files.some(isRaw) ? ['image-adjust'] : [];
      if (one && extOf(first.name) === 'psd') hints.push('psd-layers');
      if (one && extOf(first.name) === 'svg') hints.push('svg-edit');
      if (all(scan)) hints.push('image-scan','image-ocr');
      if (all(capture)) hints.push('image-ocr','image-mosaic');
      if (one && /증명사진|여권사진|passport[ _-]?photo|id[ _-]?photo/i.test(first.name.normalize('NFC')))
        hints.push('photo-form','id-photo');
      return one
        ? [...hints,'image-compress','image-crop','image-to-pdf','photo-form','image-remove-bg','image-ocr','share-check']
        : [...hints,'image-to-pdf','image-merge','photo-report','image-gif','image-compress','batch-convert','share-check','image-crop'];
    }
    case 'hangul':
      return one ? ['hwp-to-pdf','hwp-edit','hwp-manage','hwp-copies','merge'] : ['hwp-batch','hwp-manage','merge','batch-convert'];
    case 'document':
      return ['doc-to-pdf','word-batch'];
    case 'media-convert':
      return ['video-edit','video-gif','audio-edit','media-convert','subtitles','media-player'];
    default:
      return [kindOf(first)];
  }
}

// Reorder eligible actions only. For instance, scanning can yield a PDF or
// a photo. Only the matching OCR tool will be present in the candidate list.
const followUp = new Map([
  ['merge', ['page-numbers','compress','organize']],
  ['split', ['compress','share-check','organize']],
  ['organize', ['page-numbers','compress','edit']],
  ['page-numbers', ['compress','protect','watermark']],
  ['image-to-pdf', ['organize','page-numbers','compress']],
  ['pdf-to-image', ['image-compress','image-crop','image-merge']],
  ['image-scan', ['ocr','image-ocr','image-to-pdf']],
  ['camera', ['ocr','image-ocr','image-to-pdf']],
  ['image-crop', ['image-compress','photo-form','image-to-pdf']],
  ['image-resize', ['image-compress','image-to-pdf','image-watermark']],
  ['image-compress', ['image-to-pdf','image-resize','image-convert']],
  ['video-edit', ['media-player','media-convert','subtitles']],
  ['audio-edit', ['media-player','media-convert','subtitles']],
  ['media-convert', ['media-player','video-edit','audio-edit']],
]);

// Unranked options retain the order provided by the compatibility list.
export function rankChoices(tools, files, { sheet = false, after } = {}) {
  const order = [...(followUp.get(after) || []), ...priorities(files)];
  if (tools.some(tool => tool.id === 'hwp-mailmerge')) order.unshift('hwp-mailmerge');
  else if (['official-rename', 'batch-rename'].includes(tools[0]?.id)) order.unshift(tools[0].id);
  if (sheet) order.unshift('id-photo');
  const rank = id => {
    const i = order.indexOf(id);
    return i < 0 ? order.length : i;
  };
  return [...tools].sort((a,b) => rank(a.id) - rank(b.id));
}
