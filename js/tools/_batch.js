import { fitOutput } from './_batch-limit.js';
import { uiText } from '../lang.js';
import { kindOf } from '../core/file-actions.js';
import { imageFormats, baseName, describeError, extOf, normOutputs, tick, UserError } from '../core/files.js';

const images = ['jpg', 'png', 'webp'];
const pdfTools = {
  txt: 'pdf-to-text', docx: 'pdf-to-docx', pptx: 'pdf-to-pptx', xlsx: 'pdf-to-xlsx', hwpx: 'pdf-to-hwpx',
};

export function targets(file) {
  switch (kindOf(file)) {
    case 'hangul': return ['pdf', ...images, 'txt', 'docx', 'md', 'html', extOf(file.name) === 'hwp' ? 'hwpx' : 'hwp'];
    case 'pdf': return [...images, ...Object.keys(pdfTools), 'pdf'];
    case 'image': return ['pdf', ...imageFormats, 'hwpx'];
    default: return [];
  }
}

export function original(file, target) {
  const kind = kindOf(file);
  return kind === 'pdf' && target === 'pdf' ||
    kind === 'image' && imageFormats.includes(target) && extOf(file.name).replace(/^jpeg$/, 'jpg').replace(/^tif$/, 'tiff') === target;
}

export function usesPages(file, target) {
  return kindOf(file) === 'pdf' ? target !== 'pdf'
    : kindOf(file) === 'hangul' && !['hwp', 'hwpx'].includes(target);
}

export function usesDpi(file, target) {
  return usesPages(file, target) && (images.includes(target) || target === 'pdf' || target === 'pptx');
}

export function createJob(file) {
  const formats = targets(file);
  return { file, formats, target: formats[0], pages: '', outputs: [], error: '' };
}

// Hand off to the same lazy-loaded converters as the individual tools.
// A matching extension is an explicit pass-through, never an extra lossy encode.
export async function convert(job, dpi, progress) {
  const { file, target } = job;
  if (!targets(file).includes(target)) throw new UserError(uiText('지원 안 됨'));
  if (original(file, target)) return { name: file.name, blob: file, note: uiText('원본 유지') };
  const kind = kindOf(file);
  const pages = usesPages(file, target) ? job.pages : '';
  const run = async (id, options) => {
    const tool = (await import(`./${id}.js`)).default;
    return tool.run({ files: [file], opts: { pages, dpi, ...options }, progress });
  };
  if (kind === 'hangul') {
    if (target === 'hwp' || target === 'hwpx') {
      const { openHwp } = await import('./hwp-to-pdf.js');
      const { doc } = await openHwp(file);
      try {
        const bytes = target === 'hwp' ? doc.exportHwp() : doc.exportHwpx();
        if (!bytes.length) throw new UserError(uiText('한글 문서를 만들지 못했습니다.'));
        return { name: baseName(file.name) + '.' + target, bytes };
      } finally { doc.free(); }
    }
    return run('hwp-to-pdf', { output: target });
  }
  if (kind === 'pdf') {
    if (images.includes(target)) return run('pdf-to-image', { format: target, quality: 90 });
    return run(pdfTools[target], { mode: target === 'docx' ? 'rich' : 'text', layout: 'fidelity', size: 'page', notes: true, sheets: 'page', format: target });
  }
  if (target === 'hwpx') return run('image-to-hwpx', { caption: 'none', width: 140 });
  if (target === 'pdf') return run('image-to-pdf', { paper: 'A4', orient: 'auto', per: 1, margin: 10, fit: 'contain', quality: 'mid' });
  return run('image-convert', { format: target, quality: 90, bg: '#ffffff', svgScale: 2, max: 0 });
}

// Keep only completed outputs. A failed file or a stop request cannot discard
// another file's work. Run one converter at a time to limit peak canvas memory.
export async function runJobs(jobs, { dpi = 150, limitMB, stopped, update, transform = convert }) {
  for (const job of jobs) {
    if (stopped()) return;
    if (job.outputs.length || !job.target) continue;
    await tick();
    if (stopped()) return;
    job.error = '';
    update(job, 'running');
    try {
      const out = await transform(job, dpi, (fraction, text) => update(job, 'running', text));
      const results = normOutputs(out);
      if (!results.length || results.some(result => !result.blob.size)) throw new UserError(uiText('변환 결과가 비어 있습니다.'));
      if (limitMB !== undefined) {
        for (let i = 0; i < results.length; i++)
          results[i] = await fitOutput(results[i],limitMB,(_, message)=>update(job,'running',message));
      }
      job.outputs = results;
    } catch (e) {
      job.error = describeError(e);
    }
    update(job, job.error ? 'error' : 'done');
  }
}
