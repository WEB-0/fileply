// What an opened selection can become, and how it gets there.
// Nothing here touches the page, so the order, names and failures can be tested.
import { uiText } from '../lang.js';
import { kindOf } from './file-actions.js';
import { baseName, describeError, extOf, normOutputs, UserError } from './files.js';
import { formatPages } from './pdf.js';
import { nameSignals } from './share-review.js';

const isPdf = file => kindOf(file) === 'pdf';
const isPhoto = file => kindOf(file) === 'image';
// The format a file has already, whichever way its name ends.
const formatOf = file => ({ jpeg: 'jpg', tif: 'tiff' })[extOf(file.name)] || extOf(file.name);

const photoFormats = ['jpg', 'png', 'webp', 'pdf', 'hwpx', 'gif', 'tiff', 'bmp', 'pptx', 'ico', 'avif', 'psd', 'jxl', 'jp2',
  'tga', 'hdr', 'exr', 'dds', 'pcx', 'qoi', 'ppm', 'pbm'];

// Most used first. The rest open from the last sheet of the strip.
export function formatsFor(files) {
  if (files.every(isPdf)) return {
    main: ['docx', 'hwpx', 'xlsx', 'pptx', 'jpg', 'png', 'txt'],
    more: ['epub', 'webp', 'tiff', 'bmp', 'avif'],
  };
  if (files.every(isPhoto)) {
    const others = photoFormats.filter(format => files.some(file => formatOf(file) !== format));
    return { main: others.slice(0, 7), more: others.slice(7) };
  }
  const other = files.every(file => extOf(file.name) === 'hwpx') ? 'hwp' : 'hwpx';
  return {
    main: ['pdf', 'docx', other, 'jpg', 'png', 'txt', 'html'],
    more: ['pptx', 'epub', 'md', 'webp', 'tiff', 'bmp', 'avif'],
  };
}

// What becomes of a PDF page without text in the formats that are made from its text.
const textless = { docx: 'picture', hwpx: 'picture', pptx: 'picture', xlsx: 'out', txt: 'out', epub: 'out' };
// These gain from reading the letters of a scan. HWPX keeps its pages as they look.
export const readable = new Set(['docx', 'xlsx', 'pptx', 'txt', 'epub']);

// Several photos become one document together. As pictures they stay one file each.
const gathered = new Set(['pdf', 'hwpx', 'pptx']);
const gathers = (files, target) => files.length > 1 && gathered.has(target) && files.every(isPhoto);

async function make(input, target, { pages, dpi, searchable, read }, progress, signal) {
  const files = [input].flat(), [file] = files;
  const recognize = read && isPdf(file) && readable.has(target) ? (await import('../tools/_ocr-languages.js')).defaultModel : undefined;
  if (target === 'epub') {
    const { default: book } = await import('../tools/ebook-create.js');
    return book.run({ files: [file], opts: { title: '', language: 'ko', pages: isPdf(file) ? pages : '', recognize }, progress, signal });
  }
  const { convert } = await import('../tools/_batch.js');
  return convert({ file, files, target, pages, searchable, recognize, fine: dpi > 200 }, dpi, progress, signal);
}

/** Why a file could not be converted, in words, and the reason when there is a way on. */
export function failureOf(error, read = false) {
  const reason = error?.reason || { InvalidPDFException: 'damaged', PasswordException: 'locked' }[error?.name];
  const message = {
    scan: read ? uiText('스캔한 그림에서 글자를 찾지 못했습니다.')
      : error?.pictured ? uiText('글자 일부가 그림으로 들어 있는 PDF입니다. 글자를 먼저 읽어야 바꿀 수 있습니다.')
        : uiText('글자가 없는 스캔 문서입니다. 글자를 먼저 읽어야 바꿀 수 있습니다.'),
    damaged: uiText('PDF가 손상되었거나 PDF 형식이 아닙니다.'),
    locked: uiText('암호가 걸린 PDF입니다.'),
  }[reason];
  return { reason, message: message || error?.brief || describeError(error), known: !!message || error instanceof UserError };
}

// Photos are opened again only after one of them stopped the document, to find out which.
async function unreadable(files, signal) {
  const { fileToCanvas } = await import('./image.js');
  const { stopOn } = await import('./task.js');
  const failed = [];
  for (const file of files) {
    signal?.throwIfAborted();
    try { await fileToCanvas(file, { maxSide: 16, task: stopOn(signal) }); }
    catch (error) { failed.push({ file, ...failureOf(error) }); }
  }
  return failed;
}

