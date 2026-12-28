import { h, fill, icon } from '../core/dom.js';
import { dropzone } from '../core/ui.js';
import { download, fmtBytes, describeError } from '../core/files.js';
import { zipCopies } from '../core/disk-zip.js';
import { inferRule, letters, nameParts, planNames } from '../core/name-cleanup.js';
import { english, localize } from '../lang.js';

const t = (ko, en) => english ? localize(en) : ko;
const button = (label, onclick, cls = 'btn btn-sm') => h('button', { type: 'button', class: cls, onclick }, label);
const select = (label, choices, onchange) => h('select', { class: 'inp', 'aria-label': label, onchange },
  choices.map(([value, text]) => h('option', { value }, text)));
const field = (label, ...kids) => h('label', { class: 'rn-field' }, label, ...kids);
const hint = (...text) => h('p', { class: 'rn-hint' }, ...text);
const modes = [
  ['official', t('공문 자동 정리', 'Korean documents')],
  ['range', t('범위 선택', 'Select a range')],
  ['manual', t('직접 설정', 'Custom rules')],
];

function describe(side, left) {
  if (!side) return '';
  const label = left ? t('앞', 'Start') : t('뒤', 'End');
  if (side.type === 'route') return t('뒤 · 공문 정보 제거', 'End · remove routing stamp');
  if (side.type === 'group') return t('뒤 · 마지막 괄호 제거', 'End · remove last group');
  const v = side.value === ' ' ? t('공백', 'Space') : '“' + side.value + '”';
  if (side.type === 'count') return label + ' · ' + side.value + t('글자', ' characters');
  if (side.type === 'literal') return label + ' · ' + v;
  if (!english) return (left ? '앞에서 ' : '뒤에서 ') + side.nth + '번째 ' + v + '까지 삭제';
  return label + ' · ' + v + ' × ' + side.nth;
}

