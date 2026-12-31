import { fitOutput } from './_batch-limit.js';
import { uiText } from '../lang.js';
import { kindOf } from '../core/file-actions.js';
import { imageFormats, baseName, describeError, extOf, normOutputs, tick, UserError } from '../core/files.js';

const images = ['jpg', 'png', 'webp'];
const pdfTools = {
  txt: 'pdf-to-text',
  docx: 'pdf-to-docx',
  pptx: 'pdf-to-pptx',
  xlsx: 'pdf-to-xlsx',
  hwpx: 'pdf-to-hwpx',
};

function direct(file) {
  if (extOf(file.name) === 'docx') return ['pdf', 'hwpx', 'hwp'];
  switch (kindOf(file)) {
    case 'hangul':
      return ['pdf', ...images, 'txt', 'docx', 'md', 'html', extOf(file.name) === 'hwp' ? 'hwpx' : 'hwp'];
    case 'pdf':
      return [...images, ...Object.keys(pdfTools), 'pdf'];
    case 'image':
      return ['pdf', ...imageFormats, 'hwpx', 'pptx'];
    default:
      return [];
  }
}

// Prefer direct export. Only cross an intermediate when the next step can
// consume its content, e.g. never treat a rasterized page as searchable text.
export function routes(file) {
  const paths = new Map(direct(file).map((to) => [to, [to]]));
  const source = extOf(file.name);
  const allowed = {
    pdf: source === 'docx' ? [...images, 'pptx', 'txt'] : ['pptx'],
    png: ['tiff', 'bmp', 'avif'],
  };
  const queue = [...paths.values()];
  while (queue.length) {
    const path = queue.shift(),
      via = path.at(-1);
    if (path.length >= 2 || !Object.hasOwn(allowed, via) || source === via) continue;
    for (const to of direct({ name: 'step.' + via })) {
      if (paths.has(to) || !allowed[via].includes(to) || source === to) continue;
      const next = [...path, to];
      paths.set(to, next);
      queue.push(next);
    }
  }
  return paths;
}

export const targets = (file) => [...routes(file).keys()];

export async function convert(job, dpi, progress, signal) {
  const steps = routes(job.file).get(job.target);
  if (!steps) throw new UserError(uiText('지원 안 됨'));
  if (steps.length === 1) return directConvert(job, dpi, progress, signal);
  let inputs = [job.file];
  for (const [index, target] of steps.entries()) {
    const out = [];
    for (const [i, file] of inputs.entries()) {
      const part = await directConvert(
        { file, target, pages: index === 0 ? job.pages : '' },
        dpi,
        (fraction, message) =>
          progress((index + (i + (fraction || 0)) / inputs.length) / steps.length, message),
        signal,
      );
      out.push(...normOutputs(part));
    }
    if (index === steps.length - 1) return out;
    inputs = out.map((o) => new File([o.blob], o.name, { type: o.blob.type }));
  }
}

export function original(file, target) {
  const kind = kindOf(file);
  return (
    (kind === 'pdf' && target === 'pdf') ||
    (kind === 'image' &&
      imageFormats.includes(target) &&
      extOf(file.name)
        .replace(/^jpeg$/, 'jpg')
        .replace(/^tif$/, 'tiff') === target)
  );
}

export function usesPages(file, target) {
  return kindOf(file) === 'pdf'
    ? target !== 'pdf'
    : kindOf(file) === 'hangul' && !['hwp', 'hwpx'].includes(target);
}

export function usesDpi(file, target) {
  return usesPages(file, target) && (imageFormats.includes(target) || target === 'pdf' || target === 'pptx');
}

export function createJob(file) {
  const formats = targets(file);
  return { file, formats, target: formats[0], pages: '', outputs: [], error: '' };
}

