import { english, localize } from './lang.js';
import { h, fill, icon } from './core/dom.js';
import { goalResults } from './goals.js';
import { actionsFor, commonActions, selectionActions, fileGroups } from './core/file-actions.js';
import { fileChoices } from './core/file-choices.js';
import { getTool, toolTitle } from './registry.js';
import { searchCatalog } from './catalog.js';
import { groupFor } from './groups.js';
import { toolArt } from './core/tool-art.js';

// Keep the outcome visible on touch screens as well as with a mouse.
function taskContent(symbol, title, description) {
  return [toolArt(symbol), h('span', { class:'choice-copy' },
    h('strong', null, title), h('small', null, description)), icon('arrowR', 'start-arrow')];
}

const t = (ko, en) => english ? localize(en) : ko;
const targets = new Map([
  ['pdf-to-docx','Word (DOCX)'], ['pdf-to-hwpx',t('한글 (HWPX)','HWPX')],
  ['pdf-to-image','JPG · PNG'], ['pdf-to-xlsx',t('표 → Excel','Tables to Excel')],
  ['pdf-to-pptx','PowerPoint'], ['pdf-to-text',t('본문 (TXT)','Text (TXT)')],
  ['extract-images',t('삽입 그림 추출','Embedded images')],
]);

const tasks = [
  ['convert', t('변환','Convert'), [
    'pdf-to-docx','pdf-to-hwpx','pdf-to-image','pdf-to-xlsx','pdf-to-pptx','pdf-to-text','extract-images',
    'image-to-pdf','image-to-hwpx','image-convert','image-gif','image-ocr','ocr','batch-convert','word-batch','media-convert','video-gif',
    'hwp-to-pdf','hwp-batch','hwp-extract','hwp-mailmerge','photo-report',
  ]],
  ['edit', t('편집','Edit'), [
    'edit','pdf-text-edit','sign','fill','annotate','organize','extract-pages','delete-pages','rotate-pages','split','crop',
    'hwp-edit','hwp-manage','hwp-replace','hwp-merge','hwp-split','hwp-mailmerge','photo-report','ai-cutout','ai-enhance',
    'page-numbers','header-footer','watermark','resize','image-crop','image-rotate','image-resize','image-adjust',
    'image-scan','image-remove-bg','image-watermark','image-merge','image-split','collage','video-edit','audio-edit','batch-rename','official-rename',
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
  const suggested = defaults.map(getTool);
  const types = fileGroups(files);

  function description(tool) {
    if (tool.id === 'share-check') {
      if (types.size === 1 && types.has('image')) return t('사진의 위치 정보와 용량 확인','Check location data and file size');
      if (types.size === 1 && types.has('pdf')) return t('문서 정보와 본문 속 개인정보 확인','Check metadata and sensitive text');
      return t('파일 이름과 용량 확인','Review file names and sizes');
    }
    return tool.desc;
  }

  // Apply these labels after grouping. A direct format link keeps its exact destination.
  function renderTask(tool) {
    const { id, title, icon:symbol } = tool;
    if (combined && id === 'workflow') return taskContent(symbol,
      t('합치고 용량 줄이기','Merge and compress'),
      t('PDF 1개 · 목표 용량 5MB, 변경 가능','One PDF with an adjustable 5 MB target'));
    if (id === 'merge' && files.length > 1) return taskContent(symbol,
      t('PDF 하나로 합치기','Merge into one PDF'),
      t('파일 ' + files.length + '개를 원하는 순서로 묶기',localize('Combine @1 files in any order').replace('@1', files.length)));
    if (id === 'batch-convert' && files.length > 1) return taskContent(symbol,
      t('파일별로 변환하기','Convert separately'),
      t('파일마다 저장 형식을 따로 선택','Choose a format for each file'));
    if (id === 'image-compress') return taskContent(symbol,
      t('사진 용량 줄이기','Compress photos'),
      t('목표 용량 설정, 크기나 형식 변경','Set a size limit, resize or convert'));
    if (id === 'hwp-to-pdf') return taskContent(symbol,
      t('한글 문서 변환','Convert HWP or HWPX'),
      t('미리 보고 PDF·Word·이미지로 저장','Preview and save as PDF, Word or images'));
    if (id === 'pdf-to-image') return taskContent(symbol, title,
      t('Word·한글·이미지 등으로 변환','Convert to Word, HWPX, images and more'));
    if (id === 'compress') return taskContent(symbol, title,
      t('화질이나 목표 용량 지정','Set quality or target size'));
    if (id === 'merge') return taskContent(symbol, title,
      t('합칠 문서나 사진을 더 넣기','Add more documents or photos'));
    return taskContent(symbol, title, description(tool));
  }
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
      h('a', { class:'tool-link', href:'#/' + tool.id,
        onclick(event) {
          if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.button) return;
          event.preventDefault();
          if (tool.settings) go(tool.id, files.slice(), new Map([[tool.id, tool.settings]]));
          else run(tool.id);
        } }, taskContent(tool.icon, search ? toolTitle(tool) : targets.get(tool.id) || toolTitle(tool), description(tool)))));
  }

  function showTab(key) {
    current = key;
    for (const button of tabs.children) button.setAttribute('aria-pressed', String(button.dataset.task === key));
    const group = groups.find(([id]) => key === id);
    if (group) fill(area, directLinks(group[2].map(getTool), false));
    else if (defaults.length) fill(area, h('div', { class:'start-grid' },
      fileChoices(suggested, startSuggested, { files, renderTask, limit:6 })));
    else {
      const hint = types.size > 1
        ? t('파일 종류를 하나만 고르면 그 형식에 맞는 작업도 보여요.', 'Select a file type to see more tasks for those files.')
        : files.length > 1
          ? t('파일을 하나만 남기면 개별 작업도 볼 수 있어요.', 'Select one file to see individual tasks.')
          : t('이 형식은 바로 편집할 수 없어요.', 'This format cannot be edited here.');
      fill(area, h('p', {role:'status'}, icon('info'), hint), directLinks([...commonActions(files), 'batch-rename'].map(getTool), false));
    }
  }
  if (defaults.length && groups.length) {
    for (const [key, label] of [['top',t('추천','Top picks')], ...groups]) {
      tabs.append(h('button', { type:'button', dataset:{ task:key }, onclick:() => showTab(key) }, label));
    }
  }
  function reset() {
    const heading = !defaults.length && files.length > 1 ? t('함께 할 수 있는 작업','Tasks for all files')
      : tabs.childElementCount ? t('작업 선택','Choose a task') : t('추천 작업','Suggested tasks');
    fill(panel, h('div', { class:'choice-head' }, h('h2', null, heading), tabs.childElementCount ? tabs : null), area);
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
    for (const [kind, members] of types) {
      if (members.length === files.length || !['image','pdf','hangul'].includes(kind)) continue;
      const action = {pdf:'compress',image:'image-compress',hangul:'hwp-manage'}[kind];
      const match = goalResults([getTool(action)], value, members)?.[0];
      if (!match) continue;
      const label = kind === 'pdf' ? 'PDF' : kind === 'hangul' ? t('한글','HWP') : t('사진','Image');
      const kb = match.settings.target ?? Math.round(match.settings.limitMB * 1000);
      const amount = kb < 1000 ? kb + ' KB' : kb / 1000 + ' MB';
      const count = english ? label + ' only (' + members.length + ') · ' + amount + ' each'
        : label + ' ' + members.length + (kind === 'image' ? '장만' : '개만') + ' · ' + (members.length > 1 ? '각 ' : '') + amount;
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