export default {
  multiple: true,
  accept: '',
  help: [
    t('공문은 기관명_제목 (학교-번호 (본문)) 형식에서 제목과 붙임 정보를 남깁니다.', 'Recognizes Korean official document names with a sender, subject and routing stamp.'),
    t('범위 선택에서 대표 파일을 고르고 남길 부분을 드래그하세요. 구분자가 다르면 글자 수 기준을 써 보세요.', 'Choose a sample and drag across the text to keep. Try character counts when separators differ.'),
    t('직접 설정에서는 구분자도 함께 지웁니다. 입력한 글자는 정규식 없이 그대로 찾습니다.', 'Custom cuts include the separator. Find and replace uses literal text.'),
    t('변경되지 않은 파일도 ZIP에 들어갑니다. 뺄 파일은 목록에서 지우세요.', 'The ZIP includes unchanged files. Remove any files you do not want.'),
  ],
  mount(root, ctx) {
    let files = [], rows = [], mode = 'official', sample, range, page = 0, job;
    const perPage = 50;
    const view = h('div', { class: 'rn' });
    const zone = dropzone({ multiple: true, onFiles: add,
      title: t('이름을 바꿀 파일을 여기에 놓으세요', 'Drop files to rename'),
      hint: t('여러 파일을 한 번에 선택할 수 있습니다. 원본과 확장자는 유지됩니다.', 'Select multiple files. Originals and extensions are preserved.') });
    const clear = button(t('목록 비우기', 'Clear list'), () => { files = []; refresh(); }, 'text-button');
    const total = h('strong');
    const bar = h('div', { class: 'rn-bar' }, zone, total);
    const tabs = modes.map(([id, text]) => button(text, () => switchMode(id), 'rn-mode'));
    const nav = h('div', { class: 'rn-tabs', role: 'group', 'aria-label': t('변경 방식', 'Rename mode') }, tabs);
    const flags = {};
    function toggle(id, text) {
      flags[id] = h('input', { type: 'checkbox', checked: true, onchange: update });
      return h('label', null, flags[id], text);
    }
    const demo = h('div', { class: 'rn-example' });
    const auto = h('div', { class: 'rn-pane' }, demo,
      h('div', { class: 'rn-checks' },
        toggle('sender', t('발신기관 제거', 'Remove sender')),
        toggle('route', t('수신기관·문서번호 제거', 'Remove recipient and number')),
        toggle('body', t('본문 표시 제거', 'Remove body label')),
        toggle('attachments', t('붙임 번호 유지', 'Keep attachment labels'))),
      hint(t('공문 형식이 아닌 파일은 그대로 둡니다. 다른 형식은 범위 선택이나 직접 설정을 이용하세요.', 'Other names stay unchanged. Use range selection or custom rules for other formats.')));

    const picker = select(t('대표 파일', 'Sample file'), [], () => {
      sample = files[picker.selectedIndex];
      resetRange();
      update();
    });
    const operation = select(t('선택한 부분', 'Selected text'), [
      ['keep', t('선택 영역 남기기', 'Keep selection')], ['remove', t('선택 영역 지우기', 'Remove selection')],
    ], update);
    const strategy = select(t('적용 기준', 'Match by'), [
      ['auto', t('구분자 자동 인식', 'Detect separators')], ['count', t('같은 글자 수', 'Character count')],
    ], update);
    const example = h('textarea', { class: 'rn-example-name inp', rows: 2, readOnly: true, spellcheck: false,
      'aria-label': t('대표 파일명에서 범위 선택', 'Select text in the sample name'),
      onselect: capture, onkeydown: moveSelection, onkeyup: capture, onpointerup: capture });
    const inferred = h('div', { class: 'rn-inferred', role: 'status' });
    const dragHint = hint();
    const rangePane = h('div', { class: 'rn-pane' },
      field(t('대표 파일', 'Sample file'), picker),
      h('div', { class: 'rn-fields' }, operation, strategy),
      dragHint, example, inferred);
    // Chrome does not consistently move a caret in a read-only textarea.
    function moveSelection(e) {
      if (e.altKey || !['Home', 'End', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      e.preventDefault();
      const { value, selectionStart: a, selectionEnd: b, selectionDirection } = example;
      const backwards = selectionDirection === 'backward';
      const anchor = backwards ? b : a;
      const pos = backwards ? a : b;
      let target;
      if (e.key === 'Home') target = 0;
      else if (e.key === 'End') target = value.length;
      else if (e.key === 'ArrowLeft') target = !e.shiftKey && a !== b ? a : pos - (letters(value.slice(0, pos)).at(-1)?.length || 0);
      else target = !e.shiftKey && a !== b ? b : pos + (letters(value.slice(pos))[0]?.length || 0);
      if (e.shiftKey) example.setSelectionRange(Math.min(anchor, target), Math.max(anchor, target), target < anchor ? 'backward' : 'forward');
      else example.setSelectionRange(target, target);
      capture();
    }
    function capture() {
      const { selectionStart: a, selectionEnd: b } = example;
      if ((!range && a === b) || (range?.[0] === a && range?.[1] === b)) return;
      range = a === b ? null : [a, b];
      update();
    }
    function resetRange() {
      range = null;
      example.value = sample ? nameParts(sample.name).stem : '';
      example.setSelectionRange(0, 0);
    }
    function selectionRule() {
      const remove = operation.value === 'remove';
      dragHint.textContent = remove
        ? t('지울 부분을 드래그하세요. 중간을 고르면 같은 문구가 한 번만 나올 때 지웁니다.', 'Drag to remove. An interior selection removes a unique matching phrase.')
        : t('남길 부분을 드래그하세요. 확장자는 자동으로 유지됩니다.', 'Drag over the text to keep. Extensions are preserved.');
      const rule = range && inferRule(example.value, ...range, { remove, count: strategy.value === 'count' });
      fill(inferred);
      strategy.disabled = !!rule?.find;
      if (!rule) return null;
      const label = rule.find ? t('삭제할 문구 ', 'Remove phrase ') + '“' + rule.find + '”'
        : [describe(rule.left, true), describe(rule.right, false)].filter(Boolean).join('     /     ');
      fill(inferred, hint(label));
      return rule;
    }

    const text = placeholder => h('input', { type: 'text', class: 'inp', maxLength: 255, autocomplete: 'off', placeholder, oninput: update });
    function cut(left) {
      const title = left ? t('앞부분', 'Start') : t('뒷부분', 'End');
      const type = select(title, [
        ['marker', left ? t('첫 구분자까지', 'Through first separator') : t('마지막 구분자부터', 'From last separator')],
        ['count', t('글자 수', 'Character count')],
        ['literal', t('일치하는 문구만', 'Exact text at edge')],
      ], () => {
        input.value = '';
        input.type = type.value === 'count' ? 'number' : 'text';
        input.placeholder = type.value === 'count' ? '0' : type.value === 'literal' ? title : left ? '_' : '(';
        update();
      });
      const input = text(left ? '_' : '(');
      input.min = 0;
      input.step = 1;
      input.setAttribute('aria-label', title + t(' 기준값', ' value'));
      return {
        el: h('div', { class: 'rn-cut' }, field(title + t(' 삭제', ' cut'), type), input),
        read: () => !input.value ? null : { type: type.value, value: type.value === 'count' ? input.valueAsNumber : input.value.normalize('NFC') },
      };
    }
    const left = cut(true), right = cut(false);
    const find = text(''), replace = text(t('비우면 삭제', 'Leave blank to delete'));
    const prefix = text(''), suffix = text('');
    const manual = h('div', { class: 'rn-pane' },
      h('div', { class: 'rn-fields' }, left.el, right.el,
        field(t('찾을 글자', 'Find'), find), field(t('바꿀 글자', 'Replace with'), replace),
        field(t('앞에 추가', 'Prefix'), prefix), field(t('뒤에 추가', 'Suffix'), suffix)),
      hint(t('필요한 칸만 채우세요. 구분자도 함께 지웁니다. 기준이 맞지 않거나 이름이 비면 원래 이름을 유지합니다.', 'Fill only the fields you need. Cuts include separators. Unmatched or empty results keep their original names.')));
    function readRule() {
      if (mode === 'range') return selectionRule();
      if (mode === 'manual') return { mode, left: left.read(), right: right.read(),
        find: find.value.normalize('NFC'), replace: replace.value, prefix: prefix.value, suffix: suffix.value };
      return { mode, sender: !flags.sender.checked, route: !flags.route.checked, body: !flags.body.checked,
        attachments: flags.attachments.checked };
    }

    const stats = h('span', { class: 'rn-stats', role: 'status' });
    const table = h('div', { class: 'rn-table' });
    const pages = h('div', { class: 'rn-pages' });
    const notice = h('p', { class: 'rn-hint', role: 'status' });
    const save = button([icon('download'), t('새 이름으로 ZIP 저장', 'Save renamed ZIP')], saveCopies, 'btn btn-primary rn-save');
    const stop = button(t('중지', 'Stop'), () => job?.abort());
    stop.hidden = true;
    const preview = h('section', { class: 'rn-preview' },
      h('div', { class: 'rn-row rn-title' }, h('h2', null, t('변경 미리보기', 'Preview')), stats, clear),
      table, pages,
      h('div', { class: 'rn-row rn-actions' },
        h('div', null, hint(t('변경 없는 파일도 포함합니다. 같은 이름에는 번호가 붙습니다.', 'Includes unchanged files. Duplicates are numbered.')), notice),
        save, stop));
    const settings = h('div', { class: 'rn-settings' }, nav, auto, rangePane, manual);
    const content = h('div', { class: 'rn-content' }, bar, settings);
    view.append(content, preview);
    root.append(view);
    ctx.currentFiles = () => files.slice();
    ctx.onCleanup(() => { job?.abort(); files = []; rows = []; });
    function switchMode(id) {
      mode = id;
      tabs.forEach((b, i) => b.setAttribute('aria-pressed', String(modes[i][0] === id)));
      auto.hidden = id !== 'official';
      rangePane.hidden = id !== 'range' || !files.length;
      manual.hidden = id !== 'manual';
      page = 0;
      if (!files.length) zone.querySelector('.dz-hint').textContent = id === 'range'
        ? t('파일을 넣고 대표 파일에서 남길 부분을 드래그하세요.', 'Add files and drag across the text to keep in one example.')
        : t('여러 파일을 한 번에 선택할 수 있습니다. 원본과 확장자는 유지됩니다.', 'Select multiple files. Originals and extensions are preserved.');
      update();
    }
    function add(incoming) {
      if (job) return;
      files = [...new Set([...files, ...incoming])];
      refresh();
    }
    function refresh() {
      if (!files.includes(sample)) {
        sample = files[0];
        resetRange();
      }
      fill(picker, files.map((f, i) => h('option', { value: i }, (i + 1) + '. ' + f.name)));
      picker.selectedIndex = files.indexOf(sample);
      const empty = !files.length;
      view.classList.toggle('rn-empty', empty);
      total.hidden = preview.hidden = empty;
      total.textContent = files.length + t('개', ' files') + ' · ' + fmtBytes(files.reduce((n, f) => n + f.size, 0));
      zone.querySelector('.dz-title').textContent = empty
        ? t('이름을 바꿀 파일을 여기에 놓으세요', 'Drop files to rename') : t('파일 추가', 'Add files');

      switchMode(mode);
    }
    function update() {
      const rule = readRule();
      rows = planNames(files, rule);
      if (mode === 'official') {
        const name = '교육지원청_동아리 운영 계획(수정안) (여의도중-124 (본문)).hwp';
        fill(demo, h('span', null, name), icon('arrowR'), h('b', null, planNames([{name}], rule)[0].name));
      }
      if (mode === 'range' && rule) {
        inferred.append(h('strong', null, icon('arrowR'), rows[picker.selectedIndex].name));
      }
      const changed = rows.filter(r => r.changed).length;
      const numbered = rows.filter(r => r.numbered).length;
      const invalid = mode === 'manual' && !!manual.querySelector('input:invalid');
      const long = rows.some(r => r.long);
      stats.textContent = t('변경 ', 'Changed ') + changed + ' / ' + rows.length +
        (numbered ? t(' · 중복 번호 ', ' · Numbered ') + numbered : '');
      notice.textContent = !rule ? t('대표 파일에서 범위를 선택하세요.', 'Select a range in the sample.')
        : invalid ? t('글자 수는 0 이상의 정수로 입력하세요.', 'Use whole numbers starting at zero.')
        : long ? t('긴 이름을 255바이트 이하로 줄이거나 목록에서 빼세요.', 'Shorten long names to 255 bytes or remove those files.')
        : !changed ? t('변경할 이름이 없습니다.', 'No names to change.') : '';
      save.disabled = !rule || !changed || invalid || long || !!job;
      paint();
    }
    function paint() {
      const start = page * perPage;
      fill(table, h('div', { class: 'rn-entry rn-head' },
        h('span', null, t('기존 이름', 'Original name')), h('span'), h('span', null, t('저장할 이름', 'New name'))),
        rows.slice(start, start + perPage).map(row => {
          const label = row.long ? t('이름이 너무 깁니다', 'Name too long')
            : row.numbered ? t('중복 번호', 'Numbered') : row.changed ? '' : t('변경 없음', 'Unchanged');
          const remove = button(icon('close'), () => { files = files.filter(f => f !== row.file); refresh(); }, 'icon-btn');
          remove.setAttribute('aria-label', t('목록에서 빼기 ', 'Remove ') + row.file.name);
          return h('div', { class: 'rn-entry' + (row.changed ? ' rn-changed' : '') },
            h('span', { dir: 'auto' }, row.file.name), icon('arrowR'),
            h('div', null, h('bdi', null, row.name), label && h('small', { class: row.long ? 'rn-warn' : '' }, label)), remove);
        }));
      fill(pages);
      if (rows.length > perPage) {
        const prev = button(t('이전', 'Previous'), () => { page--; paint(); });
        const next = button(t('다음', 'Next'), () => { page++; paint(); });
        prev.disabled = page === 0;
        next.disabled = start + perPage >= rows.length;
        fill(pages, prev, (page + 1) + ' / ' + Math.ceil(rows.length / perPage), next);
      }
    }
    async function saveCopies() {
      if (job || save.disabled) return;
      job = new AbortController();
      content.inert = table.inert = pages.inert = clear.disabled = save.disabled = true;
      stop.hidden = false;
      notice.textContent = '0%';
      try {
        const blob = await zipCopies(rows.map(r => ({ name: r.name, blob: r.file })), {
          signal: job.signal,
          progress: n => { notice.textContent = Math.floor(100 * n) + '%'; },
        });
        if (ctx.active && !job.signal.aborted) {
          download(blob, 'Fileply-' + t('파일명 정리', 'renamed') + '.zip');
          notice.textContent = t('ZIP 다운로드를 시작했습니다.', 'ZIP download started.');
        }
      } catch (error) {
        notice.textContent = error.name === 'AbortError' ? t('저장을 취소했습니다.', 'Save cancelled.') : describeError(error);
      } finally {
        job = null;
        stop.hidden = true;
        content.inert = table.inert = pages.inert = clear.disabled = save.disabled = false;
      }
    }
    add(ctx.initialFiles || []);
  },
};
