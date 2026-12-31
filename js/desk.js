// The page for opened Hangul files. Every task and every format stay in view,
// and choosing a format converts and saves right here, without another screen.
import { english, localize, uiText } from './lang.js';
import { fill, h, icon } from './core/dom.js';
import { describeError, download, fmtBytes, tick, toFile, UserError, zipOutputs } from './core/files.js';
import { archiveName, convertAll, fillLevel, formatsFor } from './core/desk-convert.js';
import { paints, sheetArt, taskArt, taskScene } from './core/desk-art.js';
import { acceptsSelection } from './core/file-actions.js';
import { nameParts } from './core/name-cleanup.js';
import { parseOfficial } from './core/official-names.js';
import { savedTasks } from './core/presets.js';
import { shelf } from './core/shelf.js';
import { selectionPanel } from './selection.js';

// Under the sheet, on the sheet, its colour and its picture.
const sheets = {
  pdf: [uiText('PDF 문서'), 'PDF', '#c02c22', 'text'],
  docx: ['Word', 'DOCX', '#2a5ec4', 'text'],
  hwpx: [uiText('한글'), 'HWPX', '#0a69a3', 'text'],
  hwp: [uiText('이전 한글'), 'HWP', '#0a69a3', 'text'],
  jpg: [uiText('사진'), 'JPG', '#6344b2', 'photo'],
  png: [uiText('그림'), 'PNG', '#6344b2', 'photo'],
  txt: [uiText('텍스트'), 'TXT', '#4b5462', 'text'],
  html: [uiText('웹 문서'), 'HTML', '#4b5462', 'code'],
};
const spoken = format => ({ docx: 'Word', pptx: 'PPT' })[format] || format.toUpperCase();

// Most used first. The first one gets the large card.
function tasksFor(files) {
  const shared = [
    ['hwp-manage', 'compress', uiText('용량 줄이기'), uiText('목표 크기 설정')],
    ['hwp-replace', 'replace', uiText('찾아 바꾸기'), uiText('같은 문구 한 번에')],
    ['hwp-extract', 'picture', uiText('그림·표 추출'), uiText('따로 모아 저장')],
    ['hwp-split', 'split', uiText('한글 나누기'), uiText('일부만 저장')],
  ];
  if (files.length === 1) return [
    ['hwp-edit', 'edit', uiText('한글 편집'), uiText('글자·서식·표 고치기')],
    ['hwp-merge', 'merge', uiText('한글 합치기'), uiText('여러 문서를 하나로')],
    shared[0],
    ['hwp-mailmerge', 'form', uiText('양식 채우기'), uiText('명단으로 여러 부')],
    ...shared.slice(1),
  ];
  return [
    ['merge', 'merge', uiText('PDF로 합치기'), uiText`${files.length}개를 PDF 하나로`],
    ['hwp-merge', 'merge', uiText('한글로 합치기'), uiText('고칠 수 있게 하나로')],
    acceptsSelection('file-diff', files)
      ? ['file-diff', 'compare', uiText('두 문서 비교'), uiText('달라진 곳 찾기')]
      : ['batch-rename', 'rename', uiText('이름 바꾸기'), uiText('여러 이름 한 번에')],
    ...shared,
  ];
}

// Long names lose their middle here and their end in a row. The extension always stays readable.
function briefName(name) {
  const letters = [...name];
  return letters.length > 48 ? letters.slice(0, 28).join('') + '…' + letters.slice(-16).join('') : name;
}
function fileName(name) {
  const { stem, extension } = nameParts(name);
  return h('b', { class: 'desk-file-name', title: name }, h('span', null, stem), extension);
}

const still = matchMedia('(prefers-reduced-motion:reduce)');

