// One glass icon for every tool, 32 × 32: a coloured shape, a frosted one before it and a mark on top, like
// those on the page of an opened file. The colours are those of the group around it (--a1, --a2, --a3).
import { groupFor } from '../groups.js';
import { box, disc, glass, tasks } from './desk-art.js';

const thin = d => `<path class="t" d="${d}"/>`;
const line = d => `<path d="${d}"/>`;
const full = d => `<path class="d" d="${d}"/>`;
const dot = (x, y, r = 1.5) => `<circle class="d" cx="${x}" cy="${y}" r="${r}"/>`;
const ring = (x, y, r) => `<circle class="t" cx="${x}" cy="${y}" r="${r}"/>`;
const square = (x, y, size, r = 1, alpha = 1) =>
  `<rect class="d" x="${x}" y="${y}" width="${size}" height="${size}" rx="${r}" opacity="${alpha}"/>`;
const at = (x, y, mark) => `<g transform="translate(${x} ${y})">${mark}</g>`;
/** A sheet with a folded corner */
const sheet = (x, y, w, height) => `<path d="M${x + 4.2} ${y}h${w - 9.6}l5.4 5.4v${height - 9.6}a4.2 4.2 0 0 1-4.2 4.2H${x + 4.2}` +
  `a4.2 4.2 0 0 1-4.2-4.2V${y + 4.2}a4.2 4.2 0 0 1 4.2-4.2z"/>`;

// Places for a mark: the coloured shape, the frosted one and the middle of that
const pages = [box(3, 3, 17, 19), box(11, 9, 18, 20), 20, 19];
const paper = [box(3, 3, 17, 20), sheet(10.5, 8, 18.5, 21.5), 19.6, 20];
const photo = [box(3, 3, 20, 17, 5), box(9, 10.5, 20.5, 18.5, 5), 19.2, 19.7];
const round = [box(3, 3, 17, 20), disc(19.5, 19.5, 9.7), 19.5, 19.5];
const lens = [box(3, 3, 20, 17, 5), disc(19.5, 19.5, 9.7), 19.5, 19.5];
const sunlit = [disc(21.5, 10.8, 8.3), box(3, 9, 23, 20, 5), 14.5, 19];
const on = ([back, front, x, y], mark, lines) => [back, front, at(x, y, mark), lines];

const up = line('M0 4.6v-9M-3.6-.9L0-4.5l3.6 3.6');
const down = line('M0-4.5v8.6M-3.5.8L0 4.3 3.5.8');
const swap = line('M-4.3-1.9h8.3l-2.3-2.3M4.3 1.9h-8.3l2.3 2.3');
const turn = line('M4.3.8a4.5 4.5 0 1 1-1.3-3.9M4.3-5.1L4-2l-3.1-.3');
const text = line('M-4-3.6h8M-4 0h8M-4 3.6h4.5');
const picture = line('M-5.4 4.8l3.7-4.1L1 3.4l1.7-1.6L6 5.1') + dot(4.7, -4.1);
const table = `<rect class="t" x="-5" y="-4.5" width="10" height="9" rx="1.6"/>` + thin('M-5 0H5M0-4.5v9');
const bars = line('M-3.7 3.8V1.4M0 3.8v-7.3M3.7 3.8V-.8');
const play = line('M-2.3-3.9v7.8l6.2-3.9z');
const pencil = thin('M-4 4l.8-3.4 6.3-6.3a1.7 1.7 0 0 1 2.5 2.4L-.7 3z');
const bin = thin('M-5-3.2H5M-1.9-3.2v-1.7h3.8v1.7M-3.7-3.2l.6 8.4h6.2l.6-8.4');
const scissors = thin('M-3.3-3L7.2 3.6M-3.3 2.8L7.2-3.7') + ring(-5.1, -4, 1.9) + ring(-5.1, 3.8, 1.9);
const spark = full('M0-6c.8 4.3 1.7 5.2 6 6-4.3.8-5.2 1.7-6 6-.8-4.3-1.7-5.2-6-6 4.3-.8 5.2-1.7 6-6z');
const person = ring(0, -3.7, 2.8) + thin('M-5.2 5.4c.3-3.3 2.3-4.8 5.2-4.8s4.9 1.5 5.2 4.8');
const name = thin('M-8 3.7c2.3-.2 5.3-3.3 5.3-5.9 0-1.5-1.7-1.7-2.3.2-.6 2.5-.2 6.4 1.9 6.4S-1.3 1.1 0 1.1c1.1 0 .3 3 1.7 3 1.2 0 1.2-2 4.5-1.7');
const letters = (value, size, y = 4) => `<text class="d" y="${y}" font-size="${size}">${value}</text>`;
const word = line('M-4.5-3.6l2 7.2L0-2.6l2.5 6.2 2-7.2');
const hill = line('M6.3 14l3.4-3.7 2.4 2.4');

