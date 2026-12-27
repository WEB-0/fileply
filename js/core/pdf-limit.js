import { english } from '../lang.js';
import { kbBytes, UserError } from '../core/files.js';

const t = (ko,en) => english ? en : ko;

export function limitField(showIf, perFile = false) {
  return {
    id: 'limitMB', type: 'number', min: 0.001, max: 10000, step: 0.001, default: 5, required: true,
    unit: 'MB', showIf,
    label: perFile ? t('파일당 최대 용량','Maximum per file') : t('최종 PDF 최대 용량','Maximum PDF size'),
    hint: t('500KB는 0.5로 입력하세요. 글자를 유지하며 사진만 줄입니다.',
      'Enter 0.5 for 500 KB. Only photos are compressed to keep text selectable.'),
  };
}

export function byteLimit(mb) {
  const kb = Math.round(mb * 1000);
  if (!Number.isFinite(mb) || kb < 1 || kb > 10000000 || mb !== kb / 1000)
    throw new UserError(t('0.001~10000MB 범위에서 소수점 세 자리까지 입력하세요.',
      'Enter 0.001 to 10000 MB with up to three decimal places.'));
  return kbBytes(kb);
}

export function sizeReport(size, mb) {
  const limit = byteLimit(mb);
  const overLimit = size > limit;
  const exact = size.toLocaleString() + ' B / ' + mb + ' MB';
  const difference = (size - limit).toLocaleString() + ' B';
  return { overLimit, note:overLimit
    ? exact + ' · ' + (english ? 'Over by ' + difference : difference + ' 초과')
    : exact };
}

// Carry the selected budget on the result, never on the file name or a global preference.
export function recheckPdf(output, limitMB) {
  if (limitMB == null) return output;
  const { overLimit, note } = sizeReport(output.blob?.size ?? output.bytes.byteLength, limitMB);
  return { ...output, limitMB, overLimit, compressTarget:overLimit ? limitMB : undefined,
    note:[output.note, note].filter(Boolean).join(' · ') };
}

export function pdfDrafts(tool, file, mb, drafts = new Map()) {
  if (mb != null) {
    if (tool === 'ocr' || tool === 'redact') drafts.set('sourceLimit', { file, mb });
    if (tool === 'compress') drafts.set('compress', { mode:'target', limitMB:mb });
  }
  return drafts;
}

export function sourceLimit(ctx, file) {
  const target = ctx?.modeDrafts?.get('sourceLimit');
  return target?.file === file ? target?.mb : undefined;
}

// Always start from the source. Stop at the first quality level that fits.
// If none fits, keep the smallest real output including the original.
export async function fitPdf(file, mb, attempt) {
  const limit = byteLimit(mb);
  let best = { name: file.name, blob: file }, size = file.size;
  const levels = ['low','mid','high'];
  for (const [index, level] of levels.entries()) {
    if (size <= limit) break;
    const candidate = await attempt(level, index, levels.length);
    const length = candidate.bytes?.length ?? candidate.blob.size;
    if (length > 0 && length < size) {
      best = candidate;
      size = length;
    }
    if (candidate.noPhotos) break;
  }
  const { overLimit, note:summary } = sizeReport(size, mb);
  const note = summary + (!overLimit && best.blob === file ? t(' · 원본 유지',' · Original kept') : '');
  const tip = overLimit
    ? t('글자와 사진의 최소 화질을 유지하면서 목표에 맞출 수 없어요. 가장 작은 결과를 받거나 한도를 높이세요.',
      'The limit could not be met while keeping text and minimum photo quality. Download the smallest result or raise the limit.')
    : best.tip;
  return { ...best, note, tip, overLimit, limitMB:mb };
}