export function deskPanel(files, { go, addFiles, leaveOut, openResult, clearQuery }) {
  const one = files.length === 1;
  const open = (id, list = files) => go(id, list.slice());

  // ── The file ─────────────────────────────────────────────────────────
  const size = fmtBytes(files.reduce((sum, file) => sum + file.size, 0));
  const facts = h('small', { class: 'desk-facts' }, size);
  const pages = files.slice(0, 2).map(() => h('span', { class: 'desk-page' }));
  const official = files.every(file => parseOfficial(nameParts(file.name).stem));
  const rename = h('button', { type: 'button', class: 'desk-rename', 'aria-label': uiText('이름 정리'), title: uiText('이름 정리'),
    onclick: () => open(official ? 'official-rename' : 'batch-rename') }, icon('edit'));
  const view = (file = files[0]) => open('hwp-to-pdf', [file]);
  const scopeSlot = h('div', { class: 'desk-scopes' });
  const side = h('div', { class: 'desk-side' },
    h('button', { type: 'button', class: 'desk-view' + (one ? '' : ' desk-pair'), onclick: () => view(),
      'aria-label': files[0].name + ' · ' + uiText('보기·인쇄'), title: uiText('보기·인쇄') }, [...pages].reverse()),
    h('div', { class: 'desk-title' },
      h('h1', { tabIndex: -1, title: one ? files[0].name : null }, one ? briefName(files[0].name) : uiText`파일 ${files.length}개`), rename),
    facts, scopeSlot,
    one ? null : h('ul', { class: 'desk-files', 'aria-label': uiText('선택한 파일') }, files.map(file => h('li', { class: 'desk-file' },
      h('button', { type: 'button', class: 'desk-open', title: file.name + ' · ' + uiText('보기·인쇄'), onclick: () => view(file) }, fileName(file.name)),
      h('button', { type: 'button', class: 'desk-remove', 'aria-label': file.name + uiText(' 빼기'), onclick: () => leaveOut(file) }, icon('close'))))),
    h('div', { class: 'desk-acts desk-glass' },
      one ? h('button', { type: 'button', onclick: () => view() }, uiText('보기·인쇄')) : null,
      h('button', { type: 'button', onclick: addFiles }, uiText('파일 추가')),
      h('button', { type: 'button', onclick: () => shelf.select([]) }, uiText('비우기'))),
    // The Mac app counts these to learn that every file arrived. Installed copies rely on the name.
    h('span', { hidden: true }, files.map(() => h('i', { class: 'start-row' }))));

  // ── Tasks ────────────────────────────────────────────────────────────
  const work = h('section', { class: 'desk-work' }, h('h2', null, uiText('한글 작업')),
    h('div', { class: 'desk-tasks' }, tasksFor(files).map(([id, art, title, detail], i) =>
      h('button', { type: 'button', class: (i ? 'desk-tile' : 'desk-hero') + ' desk-glass', dataset: { tool: id }, onclick: () => open(id) },
        i ? taskArt(art) : taskScene(art), h('span', { class: 'desk-copy' }, h('strong', null, title), h('small', null, detail))))));
  const mine = savedTasks().filter(({ id }) => acceptsSelection(id, files));
  const saved = mine.length ? h('section', { class: 'desk-saved' }, h('h2', null, uiText('내 작업')),
    h('div', null, mine.map(({ id, name }) => h('button', { type: 'button', class: 'desk-glass',
      onclick: () => go(id, files.slice(), new Map([['presetName', name]])) }, icon('bookmark'), name)))) : null;

  // ── Formats ──────────────────────────────────────────────────────────
  const hint = one ? uiText('누르면 바로 바꿔서 저장합니다.') : uiText('파일마다 따로 바꿔 ZIP 하나로 저장합니다.');
  const { main, more } = formatsFor(files);
  const keys = new Map();
  const key = (format, name, attrs, ...content) => {
    const button = h('button', { type: 'button', ...attrs, dataset: { format }, onclick: () => press(format),
      'aria-label': (name === spoken(format) ? '' : name + ' · ') + uiText`${spoken(format)} 파일로 저장` }, content);
    keys.set(format, button);
    return button;
  };
  const rest = h('div', { class: 'desk-more', id: 'desk-more', hidden: true },
    more.map(format => key(format, spoken(format), null, spoken(format))));
  const fold = h('button', { type: 'button', class: 'desk-format', 'aria-controls': 'desk-more', onclick() {
    rest.hidden = !rest.hidden;
    showFold();
  } });
  function showFold() {
    fold.setAttribute('aria-expanded', String(!rest.hidden));
    fill(fold, rest.hidden ? sheetArt('dots', '+' + more.length, '#4b5462') : sheetArt('fold', '', '#4b5462'),
      h('span', null, rest.hidden ? uiText('더 보기') : uiText('접기')));
  }
  showFold();
  const strip = h('div', { class: 'desk-formats desk-glass' }, main.map(format => {
    const [name, label, colour, mark] = sheets[format];
    return key(format, name, { class: 'desk-format' }, sheetArt(mark, label, colour), h('span', null, name));
  }), fold, rest);

  const values = { pages: '', dpi: 200, searchable: false };
  const rangeNote = h('small', { hidden: true }, uiText('쪽을 정하면 Word에는 글자와 표만 담습니다. HWP·HWPX·EPUB은 항상 전체를 바꿉니다.'));
  const set = (name, value) => {
    values[name] = value;
    rangeNote.hidden = !values.pages.trim();
    // A badge stands for a file saved with the settings now on screen.
    for (const button of keys.values()) button.classList.remove('done');
  };
  const qualities = [[200, uiText('보통')], [300, english ? localize('High') : '선명하게']].map(([dpi, label]) =>
    h('button', { type: 'button', 'aria-pressed': String(dpi === values.dpi), onclick(event) {
      set('dpi', dpi);
      for (const button of qualities) button.setAttribute('aria-pressed', String(button === event.currentTarget));
    } }, label));
  const options = h('div', { class: 'desk-options', id: 'desk-options', hidden: true },
    h('label', null, uiText('쪽'), h('input', { type: 'text', autocomplete: 'off', placeholder: uiText('전체 (예: 1-3, 5)'),
      oninput: event => set('pages', event.target.value) })),
    h('div', { role: 'group', 'aria-label': uiText('화질') }, uiText('화질'), h('span', { class: 'desk-seg' }, qualities)),
    h('label', null, h('input', { type: 'checkbox', onchange: event => set('searchable', event.target.checked) }),
      uiText('글자를 검색할 수 있는 PDF')), rangeNote);
  const settings = h('button', { type: 'button', class: 'desk-set desk-glass', 'aria-expanded': 'false', 'aria-controls': 'desk-options',
    onclick() {
      options.hidden = !options.hidden;
      settings.setAttribute('aria-expanded', String(!options.hidden));
    } }, icon('sliders'), uiText('쪽·화질 설정'));
  const note = h('div', { class: 'desk-note', role: 'status' }, h('span', null, hint));
  const convert = h('section', { class: 'desk-convert' },
    h('div', { class: 'desk-head' },
      h('h2', null, one ? uiText('무엇으로 바꿀까요?') : uiText`${files.length}개를 무엇으로 바꿀까요?`), settings),
    options, strip, note);

  /** The line under the formats. Its height never changes, so nothing jumps while files are saved. */
  function say(state, content, actions = [], show = true) {
    const focused = note.contains(document.activeElement);
    note.className = 'desk-note' + (state ? ' desk-glass on ' + state : '');
    fill(note, state ? icon(state === 'warn' ? 'warn' : 'check') : null, h('span', null, content),
      actions.length ? h('div', { class: 'desk-next' }, actions) : null);
    if (focused) (note.querySelector('button') || strip.querySelector('button')).focus({ preventScroll: true });
    // On a phone the line may sit below the edge. Bring just the line into view.
    if (state && show) note.scrollIntoView({ block: 'nearest', behavior: still.matches ? 'auto' : 'smooth' });
  }
  const action = (label, onclick) => h('button', { type: 'button', onclick }, label);

  // ── Converting ───────────────────────────────────────────────────────
  const results = new Map();
  const queue = [];
  let running = null, touched = false, closed = false, engine = false;
  // One line for each reason, with the files it stopped. A reason shared by all needs no names.
  function reasons(failed) {
    const stopped = new Map();
    for (const { file, message } of failed) stopped.set(message, [...stopped.get(message) || [], file.name]);
    return [...stopped].map(([message, names]) => h('span', { class: 'desk-failed' },
      names.length === files.length ? message : names.join(', ') + ' — ' + message));
  }

  function press(format) {
    touched = true;
    const ready = results.get(format + JSON.stringify(values));
    if (ready) return finish(format, ready);
    // A stopped converter may still be finishing its page. Wait for it, then start again.
    if (queue.includes(format) || (running?.format === format && !running.control.signal.aborted)) return;
    queue.push(format);
    const button = keys.get(format);
    button.classList.remove('done');
    button.classList.add('run');
    button.style.setProperty('--v', 0);
    next();
  }

  async function next() {
    if (running || closed || !queue.length) return;
    const format = queue.shift(), button = keys.get(format), wanted = { ...values };
    const control = new AbortController(), level = fillLevel(performance.now());
    running = { format, control };
    let frame = requestAnimationFrame(function rise(now) {
      button.style.setProperty('--v', (level.at(now) * 100).toFixed(1));
      frame = requestAnimationFrame(rise);
    });
    // Most files are ready before a sentence about them could be read.
    const slow = setTimeout(() => say('', engine
      ? uiText`${spoken(format)} 파일을 만드는 중입니다.`
      : uiText('한글 문서 엔진을 불러오는 중… (처음 한 번, 약 8MB)'), [action(uiText('취소'), stop)]), 350);
    let outcome, error;
    try {
      const { outputs, failed } = await convertAll(files, format, wanted, { signal: control.signal,
        progress: value => level.report(value, performance.now()) });
      if (outputs.length) {
        // Keep every result with the Work files, but leave the opened file selected.
        const made = outputs.map(output => output.kept ? output.source : toFile(output));
        shelf.remember(made, true, outputs.map(output => output.source), { selected: false });
        outcome = made.length === 1 ? { file: made[0], blob: made[0], name: made[0].name, count: 1, failed }
          : { blob: await zipOutputs(outputs), name: archiveName(files, format), count: made.length, failed };
        control.signal.throwIfAborted();
        if (!failed.length) results.set(format + JSON.stringify(wanted), outcome);
      } else error = reasons(failed);
      engine = true;
    } catch (reason) {
      if (!control.signal.aborted) error = describeError(reason);
    } finally {
      clearTimeout(slow);
      cancelAnimationFrame(frame);
      running = null;
    }
    if (closed) return;
    if (!queue.includes(format)) button.classList.remove('run');
    if (outcome) {
      finish(format, outcome);
      if (JSON.stringify(wanted) !== JSON.stringify(values)) button.classList.remove('done');
    } else if (error) say('warn', error);
    if (queue.length) next();
    else preview();
  }

  function finish(format, outcome) {
    const button = keys.get(format);
    button.style.setProperty('--v', 100);
    button.classList.add('done');
    const { file, blob, name, count, failed } = outcome;
    download(blob, name);
    const text = [count === 1 ? fileName(name) : h('b', null, uiText`${format.toUpperCase()} ${count}개`), ' ',
      h('span', { class: 'desk-long' }, count === 1 ? uiText('저장했습니다') : uiText('ZIP으로 저장했습니다')),
      h('span', { class: 'desk-short' }, count === 1 ? uiText('저장됨') : uiText('ZIP 저장됨')), ' · ' + fmtBytes(blob.size)];
    say(failed.length ? 'warn' : 'saved', text.concat(reasons(failed)), [
      action(uiText('다시 받기'), () => download(blob, name)),
      count === 1 ? action(uiText('이 파일로 계속'), () => openResult(file)) : null,
    ].filter(Boolean));
  }

  function stop() {
    const format = running?.format;
    running?.control.abort();
    queue.length = 0;
    for (const button of keys.values()) button.classList.remove('run');
    say('', hint);
    keys.get(format)?.focus({ preventScroll: true });
  }

  // ── First pages ──────────────────────────────────────────────────────
  // Opening the file here also loads the engine, so the first format saves sooner.
  let looking = false, seen = 0;
  async function preview() {
    if (looking || navigator.connection?.saveData) return;
    looking = true;
    // Step aside for a file that is being saved, and carry on afterwards.
    while (seen < pages.length && !closed && !running) {
      const file = files[seen], slot = pages[seen++];
      if (file.size > 40 * 1024 ** 2) continue;
      try {
        const { openHwp, pageCanvas } = await import('./tools/hwp-to-pdf.js');
        const hw = await openHwp(file);
        try {
          engine = true;
          // Let a tap through between reading a long document and drawing its page.
          await tick();
          if (closed) return;
          const { w, h: height } = hw.sizes[0];
          const canvas = await pageCanvas(hw, 0, 96 * 2 * Math.min(196 / w, 277 / height));
          slot.style.setProperty('--ratio', (w / height).toFixed(4));
          fill(slot, canvas);
          if (one) facts.textContent = hw.count === 1 ? uiText`1쪽 · ${size}` : uiText`${hw.count}쪽 · ${size}`;
        } finally { hw.doc.free(); }
      } catch (error) {
        // A locked or damaged file fails in every format, so say it now.
        if (!closed && !touched && error instanceof UserError) say('warn', reasons([{ file, message: error.brief || error.message }]), [], false);
      }
    }
    looking = false;
  }
  const later = setTimeout(preview, 300);

  // ── Search and light ─────────────────────────────────────────────────
  let choices;
  const found = h('section', { class: 'desk-found', hidden: true });
  function find(query) {
    if (query && !choices) fill(found, (choices = selectionPanel(files, go, clearQuery)).panel);
    const hits = choices?.find(query) ?? null;
    found.hidden = !query;
    for (const section of [work, convert, saved]) if (section) section.hidden = !!query;
    return hits;
  }

  const body = h('div', { class: 'desk-main' }, work, convert, saved, found);
  const nodes = [paints(), side, body];
  function shine(event) {
    const pane = event.target.closest('.desk-glass');
    if (pane) {
      const box = pane.getBoundingClientRect();
      pane.style.setProperty('--mx', event.clientX - box.left + 'px');
      pane.style.setProperty('--my', event.clientY - box.top + 'px');
    }
  }
  for (const node of [side, body]) node.addEventListener('pointermove', shine);
  // The sheets nearest to the mouse lean towards it.
  const row = [...strip.querySelectorAll('.desk-format')];
  strip.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || still.matches) return;
    const boxes = row.map(sheet => sheet.getBoundingClientRect());
    for (const [i, box] of boxes.entries()) {
      const x = (event.clientX - box.left - box.width / 2) / 74, y = (event.clientY - box.top - 40) / 90;
      row[i].style.setProperty('--up', Math.exp(-x * x - y * y * .6).toFixed(3));
    }
  });
  strip.addEventListener('pointerleave', () => { for (const sheet of row) sheet.style.removeProperty('--up'); });

  return {
    nodes, find,
    shows: list => list.length === files.length && list.every((file, i) => file === files[i]),
    setScopes: toggles => fill(scopeSlot, toggles),
    close() {
      closed = true;
      clearTimeout(later);
      running?.control.abort();
      queue.length = 0;
      for (const canvas of side.querySelectorAll('canvas')) canvas.width = canvas.height = 0;
    },
  };
}
