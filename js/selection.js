import { english } from './lang.js';
import { h, fill, icon } from './core/dom.js';
import { toolArt } from './core/tool-art.js';
import { goalResults } from './goals.js';
import { actionsFor, commonActions, selectionActions, fileGroups } from './core/file-actions.js';
import { fileChoices } from './core/file-choices.js';
import { getTool } from './registry.js';
import { searchCatalog } from './catalog.js';
import { groupFor } from './groups.js';

const t = (ko, en) => english ? en : ko;
const targets = new Map([
  ['pdf-to-docx','Word (DOCX)'], ['pdf-to-hwpx',t('한글 (HWPX)','HWPX')],
  ['pdf-to-image','JPG · PNG'], ['pdf-to-xlsx',t('표 → Excel','Tables to Excel')],
  ['pdf-to-pptx','PowerPoint'], ['pdf-to-text',t('본문 (TXT)','Text (TXT)')],
  ['extract-images',t('삽입 그림 추출','Embedded images')],
]);

const tasks = [
  ['convert', t('변환','Convert'), [
    'pdf-to-docx','pdf-to-hwpx','pdf-to-image','pdf-to-xlsx','pdf-to-pptx','pdf-to-text','extract-images',
    'image-to-pdf','image-to-hwpx','image-convert','image-ocr','ocr','batch-convert','word-batch','media-convert',
  ]],
  ['edit', t('편집','Edit'), [
    'edit','sign','fill','annotate','organize','extract-pages','delete-pages','rotate-pages','split','crop',
    'page-numbers','header-footer','watermark','resize','image-crop','image-rotate','image-resize','image-adjust',
    'image-scan','image-remove-bg','image-watermark','image-merge','image-split','collage','video-edit','audio-edit',
  ]],
  ['privacy', t('보호','Privacy'), [
    'share-check','redact','remove-metadata','protect','unlock','flatten','image-mosaic','image-exif',
  ]],
];

// Build eligibility once per selection. Searching must never hand off only the
// first file of a batch, even if that file matches the requested operation.
export function selectionPanel(files, go, clearQuery) {
  const defaults = actionsFor(files);
  const allowed = selectionActions(files, defaults);
  const tools = [...allowed].map(getTool);
  const panel = h('div', { class: 'start-choices' });
  const run = id => go(id, files.slice());
  const combined = files.length > 1 && allowed.has('workflow');
  const suggested = defaults.map(id => {
    const tool = getTool(id);
    return combined && id === 'workflow' ? { ...tool, title:t('PDF 한 개로 · 5MB 목표','One PDF · 5 MB target'),
      desc:t('순서대로 합치고 용량을 확인합니다. 목표는 바꿀 수 있어요.','Combine in order and check against an editable size limit.') } : tool;
  });
  function startSuggested(id) {
    if (!combined || id !== 'workflow') return run(id);
    go(id, files.slice(), new Map([[id, { product:'bounded', limitMB:5 }]]));
  }
  const tabs = h('div', { class: 'choice-tabs', role:'group', 'aria-label':t('작업 종류','Task type') });
  const area = h('div');
  const groups = tasks.map(([key, label, ids]) => [key, label, ids.filter(id => allowed.has(id))])
    .filter(([, ,ids]) => ids.length > 1);
  let current = 'top';
  let query = '';

  function directLinks(entries, search) {
    return h('div', { class:'choice-links' }, entries.map(tool =>
      h('a', { class:'tool-link', href:'#/' + tool.id, title:tool.desc,
        onclick(event) {
          if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.button) return;
          event.preventDefault();
          if (tool.settings) go(tool.id, files.slice(), new Map([[tool.id, tool.settings]]));
          else run(tool.id);
        } }, toolArt(tool.icon), h('span', null, search ? tool.title : targets.get(tool.id) || tool.title), search ? icon('arrowR') : null)));
  }

  function showTab(key) {
    current = key;
    for (const button of tabs.children) button.setAttribute('aria-pressed', String(button.dataset.task === key));
    const group = groups.find(([id]) => key === id);
    if (group) fill(area, directLinks(group[2].map(getTool), false));
    else if (defaults.length) fill(area, h('div', { class:'start-grid' },
      fileChoices(suggested, startSuggested, { files, home:true, limit:6 })));
    else fill(area, h('p', { role:'status' }, icon('info'), t(
      '이 선택으로는 아래 작업을 할 수 있어요. 다른 작업은 파일을 나눠 선택하세요.',
      'These tasks accept the whole selection. Select fewer files for other options.')),
      directLinks(commonActions(files).map(getTool), false));
  }
  if (defaults.length && groups.length) {
    for (const [key, label] of [['top',t('추천','Top picks')], ...groups]) {
      tabs.append(h('button', { type:'button', dataset:{ task:key }, onclick:() => showTab(key) }, label));
    }
  }
  function reset() {
    fill(panel, tabs.childElementCount ? tabs : h('h2', null,t('추천 작업','Suggested tasks')), area);
    showTab(current);
  }
  reset();

  function find(value) {
    if (!value) {
      if (query) reset();
      query = '';
      return null;
    }
    query = value;
    const hits = searchCatalog(tools, value, false, files);
    // Offer explicit subsets separately. Enter in the search field must never
    // run an action on only part of the current selection.
    const subsets = [];
    for (const [kind, members] of fileGroups(files)) {
      if (members.length === files.length || !['image','pdf'].includes(kind)) continue;
      const action = kind === 'pdf' ? 'compress' : 'image-compress';
      const match = goalResults([getTool(action)], value, members)?.[0];
      if (!match) continue;
      const label = kind === 'pdf' ? 'PDF' : t('사진','Image');
      const kb = match.settings.target ?? Math.round(match.settings.limitMB * 1000);
      const amount = kb < 1000 ? kb + ' KB' : kb / 1000 + ' MB';
      const count = english ? label + ' only (' + members.length + ') · ' + amount + ' each'
        : label + ' ' + members.length + (kind === 'pdf' ? '개만' : '장만') + ' · ' + (members.length > 1 ? '각 ' : '') + amount;
      subsets.push(h('button', { class:'btn btn-sm', type:'button',
        onclick:() => go(action, members.slice(), new Map([[action,match.settings]])) },
        count));
    }
    const title = english ? 'For this selection' : '선택한 파일로 할 수 있는 작업';
    fill(panel,
      h('div', { class:'choice-matches' },
        h('strong', { role:'status' }, title + ' · ' + hits.length),
        h('button', { type:'button', class:'text-button', onclick:clearQuery }, t('검색 지우기','Clear'))),
      hits.length ? directLinks(hits, true) : h('p', null, t('선택한 파일 모두에 맞는 검색 결과가 없어요.',
        'No match works with every selected file.')),
      subsets.length ? h('div', { class:'goal-subsets' }, subsets) : null);
    return new Set(hits.map(tool => groupFor(tool.id)?.id ?? tool.id));
  }
  return { panel, find };
}
