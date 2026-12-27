import { mergeSearchOption } from './_hwp-search.js';
import { english, uiText, localize } from '../lang.js';
import { batchAccept, acceptFor, kindOf } from '../core/file-actions.js';
import { toFile, normOutputs, baseName, UserError, describeError } from '../core/files.js';
import { getTool } from '../registry.js';
import { optionsForm } from '../core/ui.js';
import { openDoc, pageText } from '../core/pdf.js';
import { byteLimit, limitField } from '../core/pdf-limit.js';

const bounded = o => o.product === 'bounded';
const t = (ko,en) => english ? localize(en) : ko;

async function checkPdf(result, before, expected, spans, stopped, progress) {
  const doc = await openDoc(result.blob);
  let withText = 0;
  const missing = [], unknown = [];
  try {
    if (expected && doc.numPages !== expected)
      throw new UserError(t('압축 후 쪽 수가 달라졌습니다. 원본을 확인하세요.', 'Page count changed after compression. Check the original.'));
    for (let i=1; i<=doc.numPages; i++) {
      if (stopped()) throw new DOMException('Cancelled', 'AbortError');
      progress(i / doc.numPages, t('결과 확인 중 ', 'Checking output ') + i + ' / ' + doc.numPages);
      try {
        if ((await pageText(doc, i)).trim()) withText++;
        else missing.push(i);
      } catch { unknown.push(i); }
    }
    const pages = english ? doc.numPages + ' pages · Text on ' + withText + ' pages'
      : '전체 ' + doc.numPages + '쪽 · 글자 감지 ' + withText + '쪽';
    const unverified = unknown.length ? (english ? ' · Unchecked pages ' + unknown.length : ' · 확인 불가 ' + unknown.length + '쪽') : '';
    result.pageAudit = { total:doc.numPages, missing, unknown,
      spans:spans || [{first:1, last:doc.numPages}] };
    result.review = [pages + unverified, result.overLimit && result.tip].filter(Boolean).join(' · ');
    result.beforeCompression = before;
  } finally { await doc.destroy(); }
}

// Stage options come from the same definitions as the individual tools.
export function plan(files, opts) {
  const stages = [];
  for (const [i, f] of files.entries()) {
    if (kindOf(f) === 'slides-export') stages.push({ id: 'slides-export', at: i });
  }
  if (files.length > 1 || ['image', 'hangul'].includes(kindOf(files[0]))) stages.push({ id:'merge', options:{ searchable:bounded(opts) && !!opts.searchable } });
  if (bounded(opts)) {
    byteLimit(opts.limitMB);
    stages.push({ id: 'compress', options: { mode: 'target', limitMB: opts.limitMB } });
    return stages;
  }
  const tasks = {
    g: opts.gray && {id:'grayscale',options:{mode:'gray'}},
    n: opts.per>1 && {id:'nup',options:{per:opts.per,margin:12}},
    p: opts.number && {id:'page-numbers'},
    c: opts.compress && {id:'compress'},
  };
  const order=typeof opts.order==='string' && [...opts.order].sort().join('')==='cgnp' ? opts.order : 'gnpc';
  for(const id of order)if(tasks[id])stages.push(tasks[id]);
  if (opts.format === 'pptx') stages.push({ id: 'pdf-to-pptx' });
  if (['png', 'jpg'].includes(opts.format)) stages.push({ id: 'pdf-to-image', options: { format: opts.format } });
  return stages;
}

