// What an opened Hangul selection can become, and how it gets there.
// Nothing here touches the page, so the order, names and failures can be tested.
import { uiText } from '../lang.js';
import { baseName, describeError, extOf, normOutputs, UserError } from './files.js';
import { nameSignals } from './share-review.js';

// Most used first. The rest open from the last sheet of the strip.
export function formatsFor(files) {
  const other = files.every(file => extOf(file.name) === 'hwpx') ? 'hwp' : 'hwpx';
  return {
    main: ['pdf', 'docx', other, 'jpg', 'png', 'txt', 'html'],
    more: ['pptx', 'epub', 'md', 'webp', 'tiff', 'bmp', 'avif'],
  };
}

async function make(file, target, { pages, dpi, searchable }, progress) {
  if (target === 'epub') {
    const { default: book } = await import('../tools/ebook-create.js');
    return book.run({ files: [file], opts: { title: '', language: 'ko' }, progress });
  }
  const { convert } = await import('../tools/_batch.js');
  return convert({ file, target, pages, searchable }, dpi, progress);
}

/** Convert each file on its own. One bad file never costs the others their result. */
export async function convertAll(files, target, values, { signal, progress = () => {}, transform = make }) {
  const outputs = [], failed = [];
  for (const [i, file] of files.entries()) {
    // Converters call this between pages. Throwing is how they stop early.
    const step = done => {
      signal?.throwIfAborted();
      progress((i + (done || 0)) / files.length);
    };
    step(0);
    // An HWPX in a mixed selection is already what was asked for.
    if (extOf(file.name) === target) {
      outputs.push({ name: file.name, blob: file, source: file, kept: true });
      continue;
    }
    try {
      const made = normOutputs(await transform(file, target, values, step));
      signal?.throwIfAborted();
      if (!made.length || made.some(output => !output.blob.size)) throw new UserError(uiText('변환 결과가 비어 있습니다.'));
      // A single page needs no page number in the name of its picture.
      const plain = baseName(file.name) + '.' + target;
      if (made.length === 1 && !values.pages && made[0].name === baseName(file.name) + '_1.' + target) made[0].name = plain;
      outputs.push(...made.map(output => ({ ...output, source: file })));
    } catch (error) {
      if (signal?.aborted) throw error;
      failed.push({ file, message: error?.brief || describeError(error) });
    }
  }
  return { outputs, failed };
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
