// The page for opened files of one kind. Every task and every format stay in view,
// and choosing a format converts and saves right here, without another screen.
import { english, localize, uiText } from './lang.js';
import { fill, h, icon } from './core/dom.js';
import { download, fmtBytes, tick, toFile, zipOutputs } from './core/files.js';
import { archiveName, convertAll, failureOf, fillLevel, formatsFor, readable } from './core/desk-convert.js';
import { paints, sheetArt, taskArt, taskScene } from './core/desk-art.js';
import { acceptsSelection, kindOf } from './core/file-actions.js';
import { nameParts } from './core/name-cleanup.js';
import { parseOfficial } from './core/official-names.js';
import { savedTasks } from './core/presets.js';
import { shelf } from './core/shelf.js';
import { deskKinds } from './desk-kinds.js';
import { selectionPanel } from './selection.js';

// Under the sheet, on the sheet, its colour and its picture.
const sheets = {
  pdf: [uiText('PDF 문서'), 'PDF', '#c02c22', 'text'],
  docx: ['Word', 'DOCX', '#2a5ec4', 'text'],
  hwpx: [uiText('한글'), 'HWPX', '#0a69a3', 'text'],
  hwp: [uiText('이전 한글'), 'HWP', '#0a69a3', 'text'],
  xlsx: ['Excel', 'XLSX', '#146e3d', 'grid'],
  pptx: ['PPT', 'PPTX', '#ad4315', 'slide'],
  jpg: [uiText('사진'), 'JPG', '#6344b2', 'photo'],
  png: [uiText('그림'), 'PNG', '#6344b2', 'photo'],
  webp: [uiText('가벼운 사진'), 'WEBP', '#6344b2', 'photo'],
  gif: [uiText('GIF 그림'), 'GIF', '#6344b2', 'photo'],
  tiff: [english ? localize('For print') : '인쇄용', 'TIFF', '#6344b2', 'photo'],
  bmp: [uiText('비트맵'), 'BMP', '#6344b2', 'photo'],
  txt: [uiText('텍스트'), 'TXT', '#4b5462', 'text'],
  html: [uiText('웹 문서'), 'HTML', '#4b5462', 'code'],
};
// What documents are called here. A kind can bring its own words.
const words = {
  view: uiText('보기·인쇄'),
  several: count => uiText`파일 ${count}개`,
  ask: count => uiText`${count}개를 무엇으로 바꿀까요?`,
  hint: uiText('파일마다 따로 바꿔 ZIP 하나로 저장합니다.'),
  settings: uiText('쪽·화질 설정'),
};
const spoken = format => ({ docx: 'Word', pptx: 'PPT', xlsx: 'Excel' })[format] || format.toUpperCase();
const signs = { saved: 'check', warn: 'warn', lock: 'lock' };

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