export default {
  canStop:true,
  replaceInput:true,
  help: english ? [
    "Add photos, Hangul documents, PDFs or presentations. Arrange the files in the order they should appear.",
    "Choose grayscale, pages per sheet, page numbers or compression. Numbering applies to the finished sheets.",
    "Choose a final format and run. Use Save settings to reuse the combination.",
  ] : [
    "사진·한글·PDF·발표 파일을 넣고 순서를 맞추세요. 각 자료를 PDF로 바꿔 하나로 합칩니다.",
    "흑백, 모아 찍기, 쪽 번호, 압축 중 필요한 작업을 고르세요. 모아 찍기를 마친 종이 한 장마다 번호가 붙습니다.",
    "최종 형식을 고르고 실행하세요. 자주 쓰는 조합은 설정 저장으로 다시 쓸 수 있습니다.",
  ],
  accept: batchAccept + ',' + acceptFor('slides-export'),
  multiple: true,
  dropHint: 'PDF · HWP · HWPX · PPT · PPTX · PPSX · JPG · PNG · WebP',
  action: english ? localize('Run tasks') : '한 번에 실행',
  options: [
    { id: 'product', type: 'seg', label: t('작업 방식','Task'),
      choices: [['custom', t('직접 설정','Custom')], ['bounded',t('PDF 한 개로','One PDF')]] },
    limitField(bounded),
    mergeSearchOption(bounded),
    { type: 'note', showIf: bounded, label: t(
      '목록 순서대로 합친 뒤 용량과 쪽 수를 확인합니다. 슬라이드는 쪽 그림으로 들어갑니다.',
      'Combine in list order and check size and pages. Slides become page images.') },
    ...[
      {
        type: 'note',
        label: english ? localize('First combine inputs in list order.') : '목록 순서대로 자료를 먼저 합칩니다.',
      },
      {
        id: 'gray',
        type: 'check',
        label: english ? localize('Grayscale (flattens text)') : '흑백으로 변환 (글자도 이미지로)',
      },
      {
        id: 'per',
        type: 'seg',
        label: english ? localize('Pages per sheet') : '한 장에 담을 쪽 수',
        choices: [
          [1, english ? localize('Original') : '그대로'],
          [2, english ? localize('2 up') : '2쪽'],
          [4, english ? localize('4 up') : '4쪽'],
        ],
      },
      { id: 'number', type: 'check', label: uiText('쪽 번호 넣기'), default: true },
      { id: 'compress', type: 'check', label: english ? localize('Compress photos') : '사진 용량 줄이기', default: true },
      {id:'order',type:'order',default:'gnpc',label:t('실행 순서','Task order'),
       hint:t('켜 둔 작업만 이 순서로 실행해요. 쪽 번호를 모아 찍기 앞으로 옮기면 원래 쪽마다 번호를 붙여요.','Only active tasks run. Put numbering before layout to number each original page.'),
       choices:[['g',t('흑백','Grayscale')],['n',t('모아 찍기','Pages per sheet')],['p',t('쪽 번호','Page numbers')],['c',t('사진 압축','Compress photos')]]},
      {
        id: 'format',
        type: 'select',
        label: english ? localize('Final format') : '최종 형식',
        choices: [
          ['pdf', 'PDF'],
          ['pptx', 'PowerPoint (PPTX)'],
          ['jpg', 'JPG'],
          ['png', 'PNG'],
        ],
      },
      { type: 'note', label: t('한글과 슬라이드는 그림으로 합치고 PPTX에는 쪽마다 그림을 넣습니다. 인쇄 전 결과를 확인하세요.',
        'Hangul and slide inputs, and PPTX output, use page images. Check the result before printing.') },
    ].map(field => ({ ...field, showIf: o => !bounded(o) })),
  ],
  resultNote: results => results[0]?.review,
  async run({ files, opts, progress:report, ctx, signal }) {
    const stopped = () => signal?.aborted || ctx?.active === false;
    const progress = (...args) => {
      if (stopped()) throw new DOMException('Stopped','AbortError');
      report(...args);
    };
    const stages = plan(files, opts);
    const verify = bounded(opts);
    const steps = stages.length + (verify ? 1 : 0);
    let expected, before, spans, imagePages;
    if (!stages.length)
      throw new UserError(
        english ? 'Select a task or a different format.' : '작업을 선택하거나 최종 형식을 바꿔 주세요.',
      );
    let inputs = files.slice(),
      results;
    for (const [i, stage] of stages.entries()) {
      const tool = getTool(stage.id);
      const label = i + 1 + ' / ' + steps + ' · ' + tool.title;
      progress(i / steps, label);
      if (verify && stage.id === 'compress') before = inputs[0];
      try {
        const def = (await import('./' + (tool.mod || stage.id) + '.js')).default;
        const step = { ...ctx, id: tool.id, info: tool, preset: tool.preset || {} };
        const fields = typeof def.options === 'function' ? def.options(step) : def.options;
        const values = optionsForm(fields || [], step.preset).values;
        const out = await def.run({
          files: stage.at === undefined ? inputs : [inputs[stage.at]],
          opts: { ...values, ...stage.options },
          ctx: step, signal,
          progress: (p) => progress((i + (p || 0)) / steps, label),
        });
        results = normOutputs(out);
        if (!results.length) throw new UserError(uiText('만들어진 결과가 없습니다.'));
        if (stage.id === 'merge') {
          expected = results[0].pageCount;
          spans = results[0].spans;
          imagePages = results[0].imagePages;
        }
        if (stage.at !== undefined) inputs[stage.at] = toFile(results[0]);
        else inputs = results.map(toFile);
      } catch (err) {
        if (err?.name === 'AbortError') throw err;
        const issue = new UserError(label + ' — ' + describeError(err));
        if (stage.id === 'merge') issue.inputIndex = err.inputIndex;
        else if (stage.at !== undefined) issue.inputIndex = stage.at;
        throw issue;
      }
    }
    if (verify) {
      results[0].imagePages = imagePages;
      results[0].limitMB = opts.limitMB;
      await checkPdf(results[0], before, expected, spans, stopped, (p,m) => progress((stages.length + p) / steps,m));
    }
    const base = baseName(files[0].name) + (english ? '_combined' : '_묶음');
    return results.map((out, i) => ({
      ...out,
      name: base + (results.length > 1 ? '_' + (i + 1) : '') + '.' + (verify ? 'pdf' : opts.format),
    }));
  },
};
