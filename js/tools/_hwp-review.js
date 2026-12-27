import { english } from '../lang.js';
import { h, fill } from '../core/dom.js';
import { tick } from '../core/files.js';

const t = (ko, en) => english ? en : ko;
const checks = {
  table: t('표의 셀 경계와 줄바꿈', 'Table borders and wrapping'),
  merged: t('병합 셀과 표의 읽는 순서', 'Merged cells and table reading order'),
  foot: t('각주 번호와 아래쪽 여백', 'Footnotes and bottom margins'),
  shape: t('그림과 도형 위치', 'Pictures and shapes'),
  edge: t('용지 밖으로 나간 글자나 개체', 'Text or objects outside the page'),
  orientation: t('용지 방향이 바뀌는 곳', 'Page orientation changes'),
  unknown: t('자동으로 확인하지 못한 쪽', 'Pages that could not be checked'),
};

export function pageChecks(tree, { w, h }) {
  const flags = new Set();
  function visit(node) {
    const { type, bbox: b, children = [] } = node;
    if (type === 'Table') {
      const cells = children.filter(c => c.type === 'Cell');
      // A table split across pages can also expose only some of its cells.
      flags.add(cells.length < node.rows * node.cols ? 'merged' : 'table');
    }
    if (type === 'FootnoteArea' || type === 'FnMarker') flags.add('foot');
    const shape = /^(Rect|Ellipse|Shape|Picture|Image|Polygon|Equation|Drawing)$/.test(type);
    if (shape) flags.add('shape');
    if (b && (shape || type === 'Table' || (type === 'TextRun' && node.text?.trim())) &&
        (b.x < -0.5 || b.y < -0.5 || b.x + b.w > w + 0.5 || b.y + b.h > h + 0.5)) flags.add('edge');
    children.forEach(visit);
  }
  visit(tree);
  return flags;
}

// Read one render tree at a time and only on request. Page references are
// source page numbers, including pages outside a user's current export range.
export function layoutReview(hw, list) {
  const output = h('div', { class:'hw-findings', role:'status' });
  const box = h('details', { class:'hw-review' },
    h('summary', null, t('저장 전 확인 · 문서 전체', 'Check layout · entire document')), output);
  let generation = 0, done = false;
  box.addEventListener('toggle', async () => {
    const id = ++generation;
    if (!box.open || done) return;
    const groups = new Map();
    const landscape = s => s.w > s.h;
    for (let i = 0; i < hw.count; i++) {
      if (i % 4 === 0) {
        output.textContent = t('확인 중 ', 'Checking ') + (i + 1) + ' / ' + hw.count;
        await tick();
      }
      if (id !== generation || !box.open || !box.isConnected) return;
      let flags;
      try { flags = pageChecks(JSON.parse(hw.doc.getPageRenderTree(i)), hw.sizes[i]); }
      catch { flags = new Set(['unknown']); }
      if (i && landscape(hw.sizes[i]) !== landscape(hw.sizes[i-1])) flags.add('orientation');
      for (const key of flags) {
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(i);
      }
    }
    const jump = i => h('button', { type:'button', class:'text-button', onclick() {
      list.children[i].scrollIntoView({ block:'nearest' });
    } }, english ? 'Page ' + (i+1) : (i+1) + '쪽');
    fill(output, h('p', null, t('원본과 비교할 부분을 표시해요. 모든 잘림이나 서식 차이를 감지할 수는 없어요.',
      'Compare these areas with the original. Some clipping or layout changes may go undetected.')),
    ...[...groups].map(([key, pages]) => h('div', { dataset:{ check:key } },
      h('strong', null, checks[key]), pages.slice(0,8).map(jump),
      pages.length > 8 ? '+' + (pages.length - 8) : null)),
    groups.size ? null : h('p',null,t('추가로 표시할 항목이 없어요.', 'No additional items flagged.')));
    done = true;
  });
  return box;
}