/** The page for these files, or nothing when they are mixed or have no page of their own. */
export function deskPanel(files, { go, addFiles, leaveOut, openResult, clearQuery }) {
  const kinds = new Set(files.map(kindOf)), [type] = kinds;
  if (kinds.size !== 1 || !Object.hasOwn(deskKinds, type)) return null;
  const kind = deskKinds[type], says = { ...words, ...kind.words }, one = files.length === 1;
  // Ends when another page takes the place of this one.
  const life = new AbortController();
  const open = (id, list = files) => go(id, list.slice());

  // ── The file ─────────────────────────────────────────────────────────
  const size = fmtBytes(files.reduce((sum, file) => sum + file.size, 0));
  const facts = h('small', { class: 'desk-facts' }, size);
  const pages = files.slice(0, 2).map(() => h('span', { class: 'desk-page' }));
  const official = files.every(file => parseOfficial(nameParts(file.name).stem));
  const rename = h('button', { type: 'button', class: 'desk-rename', 'aria-label': uiText('이름 정리'), title: uiText('이름 정리'),
    onclick: () => open(official ? 'official-rename' : 'batch-rename') }, icon('edit'));
  const view = (file = files[0]) => kind.enlarge ? kind.enlarge(file) : open(kind.viewer, [file]);
  const scopeSlot = h('div', { class: 'desk-scopes' });
  const side = h('div', { class: 'desk-side' },
    h('button', { type: 'button', class: 'desk-view' + (one ? '' : ' desk-pair'), onclick: () => view(),
      'aria-label': files[0].name + ' · ' + says.view, title: says.view }, [...pages].reverse()),
    h('div', { class: 'desk-title' },
      h('h1', { tabIndex: -1, title: one ? files[0].name : null }, one ? briefName(files[0].name) : says.several(files.length)), rename),
    facts, scopeSlot,
    one ? null : h('ul', { class: 'desk-files', 'aria-label': uiText('선택한 파일') }, files.map(file => h('li', { class: 'desk-file' },
      h('button', { type: 'button', class: 'desk-open', title: file.name + ' · ' + says.view, onclick: () => view(file) }, fileName(file.name)),
      h('button', { type: 'button', class: 'desk-remove', 'aria-label': file.name + uiText(' 빼기'), onclick: () => leaveOut(file) }, icon('close'))))),
    h('div', { class: 'desk-acts desk-glass' },
      one ? h('button', { type: 'button', onclick: () => view() }, says.view) : null,
      h('button', { type: 'button', onclick: addFiles }, uiText('파일 추가')),
      h('button', { type: 'button', onclick: () => shelf.select([]) }, uiText('비우기'))),
    // The Mac app counts these to learn that every file arrived. Installed copies rely on the name.
    h('span', { hidden: true }, files.map(() => h('i', { class: 'start-row' }))));

  // ── Tasks ────────────────────────────────────────────────────────────
  // The released Mac app checks for a button in “start-choices” before every update of the site.
  const work = h('section', { class: 'desk-work' }, h('h2', null, kind.title),
    h('div', { class: 'desk-tasks start-choices' }, kind.tasks(files).map(([id, art, title, detail, settings], i) => {
      const hero = !i && !kind.formatsFirst;
      return h('button', { type: 'button', class: (hero ? 'desk-hero' : 'desk-tile') + ' desk-glass', dataset: { tool: id },
        onclick: () => typeof settings === 'function' ? settings() : go(id, files.slice(), settings && new Map([[id, settings]])) },
      hero ? taskScene(art) : taskArt(art), h('span', { class: 'desk-copy' }, h('strong', null, title), h('small', null, detail)));
    })));
  const lists = kind.lists(files);
  const others = lists.length ? h('div', { class: 'desk-lists desk-glass' }, lists.map(([title, tools]) =>
    h('section', null, h('h3', null, title), h('ul', null, tools.map(([id, label, act = () => open(id)]) =>
      h('li', null, h('button', { type: 'button', dataset: { tool: id }, onclick: act }, label))))))) : null;
  const mine = savedTasks().filter(({ id }) => acceptsSelection(id, files));
  const saved = mine.length ? h('section', { class: 'desk-saved' }, h('h2', null, uiText('내 작업')),
    h('div', null, mine.map(({ id, name }) => h('button', { type: 'button', class: 'desk-glass',
      onclick: () => go(id, files.slice(), new Map([['presetName', name]])) }, icon('bookmark'), name)))) : null;

  // ── Formats ──────────────────────────────────────────────────────────
  const hint = one ? uiText('누르면 바로 바꿔서 저장합니다.') : says.hint;
  const { main, more } = formatsFor(files);
  const keys = new Map();
  const key = (format, name, attrs, ...content) => {
    const button = h('button', { type: 'button', ...attrs, dataset: { format }, onclick: () => press(format),
      'aria-label': (name === spoken(format) ? '' : name + ' · ') + uiText`${spoken(format)} 파일로 저장` }, content);
    keys.set(format, button);
    return button;
  };
  const rest = h('div', { class: 'desk-more', id: 'desk-more', hidden: !kind.formatsFirst },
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

  // Once the letters of a scan were read, every later format uses them too.
  const values = { pages: '', dpi: 200, searchable: false, read: false };
  const rangeNote = kind.rangeNote ? h('small', { hidden: true }, kind.rangeNote) : null;
  const set = (name, value) => {
    values[name] = value;
    if (rangeNote) rangeNote.hidden = !values.pages.trim();
    // A badge stands for a file saved with the settings now on screen.
    for (const button of keys.values()) button.classList.remove('done');
  };
  const qualities = [[200, uiText('보통')], [300, english ? localize('High') : '선명하게']].map(([dpi, label]) =>
    h('button', { type: 'button', 'aria-pressed': String(dpi === values.dpi), onclick(event) {
      set('dpi', dpi);
      for (const button of qualities) button.setAttribute('aria-pressed', String(button === event.currentTarget));
    } }, label));
  const options = h('div', { class: 'desk-options', id: 'desk-options', hidden: true },
    kind.paged ? h('label', null, uiText('쪽'), h('input', { type: 'text', autocomplete: 'off', placeholder: uiText('전체 (예: 1-3, 5)'),
      oninput: event => set('pages', event.target.value) })) : null,
    h('div', { role: 'group', 'aria-label': uiText('화질') }, uiText('화질'), h('span', { class: 'desk-seg' }, qualities)),
    kind.searchable ? h('label', null, h('input', { type: 'checkbox', onchange: event => set('searchable', event.target.checked) }),
      uiText('글자를 검색할 수 있는 PDF')) : null, rangeNote);
  const settings = h('button', { type: 'button', class: 'desk-set desk-glass', 'aria-expanded': 'false', 'aria-controls': 'desk-options',
    onclick() {
      options.hidden = !options.hidden;
      settings.setAttribute('aria-expanded', String(!options.hidden));
    } }, icon('sliders'), says.settings);
  const note = h('div', { class: 'desk-note', role: 'status' }, h('span', null, hint));
  const convert = h('section', { class: 'desk-convert' },
    h('div', { class: 'desk-head' },
      h('h2', null, one ? uiText('무엇으로 바꿀까요?') : says.ask(files.length)), settings),
    options, strip, note);

  /** The line under the formats. Its height never changes, so nothing jumps while files are saved. */
  function say(state, content, actions = [], show = true) {
    const focused = note.contains(document.activeElement);
    note.className = 'desk-note' + (state ? ' desk-glass on ' + state : '');
    fill(note, state ? icon(signs[state]) : null, h('span', null, content),
      actions.length ? h('div', { class: 'desk-next' }, actions) : null);
    if (focused) (note.querySelector('button') || strip.querySelector('button')).focus({ preventScroll: true });
    // On a phone the line may sit below the edge. Bring just the line into view.
    if (state && show) note.scrollIntoView({ block: 'nearest', behavior: still.matches ? 'auto' : 'smooth' });
  }
  const action = (label, onclick) => h('button', { type: 'button', onclick }, label);

  // ── Converting ───────────────────────────────────────────────────────
  const results = new Map();
  const queue = [];
  let running = null, touched = false, engine = false;
  // One line for each reason, with the files it stopped. A reason shared by all needs no names.
  function reasons(failed) {
    const stopped = new Map();
    for (const { file, message } of failed) stopped.set(message, [...stopped.get(message) || [], file.name]);
    return [...stopped].map(([message, names]) => h('span', { class: 'desk-failed' },
      names.length === files.length ? message : names.join(', ') + ' — ' + message));
  }
  // Pages without text, which a format made from text cannot hold.
  function gaps(textless) {
    if (textless.some(({ left }) => left === 'drawn')) return [h('span', { class: 'desk-failed' }, uiText('쪽마다 그림으로 넣었습니다.'))];
    return textless.map(({ file, pages, left, read, partly }) => h('span', { class: 'desk-failed' }, one ? '' : file.name + ' — ',
      left === 'picture'
        ? read ? uiText`${pages}쪽은 글자를 제대로 읽지 못해 그림으로 넣었습니다.`
          : partly ? uiText`${pages}쪽은 글자 일부가 그림이라 쪽 전체를 그림으로 넣었습니다.` : uiText`${pages}쪽은 글자가 없어 그림으로 넣었습니다.`
        : read ? uiText`${pages}쪽에서는 글자를 찾지 못했습니다.`
          : partly ? uiText`${pages}쪽은 글자 일부가 그림이라 빠졌습니다.` : uiText`${pages}쪽은 글자가 없어 빠졌습니다.`));
  }
  // The one step that gets a stopped file further, right where its reason is shown.
  function remedy(format, failed, textless = []) {
    const files = reason => failed.filter(item => item.reason === reason).map(item => item.file);
    if (!values.read && readable.has(format) && (files('scan').length || textless.some(({ left }) => left !== 'drawn'))) {
      return [action(uiText('글자 읽고 바꾸기'), () => { set('read', true); press(format); })];
    }
    if (files('locked').length) return [action(uiText('암호 입력'), () => press(format))];
    if (files('damaged').length && kind.repair) return [action(kind.repair[1], () => open(kind.repair[0], files('damaged')))];
    return [];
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
    if (running || life.signal.aborted || !queue.length) return;
    const format = queue.shift(), button = keys.get(format), wanted = { ...values };
    const control = new AbortController(), level = fillLevel(performance.now());
    running = { format, control };
    let frame = requestAnimationFrame(function rise(now) {
      button.style.setProperty('--v', (level.at(now) * 100).toFixed(1));
      frame = requestAnimationFrame(rise);
    });
    // Most files are ready before a sentence about them could be read.
    let stage = kind.usesEngine(format) && !engine ? uiText('한글 문서 엔진을 불러오는 중… (처음 한 번, 약 8MB)')
      : uiText`${spoken(format)} 파일을 만드는 중입니다.`;
    let waiting = false;
    const slow = setTimeout(() => {
      waiting = true;
      say('', stage, [action(uiText('취소'), stop)]);
    }, 350);
    // Reading the letters of a scan takes a while, so its pages are counted here.
    function report(value, message) {
      level.report(value, performance.now());
      if (!wanted.read || !message || message === stage || control.signal.aborted) return;
      stage = message;
      if (waiting) note.querySelector('span').textContent = message;
    }
    let outcome, error;
    try {
      const { outputs, failed, textless } = await convertAll(files, format, wanted, { signal: control.signal, progress: report });
      if (outputs.length) {
        // Keep every result with the Work files, but leave the opened file selected.
        const made = outputs.map(output => output.kept ? output.source : toFile(output));
        shelf.remember(made, true, outputs.map(output => output.source), { selected: false });
        outcome = made.length === 1 ? { file: made[0], blob: made[0], name: made[0].name, count: 1, failed, textless }
          : { blob: await zipOutputs(outputs), name: archiveName(files, format), count: made.length, failed, textless };
        control.signal.throwIfAborted();
        if (!failed.length) results.set(format + JSON.stringify(wanted), outcome);
        engine ||= kind.usesEngine(format);
      } else error = failed;
    } catch (reason) {
      if (!control.signal.aborted) error = files.map(file => ({ file, ...failureOf(reason) }));
    } finally {
      clearTimeout(slow);
      cancelAnimationFrame(frame);
      running = null;
    }
    if (life.signal.aborted) return;
    if (!queue.includes(format)) button.classList.remove('run');
    if (outcome) {
      finish(format, outcome);
      if (JSON.stringify(wanted) !== JSON.stringify(values)) button.classList.remove('done');
    } else if (error) say('warn', reasons(error), remedy(format, error));
    if (queue.length) return next();
    // A password given for this file opens its first page as well.
    for (const look of looks) if (look.locked) look.seen = false;
    preview();
  }

  function finish(format, outcome) {
    const button = keys.get(format);
    button.style.setProperty('--v', 100);
    button.classList.add('done');
    const { file, blob, name, count, failed, textless } = outcome;
    download(blob, name);
    const text = [count === 1 ? fileName(name) : h('b', null, uiText`${format.toUpperCase()} ${count}개`), ' ',
      h('span', { class: 'desk-long' }, count === 1 ? uiText('저장했습니다') : uiText('ZIP으로 저장했습니다')),
      h('span', { class: 'desk-short' }, count === 1 ? uiText('저장됨') : uiText('ZIP 저장됨')), ' · ' + fmtBytes(blob.size)];
    const help = remedy(format, failed, textless);
    say(failed.length || textless.some(({ left }) => left === 'out') ? 'warn' : 'saved', text.concat(reasons(failed), gaps(textless)), [
      ...help, action(uiText('다시 받기'), () => download(blob, name)),
      // On a small screen a third button would push the line apart.
      count === 1 && !help.length ? action(uiText('이 파일로 계속'), () => openResult(file)) : null,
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
  // Opening the file here also loads what its converters need, so the first format saves sooner.
  const looks = pages.map((page, i) => ({ page, file: files[i], seen: false, locked: false }));
  let looking = false;
  async function preview() {
    if (looking || navigator.connection?.saveData) return;
    looking = true;
    // Step aside for a file that is being saved, and carry on afterwards.
    for (let look; !life.signal.aborted && !running && (look = looks.find(({ seen }) => !seen));) {
      const { page, file } = look;
      look.seen = true;
      if (file.size > 40 * 1024 ** 2) continue;
      try {
        const opened = await kind.look(file, life.signal);
        try {
          engine ||= kind.usesEngine();
          look.locked = false;
          // Let a tap through between reading a long document and drawing its page.
          await tick();
          if (life.signal.aborted) return;
          const canvas = await opened.draw(2 * Math.min(196 / opened.width, 277 / opened.height));
          page.style.setProperty('--ratio', (opened.ratio ?? opened.width / opened.height).toFixed(4));
          fill(page, canvas);
          if (one) facts.textContent = !opened.count ? `${opened.width}×${opened.height} · ${size}`
            : opened.count === 1 ? uiText`1쪽 · ${size}` : uiText`${opened.count}쪽 · ${size}`;
        } finally { opened.close(); }
      } catch (error) {
        const failure = { file, ...failureOf(error) };
        look.locked = failure.reason === 'locked';
        if (look.locked) fill(page, icon('lock'));
        if (life.signal.aborted || touched || !failure.known) continue;
        // A damaged file fails in every format, and a locked one asks for its password. Say so now.
        if (look.locked) say('lock', reasons([failure]), [action(uiText('암호 입력'), () => unlock(look))], false);
        else say('warn', reasons([failure]), remedy('', [failure]), false);
      }
    }
    looking = false;
  }
  async function unlock(look) {
    try { await kind.unlock(look.file); } catch { return; }
    if (life.signal.aborted) return;
    say('', hint);
    look.seen = false;
    preview();
  }
  const later = setTimeout(preview, 300);

  // ── Search and light ─────────────────────────────────────────────────
  let choices;
  const found = h('section', { class: 'desk-found', hidden: true });
  function find(query) {
    if (query && !choices) fill(found, (choices = selectionPanel(files, go, clearQuery)).panel);
    const hits = choices?.find(query) ?? null;
    found.hidden = !query;
    for (const section of [work, convert, others, saved]) if (section) section.hidden = !!query;
    return hits;
  }

  const body = h('div', { class: 'desk-main' }, kind.formatsFirst ? [convert, work] : [work, convert], others, saved, found);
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
    type, nodes, find,
    shows: list => list.length === files.length && list.every((file, i) => file === files[i]),
    setScopes: toggles => fill(scopeSlot, toggles),
    close() {
      life.abort();
      clearTimeout(later);
      running?.control.abort();
      queue.length = 0;
      for (const canvas of side.querySelectorAll('canvas')) canvas.width = canvas.height = 0;
    },
  };
}