// Hand off to the same lazy-loaded converters as the individual tools.
// A matching extension is an explicit pass-through, never an extra lossy encode.
async function directConvert(job, dpi, progress, signal) {
  const { file, target } = job;
  if (!direct(file).includes(target)) throw new UserError(uiText('지원 안 됨'));
  if (original(file, target)) return { name: file.name, blob: file, note: uiText('원본 유지') };
  const kind = kindOf(file);
  const pages = usesPages(file, target) ? job.pages : '';
  const run = async (id, options, more) => {
    const tool = (await import(`./${id}.js`)).default;
    return tool.run({ files: [file], opts: { pages, dpi, ...options }, progress, signal, ...more });
  };
  if (extOf(file.name) === 'docx') return run('word-batch', { format: target, merge: false });
  if (kind === 'hangul') {
    if (target === 'hwp' || target === 'hwpx') {
      const { openHwp } = await import('./hwp-to-pdf.js');
      const { doc } = await openHwp(file);
      try {
        const bytes = target === 'hwp' ? doc.exportHwp() : doc.exportHwpx();
        if (!bytes.length) throw new UserError(uiText('한글 문서를 만들지 못했습니다.'));
        return { name: baseName(file.name) + '.' + target, bytes };
      } finally {
        doc.free();
      }
    }
    return run('hwp-to-pdf', { output: target, searchable: job.searchable });
  }
  if (kind === 'pdf') {
    if (images.includes(target)) return run('pdf-to-image', { format: target, quality: 90 });
    return run(pdfTools[target], {
      mode: target === 'docx' ? 'rich' : target === 'pptx' ? 'editable' : 'text',
      layout: 'fidelity',
      size: 'page',
      notes: true,
      sheets: 'page',
      format: target,
      recognize: job.recognize,
    });
  }
  // Several photos may be meant for one document.
  const { stopOn } = await import('../core/task.js');
  const photos = { files: job.files || [file], ctx: stopOn(signal) };
  if (target === 'hwpx') return run('image-to-hwpx', { caption: 'none', width: 140 }, photos);
  if (target === 'pptx') return run('_photo-slides', { max: job.fine ? 4000 : 2400 }, photos);
  if (target === 'pdf')
    return run('image-to-pdf', {
      paper: 'A4',
      orient: 'auto',
      per: 1,
      margin: 10,
      fit: 'contain',
      quality: job.fine ? 'high' : 'mid',
    }, photos);
  return run('image-convert', {
    format: target,
    quality: job.fine ? 96 : 90,
    bg: '#ffffff',
    svgScale: job.fine ? 4 : 2,
    max: 0,
  }, photos);
}

// Keep only completed outputs. A failed file or a stop request cannot discard
// another file's work.
export async function runJobs(
  jobs,
  { dpi = 150, limitMB, stopped, update, transform = convert, parallel = false },
) {
  // Two small independent raster jobs may share a slot. Large documents,
  // WASM codecs and password prompts always have the browser to themselves.
  const small = (job) =>
    /\.(jpe?g|png|webp)$/i.test(job.file.name) &&
    job.file.size <= 6 * 1024 ** 2 &&
    images.includes(job.target);
  const pending = jobs.filter((j) => j.target && !j.outputs.length);
  for (let i = 0; i < pending.length && !stopped(); ) {
    const first = pending[i++];
    const pair = parallel && small(first) && i < pending.length && small(pending[i]);
    const group = pair ? [first, pending[i++]] : [first];
    await Promise.all(group.map((job) => processJob(job, pair)));
  }
  async function processJob(job, pair) {
    await tick();
    if (stopped()) return;
    job.error = '';
    update(job, 'running');
    try {
      let workerOutput;
      if (
        pair &&
        transform === convert &&
        !original(job.file, job.target) &&
        typeof OffscreenCanvas !== 'undefined'
      ) {
        const { workerTask } = await import('../core/task.js');
        const result = await workerTask(new URL('./_batch-worker.js', import.meta.url), {
          file: job.file,
          target: job.target,
        }).catch(() => null);
        if (result?.blob)
          workerOutput = { name: baseName(job.file.name) + '.' + job.target, blob: result.blob };
      }
      const out =
        workerOutput || (await transform(job, dpi, (fraction, text) => update(job, 'running', text)));
      const results = normOutputs(out);
      if (!results.length || results.some((result) => !result.blob.size))
        throw new UserError(uiText('변환 결과가 비어 있습니다.'));
      if (limitMB !== undefined) {
        for (let i = 0; i < results.length; i++)
          results[i] = await fitOutput(results[i], limitMB, (_, message) => update(job, 'running', message));
      }
      job.outputs = results;
    } catch (e) {
      job.error = describeError(e);
    }
    update(job, job.error ? 'error' : 'done');
  }
}
