import { english } from '../lang.js';
import { byteLimit } from '../core/pdf-limit.js';
import { extOf, normOutputs, toFile } from '../core/files.js';

const t = (ko,en) => english ? en : ko;

// Only re-encode a known still format. Preserve animations, layers and office
// documents. Every output is checked, even if the format is check-only.
export async function fitOutput(output, limitMB, progress) {
  const cap = byteLimit(limitMB);
  const ext = extOf(output.name);
  let best = output;
  const original = output.blob.size;
  if (original > cap) {
    const id = ext === 'pdf' ? 'compress' : ['jpg','jpeg'].includes(ext) ? 'image-compress' : null;
    if (id) {
      const converter = (await import('./'+id+'.js')).default;
      const opts = { mode:'target', limitMB, target:cap/1000, format:'keep', max:0 };
      const [candidate] = normOutputs(await converter.run({files:[toFile(output)],opts,progress}));
      if (candidate.blob.size > 0 && candidate.blob.size < original)
        best = {name:output.name, blob:candidate.blob};
    }
  }
  const excess = best.blob.size - cap;
  const detail = excess > 0
    ? excess.toLocaleString() + t(' B 초과',' B over')
    : best === output ? t('한도 이내','Within limit') : t('용량 줄임','Reduced');
  const note = [best.note,best.blob.size.toLocaleString()+' B / '+limitMB+' MB',detail].filter(Boolean).join(' · ');
  return { ...best, overLimit:excess > 0, note, ...(ext === 'pdf' ? { limitMB } : {}) };
}
