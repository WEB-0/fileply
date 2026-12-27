import { english } from '../lang.js';
import { h } from './dom.js';
import { compareFiles } from './visual-compare.js';

const t = (ko, en) => english ? en : ko;

// Input is in ascending output-page order. The same ranges can be edited
// in the OCR form, which understands comma-separated inclusive intervals.
export function pageRanges(pages) {
  const groups = [];
  for (let i = 0; i < pages.length; i++) {
    const start = pages[i];
    while (pages[i+1] === pages[i]+1) i++;
    groups.push(start === pages[i] ? String(start) : start + '-' + pages[i]);
  }
  return groups.join(', ');
}

export function pageReport(output, inputs, current, ctx) {
  const { spans, missing, unknown, total } = output.pageAudit;
  const label = t('글자 미감지 ', 'No text detected on ');
  const compare = page => compareFiles([output.beforeCompression, current()], true, page);
  const headline = missing.length
    ? label + missing.length + t('쪽',' pages')
    : t('글자 감지 ','Text on ') + (total-unknown.length) + ' / ' + total + t('쪽',' pages');
  const pageNumber = h('input', {type:'number', class:'inp', min:1, max:total, required:true,
    value:missing[0] || unknown[0] || 1, 'aria-label':t('비교할 쪽','Page to compare')});
  const controls = h('form', {class:'source-controls', onsubmit(e) {
    e.preventDefault();
    compare(pageNumber.valueAsNumber);
  }}, pageNumber, h('span',null,'/ ' + total),
  h('button',{type:'submit',class:'btn btn-sm'},t('압축 전후 비교','Compare compression')),
  missing.length && ctx?.go ? h('button',{type:'button',class:'btn btn-sm source-ocr',onclick() {
    const file = current();
    ctx.go('ocr',[file],new Map([
      ['ocr',{pages:pageRanges(missing)}],
      ['sourceLimit',{file, mb:output.limitMB}],
    ]));
  }}, t('미감지 쪽 OCR','OCR pages without text')) : null);
  const rows = spans.map(({first,last},index) => {
    const name = inputs[index].name;
    const range = first === last ? String(first) : first + '–' + last;
    return h('li',null,h('span',null,name),h('button',{type:'button',class:'link',
      'aria-label':t('압축 전후 비교 ','Compare compression ') + first + ' · ' + name,
      onclick() { pageNumber.value = first; compare(first); }
    },english ? 'p. ' + range : range + '쪽'));
  });
  return h('details',{class:'source-report review-inline'},
    h('summary',null,t('원본별 쪽 확인','Pages by source'),h('small',null,headline)),
    h('ol',null,rows),
    missing.length ? h('p',null,label + pageRanges(missing) + t('쪽','')) : null,
    unknown.length ? h('p',null,t('확인하지 못한 쪽 ','Unchecked pages ') + pageRanges(unknown)) : null,
    h('p',{class:'hint'}, t('쪽 번호를 누르면 해당 원본의 첫 쪽을 비교합니다. 사진과 빈 쪽도 글자가 없는 쪽에 포함돼요. OCR 실행 전 범위를 확인하세요.',
      'Choose a range to compare its first page. Photos and blank pages can have no text. Review the page selection before running OCR.')),
    controls);
}