const drop = '<path d="M19.6 8.6c5 5 8.9 8.9 8.9 13a8.9 8.3 0 0 1-17.8 0c0-4.1 3.9-8 8.9-13z"/>';
const layer = y => `<path d="M14.9 ${y}a2.4 2.4 0 0 1 2.2 0l11 5.7a1.5 1.5 0 0 1 0 2.7l-11 5.7a2.4 2.4 0 0 1-2.2 0l-11-5.7a1.5 1.5 0 0 1 0-2.7z"/>`;
const cube = '<path d="M21 9.7l6.8 3.4a3 3 0 0 1 1.7 2.7v7.3a3 3 0 0 1-1.7 2.7L21 29.2a3 3 0 0 1-2.7 0l-6.8-3.4a3 3 0 0 1-1.7-2.7v-7.3a3 3 0 0 1 1.7-2.7l6.8-3.4a3 3 0 0 1 2.7 0z"/>';
const cubeEdges = line('M14 16.3l5.7 2.8 5.7-2.8M19.7 19.1v6.3');
const book = ['<path d="M3 8.7c0-1.3.9-2.3 2.1-2.5 4-.7 7.7.1 10.9 2.8v19.3c-3.3-2.1-6.8-2.8-10.7-2.3A2.1 2.1 0 0 1 3 23.9z"/>',
  '<path d="M16 9c3.2-2.7 6.9-3.5 10.9-2.8 1.2.2 2.1 1.2 2.1 2.5v15.2a2.1 2.1 0 0 1-2.3 2.1c-3.9-.5-7.4.2-10.7 2.3z"/>',
  thin('M19.8 13.4c1.8-.9 3.6-1.2 5.5-1.1M19.8 18.3c1.8-.9 3.6-1.2 5.5-1.1')];
const shackle = d => `<path d="${d}"/>`;
const clip = `<path d="M5.2 4.6l17.5-2.8a3 3 0 0 1 3.4 2.5l.3 1.9a3 3 0 0 1-2.5 3.4L6.4 12.4A3 3 0 0 1 3 9.9L2.7 8a3 3 0 0 1 2.5-3.4z"/>`;

