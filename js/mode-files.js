import { ACCEPT, filterAccept } from './core/files.js';
import { imageGifLimit, videoGifAccept } from './core/file-actions.js';

// What the tabs of the merged tools open, and how many files at once.
const pdf = [ACCEPT.pdf, 1], photo = [ACCEPT.image, 1], photos = [ACCEPT.image, Infinity];
const form = '.hwp,.hwpx';
const inputs = {
  'official-rename': ['', Infinity], 'batch-rename': ['', Infinity],
  ocr: pdf, 'image-ocr': photos,
  edit: pdf, 'pdf-text-edit': pdf, fill: pdf, annotate: pdf, sign: pdf,
  watermark: pdf, 'image-watermark': photos, overlay: pdf,
  redact: pdf, 'image-mosaic': photos,
  metadata: pdf, 'remove-metadata': pdf, 'image-exif': photos,
  'image-to-pdf': photos, 'image-to-hwpx': photos, 'photo-report': photos,
  'image-remove-bg': photo, 'ai-cutout': photo,
  'image-adjust': photos, 'ai-enhance': photo,
  'image-gif': [ACCEPT.image, imageGifLimit], 'video-gif': [videoGifAccept, 1],
  'hwp-copies': [form, 1], 'hwp-mailmerge': [form + ',.xlsx,.xls,.csv', 2],
  compare: [ACCEPT.pdf, 2], 'file-diff': ['', 2],
};

/**
 * The tabs of a merged tool share one list of files. A tab gets those that it can open. The others
 * wait, and are back with the next tab that takes them.
 *   held     what the last change left: { all, given, partial }
 *   now      the files of the tab that is being left, in their present order
 *   id       the tab that opens
 *   current  the file on the screen, which a tab for a single file gets first
 */
export function passFiles(held, now, id, current) {
  const { all = [], given = [], partial = false } = held ?? {};
  // A file that was taken out in this tab is gone. A tab that got only some of them cannot tell.
  const kept = partial ? all : all.filter(file => now.includes(file) || !given.includes(file));
  const queue = now.filter(file => kept.includes(file));
  const next = kept.map(file => now.includes(file) ? queue.shift() : file).filter(Boolean)
    .concat(now.filter(file => !kept.includes(file)));
  const [accept, limit] = inputs[id];
  const fit = filterAccept(next, accept);
  // With too little room, the files on the screen come first.
  const files = fit.length <= limit ? fit
    : [...new Set([current, ...now, ...next])].filter(file => fit.includes(file)).slice(0, limit);
  return { all: next, given: files, partial: files.length < fit.length };
}

// Settings with the same meaning in two tabs. A change in one of them counts in the other as well.
const alike = [
  [['ocr', 'image-ocr'], ['lang']],
  [['watermark', 'image-watermark'], ['kind', 'text', 'image']],
  [['watermark', 'overlay'], ['pages']],
  // The file in the second place, which can be there without a first one.
  [['compare', 'file-diff'], ['after']],
];
export function commonSettings(a, b) {
  return alike.filter(([ids]) => ids.includes(a) && ids.includes(b)).flatMap(([, keys]) => keys);
}
