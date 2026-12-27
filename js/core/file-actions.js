import { ACCEPT, extOf, filterAccept } from './files.js';

export const documents = ['docx', 'xlsx', 'xls', 'csv', 'txt', 'md', 'markdown', 'html', 'htm'];
export const bookAccept = '.txt,.docx,.hwp,.hwpx,.pdf';
export const batchAccept = [ACCEPT.pdf, ACCEPT.image, '.hwp', '.hwpx'].join(',');
const formats = {
  'android-package': { accept: '.apk,.aab', multiple: false },
  'comic-book': { accept: '.cbz', multiple: false },
  'dwg-convert': { accept: '.dwg', multiple: false },
  'archive-open': { accept: '.zip,.7z,.rar,.tar', multiple: false },
  'ebook-export': { accept: '.epub,.fb2,.mobi', multiple: false },
  'font-convert': { accept: '.ttf,.otf,.woff,.woff2', multiple: false },
  'media-convert': { accept: '.mp4,.m4v,.mov,.avi,.mkv,.webm,.wmv,.mpg,.mpeg,.ogv,.mp3,.wav,.ogg,.m4a,.aac,.flac,.opus,.aiff', multiple: false },
  'slides-export': { accept: '.ppt,.pptx,.ppsx', multiple: false },
  'drawing-convert': { accept: '.dxf', multiple: false },
  'model-convert': { accept: '.step,.stp,.iges,.igs,.brep,.stl,.obj,.ply,.glb,.3mf', multiple: false },
};
export const acceptFor = id => formats[id].accept;
// One picker accepts either format. The extension selects the appropriate parser.
export const cadInput = {
  accept: [acceptFor('dwg-convert'), acceptFor('drawing-convert')].join(','),
  routeInput: file => extOf(file.name) === 'dwg' ? 'dwg-convert' : 'drawing-convert',
};
// EPUB has both text and pictures. The other formats have just one suitable reader.
export const bookInput = {
  accept: [acceptFor('ebook-export'), acceptFor('comic-book')].join(','),
  routeInput(file) {
    const ext = extOf(file.name);
    if (ext !== 'epub') return ext === 'cbz' ? 'comic-book' : 'ebook-export';
  },
};
export const pickAccept = [batchAccept, ...Object.values(formats).map(f => f.accept), ...documents.map(ext => '.' + ext)].join(',');

// Accept File objects as well as named tool outputs. Never read file contents here.
export function kindOf(file) {
  const ext = extOf(file.name);
  if (ext === 'hwp' || ext === 'hwpx') return 'hangul';
  for (const [id, format] of Object.entries(formats)) {
    if (filterAccept([file], format.accept).length) return id;
  }
  if (documents.includes(ext)) return 'document';
  if (filterAccept([file], ACCEPT.pdf).length) return 'pdf';
  if (filterAccept([file], ACCEPT.image).length) return 'image';
  return '';
}

// Each suggestion must take the entire selection. In particular, most PDF
// editors and the Office converter open only the first file they receive.
export function actionsFor(files) {
  const kinds = new Set(files.map(kindOf));
  const choices = matchingTools(files, kinds);
  if (!files.length) return choices;
  const one = files.length === 1;
  const only = accept => files.every(f => filterAccept([f], accept).length);
  if (only([ACCEPT.pdf, ACCEPT.image].join(','))) choices.push('share-check');
  if (only('.pdf,.docx') && files.some(f => extOf(f.name) === 'docx')) choices.push('word-batch');
  if (one && only('.pdf')) choices.push('pdf-ask', 'pdf-dpi');
  if (one && kinds.has('pdf')) choices.push('pdf-to-docx','ocr','redact','crop','nup','qr-read');
  if (one && only('.epub')) choices.push('comic-book');
  if (one && only('.psd')) choices.unshift('psd-layers');
  if (kinds.size === 1 && kinds.has('image')) {
    if (one) choices.push('photo-form','id-photo','social-grid','image-remove-bg');
    else choices.push('image-merge');
    choices.push('image-ocr','image-adjust','image-scan','image-watermark','image-split','image-exif','qr-read');
  }
  if (only(acceptFor('media-convert'))) {
    choices.push('media-player');
    if (one) choices.push('audio-edit','subtitles');
  }
  const video = '.mp4,.mov,.webm,.m4v,.mkv,.ogv';
  if (one && only(video)) choices.push('video-edit');
  if (files.length <= 16 && only(ACCEPT.image + ',' + video)) choices.push('collage');
  if ([...kinds].every(kind => ['image', 'pdf', 'hangul', 'slides-export'].includes(kind))) {
    choices.push('workflow');
  }
  if (files.length && files.every(f => filterAccept([f], bookAccept).length)) choices.push('ebook-create');
  return choices;
}

// Search and favorites contain more direct links than the suggested actions.
// Pass the selection through only when the target can take all of it.
export function acceptsSelection(id, files) {
  if (!files.length) return false;
  if (id === 'share-check' || actionsFor(files).includes(id)) return true;
  const all = kind => files.every(file => kindOf(file) === kind);
  if (all('pdf')) {
    if (['rotate-pages','extract-pages','delete-pages','repair','web-optimize','pdf-to-docx'].includes(id)) return true;
    return files.length === 1 && ['fill','sign','annotate','metadata','remove-metadata','nup','booklet','poster',
      'crop','halve','overlay','header-footer','grayscale','invert','rasterize','pdf-to-text','pdf-to-pptx',
      'pdf-to-xlsx','extract-images','qr-read','unlock'].includes(id);
  }
  return all('image') && ['image-rotate','image-adjust','image-scan','image-merge','image-split','qr-read'].includes(id);
}

function matchingTools(files, kinds) {
  const one = files.length === 1;
  if (!files.length || kinds.has('')) return [];
  for (const [id, format] of Object.entries(formats)) {
    if (kinds.has(id)) return kinds.size === 1 && (one || format.multiple) ? [id] : [];
  }
  if (kinds.has('document')) return one ? ['doc-to-pdf'] : [];
  if (kinds.size > 1) return kinds.has('hangul') ? ['merge', 'batch-convert'] : ['merge', 'batch-convert', 'organize'];
  if (kinds.has('hangul')) return one ? ['hwp-to-pdf', 'hwp-copies', 'hwp-batch', 'merge'] : ['hwp-batch', 'batch-convert', 'merge'];
  if (kinds.has('pdf')) return one
    ? ['edit', 'organize', 'merge', 'split', 'compress', 'pdf-to-hwpx', 'pdf-to-image', 'viewer', 'page-numbers', 'watermark', 'protect']
    : ['merge', 'batch-convert', 'organize', 'compress'];
  const actions = ['image-to-pdf', 'image-to-hwpx', 'image-compress', 'image-resize', 'image-crop', 'image-convert', 'image-mosaic', 'merge'];
  if (!one) actions.splice(1, 0, 'batch-convert');
  if (one && extOf(files[0].name) === 'svg') actions.unshift('svg-edit');
  return actions;
}