async function convertTogether(files, target, values, { signal, progress, transform, broken }) {
  const step = (done, message) => {
    signal?.throwIfAborted();
    progress(done || 0, message);
  };
  let failed = [];
  try {
    return { outputs: [await gather(files)], failed, textless: [] };
  } catch (error) {
    if (signal?.aborted) throw error;
    failed = await broken(files, signal);
    const good = files.filter(file => !failed.some(item => item.file === file));
    if (!failed.length || !good.length) return { outputs: [], failed: failed.length ? failed : files.map(file => ({ file, ...failureOf(error) })), textless: [] };
    return { outputs: [await gather(good)], failed, textless: [] };
  }
  async function gather(files) {
    step(0);
    const [made] = normOutputs(await transform(files, target, values, step, signal));
    signal?.throwIfAborted();
    if (!made?.blob.size) throw new UserError(uiText('변환 결과가 비어 있습니다.'));
    const name = baseName(files[0].name) + (files.length > 1 ? uiText`_외${files.length - 1}장` : '') + '.' + target;
    return { ...made, name, source: files[0] };
  }
}

/** Convert each file on its own. One bad file never costs the others their result. */
export async function convertAll(files, target, values, { signal, progress = () => {}, transform = make, broken = unreadable }) {
  if (gathers(files, target)) return convertTogether(files, target, values, { signal, progress, transform, broken });
  const outputs = [], failed = [], silent = [];
  for (const [i, file] of files.entries()) {
    // Converters call this between pages. Throwing is how they stop early. The signal itself is
    // for what takes long within a page.
    const step = (done, message) => {
      signal?.throwIfAborted();
      progress((i + (done || 0)) / files.length, message);
    };
    step(0);
    // An HWPX or a JPG in a mixed selection is already what was asked for.
    if (formatOf(file) === target) {
      outputs.push({ name: file.name, blob: file, source: file, kept: true });
      continue;
    }
    try {
      const made = normOutputs(await transform(file, target, values, step, signal));
      signal?.throwIfAborted();
      if (!made.length || made.some(output => !output.blob.size)) throw new UserError(uiText('변환 결과가 비어 있습니다.'));
      // Windows prints the letters of some fonts as pictures, often all numbers of a document.
      for (const key of ['textless', 'pictured']) {
        const empty = made.flatMap(output => output[key] ?? []);
        // PowerPoint gets every page of a Hangul document as a picture, whether it holds text or not.
        if (empty.length) silent.push({ file, pages: formatPages(empty), left: isPdf(file) ? textless[target] : 'drawn', read: !!values.read && readable.has(target), partly: key === 'pictured' });
      }
      for (const message of made.flatMap(output => output.remarks ?? [])) silent.push({ file, message, left: 'picture' });
      // A single page needs no page number in the name of its picture.
      const plain = baseName(file.name) + '.' + target;
      if (made.length === 1 && (isPhoto(file) || (!values.pages && made[0].name === baseName(file.name) + '_1.' + target))) made[0].name = plain;
      outputs.push(...made.map(output => ({ ...output, source: file })));
    } catch (error) {
      if (signal?.aborted) throw error;
      failed.push({ file, ...failureOf(error, values.read) });
    }
  }
  return { outputs, failed, textless: silent };
}

// A phone number or e-mail address in the first name stays out of the archive's name.
export function archiveName(files, target) {
  const first = files[0].name;
  return (nameSignals(first).length ? 'Fileply' : baseName(first)) + '_' + target.toUpperCase() + '.zip';
}

/**
 * Converters report finished pages, and a one-page document only its start and end.
 * Between two reports the level creeps toward the next one. It never falls back and
 * never looks full before the file is there.
 */
export function fillLevel(start) {
  let done = 0, step = 0.9, from = start, shown = 0;
  return {
    report(value, now) {
      if (!(value > done)) return;
      step = Math.min(value - done, 1 - value);
      done = value;
      from = now;
    },
    at(now) {
      shown = Math.max(shown, Math.min(0.97, done + step * (1 - Math.exp((from - now) / 1600))));
      return shown;
    },
  };
}