const icons = {
  // PDF
  merge: tasks.merge, split: tasks.split, organize: tasks.pages,
  'extract-pages': on(pages, up), 'delete-pages': on(pages, bin), 'rotate-pages': on(round, turn),
  nup: [box(3, 3, 19, 20), box(9, 9, 20.5, 20, 5),
    square(12.8, 12.7, 5.4, 1.5) + square(20.3, 12.7, 5.4, 1.5) + square(12.8, 20, 5.4, 1.5) + square(20.3, 20, 5.4, 1.5)],
  booklet: book,
  poster: [box(3, 3, 12.4, 12.4, 3.6) + box(16.6, 16.6, 12.4, 12.4, 3.6),
    box(16.6, 3, 12.4, 12.4, 3.6) + box(3, 16.6, 12.4, 12.4, 3.6), thin('M20.3 11.7l5-5M21.4 6.7h3.9v3.9M11.7 20.3l-5 5M10.6 25.3H6.7v-3.9')],
  halve: [box(3, 5, 26, 22), '<path d="M16 5h8.5A4.5 4.5 0 0 1 29 9.5v13a4.5 4.5 0 0 1-4.5 4.5H16z"/>', '<path class="t" d="M16 2.5v27" stroke-dasharray="2.2 3"/>'],
  bookmarks: [box(3, 3, 20, 22),
    '<path d="M14.5 8h10a3.5 3.5 0 0 1 3.5 3.5V28a1.3 1.3 0 0 1-2.1 1l-5.5-4.3a1.5 1.5 0 0 0-1.8 0L13.1 29A1.3 1.3 0 0 1 11 28V11.5A3.5 3.5 0 0 1 14.5 8z"/>', line('M16 15h7')],
  edit: [box(3, 5, 20, 22), disc(20, 19, 9.8), at(20, 19, pencil)],
  'pdf-text-edit': on(pages, line('M0-3.7v7.4M-2.9-5.2c1.7 0 2.9.5 2.9 1.5 0-1 1.2-1.5 2.9-1.5M-2.9 5.2c1.7 0 2.9-.5 2.9-1.5 0 1 1.2 1.5 2.9 1.5')),
  fill: tasks.form,
  annotate: [box(5, 3, 21, 25), '<rect x="2.5" y="11.5" width="27" height="11.5" rx="4.8" transform="rotate(-10 16 17)"/>',
    line('M8.5 20.3c1.8-3.6 3.5-4 4.7-1.7s2.6 1.7 4.2-1.1 3.2-2.6 4.3-.7 2 1.1 2.8-.6'), line('M10 7.8h8.5')],
  sign: [box(3, 3, 18, 20), box(9, 11.5, 20.5, 17, 5), at(20.2, 20, name)],
  watermark: [box(3, 3, 20, 18, 5), drop, full('M19.6 15.3c2.2 2.2 3.9 4 3.9 5.9a3.9 3.7 0 0 1-7.8 0c0-1.9 1.7-3.7 3.9-5.9z')],
  'page-numbers': [box(3, 3, 18, 22), box(10, 13, 19.5, 15.5, 5), thin('M18.7 16.7l-1.3 8.2M22.4 16.7l-1.3 8.2M15.3 19.3h9M14.9 22.4h9')],
  'header-footer': [box(6, 2.5, 20, 27), box(2.5, 4.5, 27, 8.5, 4.2) + box(2.5, 19, 27, 8.5, 4.2), line('M8 8.7h9M8 23.2h9')],
  crop: tasks.crop, resize: tasks.resize,
  overlay: [box(3, 3, 18, 19.5), box(10.5, 9.5, 18.5, 19.5), '<rect class="t" x="14.2" y="13.2" width="7.6" height="7.6" rx="2"/><rect class="t" x="17.7" y="16.9" width="7.6" height="7.6" rx="2"/>'],
  metadata: on(round, line('M.3-.4v5') + dot(.3, -4.3, 1.4)), 'remove-metadata': on(round, line('M-3.3-3.3l6.6 6.6M3.3-3.3l-6.6 6.6')),
  'pdf-to-image': on([box(3, 3, 17, 20), ...photo.slice(1)], picture), 'pdf-to-docx': on(paper, word), 'pdf-to-hwpx': on(paper, letters('한', 11.5)),
  'pdf-to-xlsx': on(paper, table), 'pdf-to-pptx': on(paper, bars), 'pdf-to-text': on(paper, text), 'extract-images': tasks.picture,
  'image-to-pdf': [box(3, 3, 20, 16, 4.6), ...paper.slice(1, 2), line('M15.5 19.5h9M15.5 24H21'), hill], 'doc-to-pdf': on(paper, down),
  'word-batch': on(round, word), 'batch-convert': on(round, swap),
  camera: [box(9, 4, 14, 12, 4), box(3, 9, 26, 19.5, 5.5), ring(16, 18.7, 4.7) + dot(24, 14, 1.1)],
  'slides-export': [disc(21, 11, 8.5), box(3, 8.5, 23, 18, 5), at(14.5, 17.3, bars)],
  redact: [box(6, 3, 20, 26), box(2.5, 11, 27, 10.5, 4.6), '<path stroke-width="4.2" d="M9 16.2h14"/>', line('M11 7.2h9M11 25.2h6')],
  protect: tasks.lock,
  unlock: [shackle('M17 15V10.3a6.3 6.3 0 0 1 12.6 0v2.2h-3.9v-2.2a2.4 2.4 0 0 0-4.8 0V15z') + box(12, 11, 9, 8, 3), box(3, 13, 22, 16, 5), line('M14 19.5V23')],
  flatten: [box(4, 16, 24, 11.5), box(4, 5, 24, 11.5), line('M16 8v5.6M13.3 11.2l2.7 2.7 2.7-2.7')],
  'share-check': tasks.check,
  compress: tasks.compress, ocr: tasks.ocr,
  grayscale: on(lens, full('M0-5.4V5.4A5.4 5.4 0 0 0 0-5.4z') + ring(0, 0, 5.4)),
  invert: on(photo, full('M5.3-5v8.5A1.5 1.5 0 0 1 3.8 5h-8.5z') + '<rect class="t" x="-5.3" y="-5.3" width="10.6" height="10.6" rx="2.2"/>'),
  rasterize: on(photo, [-5.5, -1.7, 2.1].flatMap((x, i) => [-5.5, -1.7, 2.1].map((y, j) => square(x, y, 3.4, .9, (i + j) % 2 ? .35 : 1))).join('')),
  repair: tasks.repair, 'web-optimize': on(round, full('M1.2-6.5l-5.3 7.3h3.4l-1 5.7 5.5-7.7H.3z')),
  'pdf-dpi': [box(11, 10.5, 18, 18.5), disc(13, 13, 10), [-3.7, 0, 3.7].flatMap(x => [-3.7, 0, 3.7].map(y => dot(13 + x, 13 + y, 1.2))).join('') + '<path class="w" d="M21.3 21.3l4.2 4.2"/>'],
  viewer: [box(6, 3, 20, 19), box(2.5, 10.5, 27, 17, 8.5), thin('M7.3 19c2.3-3.5 5.2-5.2 8.7-5.2s6.4 1.7 8.7 5.2c-2.3 3.5-5.2 5.2-8.7 5.2S9.6 22.5 7.3 19z') + dot(16, 19, 2.3)],
  compare: tasks.compare,
  'pdf-ask': [box(3, 3, 17, 20),
    '<path d="M13.5 8.5H25a4.5 4.5 0 0 1 4.5 4.5v8.5A4.5 4.5 0 0 1 25 26h-4.7l-4 3.3a1 1 0 0 1-1.6-.8V26h-1.2A4.5 4.5 0 0 1 9 21.5V13a4.5 4.5 0 0 1 4.5-4.5z"/>',
    line('M16.9 14.8a2.4 2.4 0 1 1 3.6 2.1c-.9.5-1.3 1-1.3 1.9') + dot(19.2, 21.9, 1.3)],

  // Hangul
  'hwp-to-pdf': on(paper, down), 'hwp-copies': tasks.form,
  'hwp-mailmerge': [box(3, 3, 20, 17), ...paper.slice(1, 2), at(19.6, 20.3, text), line('M3.5 9h10M9.3 3.5v12')],
  'hwp-manage': tasks.compress, 'hwp-replace': tasks.replace, 'hwp-extract': tasks.picture, 'hwp-merge': tasks.merge, 'hwp-split': tasks.split,

  // Images
  'image-compress': tasks.compress, 'image-convert': on(lens, swap, hill), 'image-resize': tasks.resize, 'image-crop': tasks.crop, 'image-rotate': on(lens, turn, hill),
  'image-mosaic': [disc(12.5, 11.5, 9), box(9.5, 11, 20, 18, 5),
    square(13.6, 14.8, 3.8) + square(21.4, 14.8, 3.8) + square(17.5, 18.7, 3.8) + square(13.6, 22.6, 3.8, 1, .4) + square(21.4, 22.6, 3.8, 1, .4)],
  'image-remove-bg': tasks.cutout,
  'ai-cutout': [...tasks.cutout.slice(0, 2), tasks.cutout[2] + at(23.7, 12, spark)],
  'ai-enhance': on(photo, at(-1.3, .8, spark) + at(5.4, -4.6, full('M0-2.8c.4 2 .8 2.4 2.8 2.8-2 .4-2.4.8-2.8 2.8-.4-2-.8-2.4-2.8-2.8 2-.4 2.4-.8 2.8-2.8z'))),
  'image-adjust': [disc(21.5, 10.8, 8.3), box(3, 9.5, 23, 19, 5), thin('M7.3 15.6H11M16.8 15.6h5M7.3 22.4H15M20.6 22.4h1.2') + ring(13.8, 15.6, 2.2) + ring(17.8, 22.4, 2.2)],
  'image-scan': [box(7, 2.5, 18, 27, 4.4), box(2.5, 12, 27, 10.4, 5.2), line('M8 17.2h16'), line('M11.5 7.4h9M11.5 26.2H17')],
  'image-merge': tasks.stitch, 'image-gif': tasks.motion,
  'image-split': [box(3, 3, 19, 13), box(7, 11.5, 22.5, 17.5, 5), at(17.9, 20.3, scissors)],
  'image-ocr': tasks.ocr,
  'image-exif': [box(3, 3, 20, 17, 5), '<path d="M20.5 9.3a8 8 0 0 1 8 7.9c0 5.2-5.2 10-7.1 11.6a1.4 1.4 0 0 1-1.8 0c-1.9-1.6-7.1-6.4-7.1-11.6a8 8 0 0 1 8-7.9z"/>', '<circle cx="20.5" cy="17.3" r="2.6"/>'],
  'svg-edit': [disc(20.8, 11.2, 8.6), box(3, 9, 21, 20, 5), line('M8.6 23.2c.4-8 9.4-1.8 9.9-9.6') + square(6.4, 21.3, 4, 1.2) + square(16.6, 12, 4, 1.2)],
  'image-to-hwpx': [box(3, 3, 20, 16, 4.6), ...paper.slice(1, 2), at(19.6, 20, letters('한', 11.5)), hill],
  'photo-report': tasks.report, 'psd-layers': [layer(13.3), layer(4.3), thin('M4.3 16.3L15 21.9a2.2 2.2 0 0 0 2 0l10.7-5.6')],
  'id-photo': [box(3, 3, 19, 20), box(9, 9, 20.5, 20, 5),
    [[14.8, 15], [23.7, 15], [14.8, 24], [23.7, 24]].map(([x, y]) => dot(x, y - 1.9, 1.6) + full(`M${x - 2.7} ${y + 2.5}c.2-1.7 1.2-2.5 2.7-2.5s2.5.8 2.7 2.5z`)).join('')],
  'photo-form': [box(3, 3, 17, 18), box(9, 6, 20, 23, 5), at(19, 18.3, person)],
  'social-grid': [box(3, 3, 19, 19), box(9, 9, 20.5, 20.5, 5), [12.7, 17.45, 22.2].flatMap(x => [12.7, 17.45, 22.2].map(y => square(x, y, 4))).join('')],
  collage: [box(3, 3, 13, 15.5, 4) + box(17.5, 19, 11.5, 10, 4), box(17.5, 3, 11.5, 14.5, 4) + box(3, 20, 13, 9, 4), at(23, 10.3, line('M-1.8-2.8v5.6l4.4-2.8z')) + thin('M6.3 26l2.4-2.6 1.7 1.7 1-1 1.4 1.4')],

  // Video and audio
  'media-convert': on([box(3, 3, 20, 17, 5), ...round.slice(1)], swap, line('M8 7v9M12.5 9v5')),
  'video-edit': [clip, box(3, 11, 26, 17.5, 4.6), at(15.5, 19.7, play), line('M9.3 5.5l2 4.7M15.6 4.5l2 4.7')],
  'video-gif': tasks.motion,
  subtitles: [disc(21.5, 10.8, 8.3), box(3, 8, 26, 20, 5), line('M7.8 18h6.5M18.3 18h6M7.8 22.7h3.5M15.3 22.7h9')],
  'audio-edit': [disc(21.5, 10.8, 8.3), box(3, 8.5, 24, 20, 5.5), line('M7.5 17v3M11.3 14.7v7.6M15 12.6v11.8M18.7 15.3v6.4M22.5 17.3v2.4')],
  'screen-record': [box(10, 17, 12, 12, 3.5), box(3, 4, 26, 19, 5), dot(16, 13.5, 2.7) + ring(16, 13.5, 5.4)],
  'media-player': [box(3, 5, 21, 17, 5), disc(20.5, 19, 9.3), at(20, 19, play)],

  // 3D and CAD
  'model-viewer': [box(3, 3, 19, 19, 5), cube, cubeEdges],
  'model-convert': ['<path d="M13.2 3.3l7 3.5a2.7 2.7 0 0 1 1.5 2.4v7.6a2.7 2.7 0 0 1-1.5 2.4l-7 3.5a2.7 2.7 0 0 1-2.4 0l-7-3.5a2.7 2.7 0 0 1-1.5-2.4V9.2a2.7 2.7 0 0 1 1.5-2.4l7-3.5a2.7 2.7 0 0 1 2.4 0z"/>',
    ...round.slice(1, 2), at(19.5, 19.5, swap), line('M6.3 9.7l5.7 2.8 5.7-2.8')],
  'dwg-convert': [box(3, 3, 19, 19), '<path d="M9.5 27.3V11.4a1.9 1.9 0 0 1 3.3-1.3l15.4 15.8a1.9 1.9 0 0 1-1.4 3.2H11.4a1.9 1.9 0 0 1-1.9-1.8z"/>', thin('M14.2 24.4v-6.3l6.2 6.3z')],
  'drawing-convert': [disc(20.8, 11.2, 8.6), box(3, 9, 21, 20, 5), thin('M8 24.3l3.5-8.2 4.5 5 3-7') + dot(8, 24.3, 1.7) + dot(11.5, 16.1, 1.7) + dot(16, 21.1, 1.7) + dot(19, 14.1, 1.7)],

  // Other tools
  'official-rename': tasks.rename, 'batch-rename': tasks.rename,
  workflow: [box(3, 3, 13, 13, 4), box(14.5, 14.5, 15, 15, 4.6), line('M19 22.3l2.3 2.3 4.2-4.7') + thin('M19 7.5h2.6a2.2 2.2 0 0 1 2.2 2.2v1.6M21.7 9.6l2.1 2.1 2.1-2.1'), line('M7 9.7l1.9 1.9 3.3-3.7')],
  'ebook-create': book,
  'ebook-export': [book[0] + '<path d="M16 9c2.4-2 5-3 8-3v8H16z"/>', ...round.slice(1, 2), at(19.3, 19.7, line('M-3 3l6-6M-1.9-3.4h5.3v5.3'))],
  'archive-create': [box(3, 3, 18, 16), box(7, 10, 22.5, 19, 5), line('M16.5 12.6h1.7M18.6 15.7h1.7') + '<rect class="t" x="16.3" y="18.8" width="4.2" height="6" rx="1.9"/>'],
  'archive-open': ['<path d="M5.7 6.3l15-3.2a3 3 0 0 1 3.6 2.3l.7 3.1a3 3 0 0 1-2.3 3.6l-15 3.2a3 3 0 0 1-3.6-2.3l-.7-3.1a3 3 0 0 1 2.3-3.6z"/>', box(5, 12, 23, 17, 5), at(16.5, 20.5, up)],
  'font-convert': [disc(21.5, 10.8, 8.3), box(3, 9, 23.5, 19.5, 5), at(14.7, 19.3, letters('Aa', 12.5, 4.3))],
  'comic-book': [box(3, 3, 17, 21), box(9.5, 7.5, 20, 21.5, 5),
    '<g class="d"><rect x="13" y="11" width="5.4" height="7.2" rx="1.3"/><rect x="20.2" y="11" width="5.8" height="7.2" rx="1.3" opacity=".45"/><rect x="13" y="20" width="13" height="5.4" rx="1.3"/></g>'],
  'device-link': [box(3, 4, 20, 14.5) + box(6.5, 20.8, 8.5, 3, 1.5), box(16, 9, 13.5, 20.5, 4.2), thin('M19.5 19.2H26M23.5 16.7l2.5 2.5-2.5 2.5')],
  'android-package': [box(3, 2.5, 15, 26), disc(20, 19.5, 9.5), full('M14.9 22.7a5.1 5.1 0 0 1 10.2 0z') + thin('M16.9 17.3l-1.2-2M23.1 17.3l1.2-2')],
  cleaner: [box(3, 4, 23, 14.5, 5), ...round.slice(1, 2), at(19.5, 19.5, bin), line('M7.5 11.2h5')],
  'network-check': [disc(22, 10, 7.5), disc(14, 18, 11), line('M7.8 20.5a6.7 6.7 0 1 1 12.4 0M14 18.8l3-4')],
  password: on(round, ring(-2.4, 2.3, 2.7) + line('M-.4.3l5-5M2.6-2.7L4.9-.4')),
  notebook: [box(3, 4, 15, 24), box(8.5, 3, 20.5, 26), line('M13.5 10h10.5M13.5 16h10.5M13.5 22h5.5'), line('M4.8 10h1.2M4.8 16h1.2M4.8 22h1.2')],
  'file-diff': tasks.compare,
  'blog-theme': on(sunlit, line('M-6.3-5.2h12.6M-6.3-.6h5.2v6h-5.2zM3.3-.6h3M3.3 5.4h3')),
  qr: [box(13, 14, 16.5, 15.5), box(3, 3, 20, 20, 5), [[6.2, 6.2], [14.3, 6.2], [6.2, 14.3]].map(([x, y]) =>
    `<rect x="${x}" y="${y}" width="5.5" height="5.5" rx="1.6" stroke-width="1.4"/>` + square(x + 1.65, y + 1.65, 2.2, .6)).join('') + square(14.2, 14.2, 2.4, .7) + square(17.6, 17.6, 2.4, .7)],
  'qr-read': [box(5, 3, 22, 26), box(2.5, 11.5, 27, 9.5, 4.7), line('M8 16.2h16'), line('M9 7h3.5v1M19.5 7H23v1M9 25h3.5v-1M19.5 25H23')],
  stamp: [disc(21.5, 10.8, 8.3), box(3, 10, 24, 18.5, 5), at(15.7, 18.3, name) + thin('M8 25.3h13')],
};
Object.assign(icons, { 'hwp-edit': icons.edit, 'hwp-batch': icons['batch-convert'], 'image-watermark': icons.watermark });
// Groups whose first tool does less than the whole entry says
const groupIcons = {
  'pdf-to-image': on(paper, line('M-3 3.2l6-6M-1.9-3.2h5.3v5.3')),
  'hwp-to-pdf': [box(2.5, 2.5, 19, 19), disc(21.3, 21.3, 8.7), at(21.3, 21.3, line('M-4 0h8M.9-3.2L4 0 .9 3.2')),
    '<text x="9.7" y="13.3" font-size="10.5" fill="#fff" stroke="none">한</text>'],
  'hwp-manage': [box(7.5, 2.5, 17, 16, 4),
    '<path d="M3 12.3a4 4 0 0 1 4-4h4.3a3 3 0 0 1 2.1.9l1.7 1.7a3 3 0 0 0 2.1.9H25a4 4 0 0 1 4 4v9.2a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z"/>', line('M8.5 18.7h9M8.5 23.4h5')],
};

/** What the icon of an entry in a list shows: the tool, or its group if the entry has the name of the group. */
export function drawingOf({ id, title }) {
  const group = groupFor(id), whole = group?.title === title;
  return whole && groupIcons[group.id] || icons[whole ? group.id : id];
}
export const toolIcon = tool => glass('tool-icon', drawingOf(tool) ?? on(pages, text));
