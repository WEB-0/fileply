import { english, uiText, localize, locale } from './lang.js';
import { h, icon, fill, toast } from './core/dom.js';
import { extOf, fmtBytes } from './core/files.js';
import { fileGroups, kindOf, pickAccept } from './core/file-actions.js';
import { selectionPanel } from './selection.js';

import { shelf } from './core/shelf.js';
// The folder and its three inserts share one SVG. Only the artwork under the
// pointer needs coordinates. Let CSS handle the return and keyboard states.
function folderArt(input, onCleanup) {
  const art = 'about/folder.svg?v=3';
  const cover = h('img', { class:'file-stack', alt:'', draggable:false });
  const picture = h('picture', null,
    h('source', { media:'(prefers-reduced-motion: no-preference)', srcset: art + '#open' }), cover);
  const model = h('span', { class:'folder-model', 'aria-hidden':'true' }, picture);
  // Start the entrance only after the shared artwork is ready, even on slow links.
  cover.onload = () => {
    if (model.firstChild !== picture || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
    model.prepend(...['paper','movie','photo'].map(name => h('span', {
      class:'insert ' + name, style:{ backgroundImage:'url(' + art + '#' + name + ')' },
    })));
  };
  cover.src = art + '&still';
  const folder = h('label', { class:'folder-pick', for:input.id, 'aria-label':uiText('파일 선택') }, model);
  const track = matchMedia('(any-hover:hover) and (prefers-reduced-motion:no-preference)');
  let frame = 0, pointerX, pointerY;
  function reset() {
    cancelAnimationFrame(frame);
    frame = 0;
    model.style.removeProperty('--x');
    model.style.removeProperty('--y');
    delete model.dataset.lift;
  }
  folder.onpointermove = event => {
    if (!track.matches || event.pointerType === 'touch') return;
    pointerX = event.clientX;
    pointerY = event.clientY;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const box = folder.getBoundingClientRect();
      if (!box.width || !box.height) return;
      const x = (pointerX - box.left) / box.width * 2 - 1;
      const y = (pointerY - box.top) / box.height * 2 - 1;
      model.style.setProperty('--x', x.toFixed(2));
      model.style.setProperty('--y', y.toFixed(2));
      model.dataset.lift = x < -.24 ? 'paper' : x > .24 ? 'movie' : 'photo';
    });
  };
  folder.onpointerleave = folder.onpointercancel = reset;
  track.addEventListener('change', reset);
  onCleanup(() => { reset(); track.removeEventListener('change', reset); });
  return folder;
}

export function startPanel(go, onCleanup, changed, clearQuery) {
  let choices, subset;
  const input = h('input', {
    id: 'home-files', type: 'file', multiple: true, hidden: true, accept: pickAccept,
    onchange() { add(input.files); input.value = ''; },
  });
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const pick = h('button', { class: 'hero-cta', type: 'button', onclick: () => input.click() },
    icon('plus'), uiText('파일 선택'), h('kbd', { 'aria-hidden': 'true' }, mac ? '⌘ O' : 'Ctrl O'));
  const resume = h('button', { class: 'resume-files', type: 'button', onclick: resumeSelection });
  const sampleText = english ? localize('Try a sample') : '예시 파일 열기';
  const sample = h('button', { class:'try-sample', type:'button', onclick: async () => {
    sample.disabled = true;
    sample.textContent = english ? localize('Preparing…') : '준비 중…';
    try {
      const files = await (await import('./sample.js')).sampleFiles();
      // The user may navigate or select real files while PDF support loads.
      if (intro.isConnected && !intro.hidden && !panel.hidden && !shelf.size) add(files);
    } catch {
      if (intro.isConnected && !intro.hidden) toast(english ? 'Could not load sample files.' : '예시 파일을 열 수 없어요.', 'warn');
    } finally {
      sample.disabled = false;
      fill(sample, icon('files'), sampleText);
    }
  } }, icon('files'), sampleText);
  const intro = h('div', { class: 'hero-intro' },
    folderArt(input, onCleanup),
    h('h1', null, uiText('작업할 파일을 고르세요')),
    h('div', { class:'hero-drop-message' }, icon('download'),
      english ? localize('Drop your files here') : '여기에 파일을 놓으세요'),
    h('p', null,
      english ? localize('Merge PDFs, compress photos or convert HWP to PDF.') : 'PDF 합치기, 사진 용량 줄이기, 한글 문서 변환 등',
      h('br'),
      english ? localize('We’ll suggest tools for the files you choose.') : '선택한 파일에 맞는 작업을 추천해요.'),
    h('div', { class: 'hero-actions' }, pick, sample, resume),
    h('div', { class: 'hero-notes' },
      h('a', { class: 'local-note', href: english ? 'about/#privacy' : 'about/ko.html#privacy',
        target:'_blank', rel:'noopener', title: english ? localize('Privacy') : '개인정보 안내' },
        icon('lock'), english ? localize('Processed on your device') : '사용자의 기기에서 처리'),
      h('span', { class: 'drop-hint' }, uiText('여기에 끌어다 놓아도 돼요'))));
  const workspace = h('div', { class: 'start-work', hidden: true });
  const panel = h('section', { class:'studio-hero' }, input, intro, workspace);
  const overlay = h('div', { class:'home-drop', hidden:true, 'aria-hidden':'true' },
    h('div', null, icon('plus'), h('span')));
  document.body.append(overlay);

  // Accept an explicit file drop anywhere on Home, including over search results.
  // Dialogs and editors have their own receivers. Never read the clipboard on load.
  const controller = new AbortController();
  const blocked = () => !!document.querySelector('dialog:modal,.modal-back');
  const hide = () => {
    overlay.hidden = true;
    intro.classList.remove('receiving');
  };
  function receive(event, files) {
    if (event.defaultPrevented || !files?.length || blocked()) return;
    event.preventDefault();
    add(Array.from(files));
    if (panel.getBoundingClientRect().top < parseFloat(getComputedStyle(panel).scrollMarginTop)) {
      panel.scrollIntoView({block:'start'});
    }
  }
  const listen = (type, fn) => document.addEventListener(type, fn, {capture:true, signal:controller.signal});
  listen('dragover', event => {
    if (!event.dataTransfer?.types.includes('Files') || blocked()) return hide();
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    if (!overlay.hidden || intro.classList.contains('receiving')) return;
    const box = intro.getBoundingClientRect();
    if (box.height && box.top >= 0 && box.bottom <= innerHeight) {
      intro.classList.add('receiving');
      return;
    }
    overlay.querySelector('span').textContent = workspace.hidden
      ? (english ? localize('Drop files to start') : '파일을 놓아 작업 시작')
      : (english ? localize('Add files to selection') : '선택한 파일에 추가');
    overlay.hidden = false;
  });
  listen('dragleave', event => { if (!event.relatedTarget) hide(); });
  listen('dragend', hide);
  listen('drop', event => { hide(); receive(event, event.dataTransfer?.files); });
  listen('paste', event => {
    const target = event.target;
    if (target.isContentEditable || target.closest?.('input,textarea,select,[role=textbox]')) return;
    receive(event, event.clipboardData?.files);
  });
  window.addEventListener('scroll', () => {
    if (intro.classList.contains('receiving')) hide();
  }, { passive:true, signal:controller.signal });
  window.addEventListener('blur', hide, {signal:controller.signal});
  onCleanup(() => { controller.abort(); overlay.remove(); });

  // A new pick starts a fresh selection. Resume uses the same selection as Work files.
  function sync() {
    const count = shelf.selection.length;
    sample.hidden = !!shelf.size;
    resume.hidden = !count;
    fill(resume, icon('history'), english ? localize('Resume (') + count + ')' : '이어서 작업 (' + count + ')');
    if (!workspace.hidden) paint();
  }
  onCleanup(shelf.subscribe(sync));
  sync();

  function resumeSelection() {
    paint();
    workspace.querySelector('h1')?.focus({ preventScroll: true });
  }

  function add(list) {
    if (!list?.length) return;
    const fresh = workspace.hidden;
    shelf.remember(list);
    if (fresh) {
      shelf.select(list);
      resumeSelection();
    }
  }

  function scopes(files) {
    // Restore only the previous selection, never every file in Work files.
    // If the user changed the subset in the tray, honour their new selection.
    if (subset && (files.length !== subset.selected.length || files.some((file,i) => file !== subset.selected[i])))
      subset = null;
    if (subset) {
      const present = new Set(shelf.rows.map(row => row.file));
      if (subset.original.some(file => !present.has(file))) subset = null;
    }
    const groups = fileGroups(subset?.original || files);
    if (groups.size < 2) return null;

    function select(selected) {
      const original = subset?.original || files;
      subset = selected === original ? null : { original, selected };
      shelf.select(selected);
      workspace.querySelector('.start-scopes [aria-pressed=true]')?.focus({ preventScroll:true });
    }
    const toggles = h('div', { class:'start-scopes', role:'group',
      'aria-label':english ? localize('Select by file type') : '종류별로 선택' });
    const addScope = (label, members, pressed) => toggles.append(h('button', {
      type:'button', 'aria-pressed':String(pressed), onclick:() => select(members),
    }, label, ' ', String(members.length)));
    addScope(english ? localize('All') : '전체', subset?.original || files, !subset);
    for (const [kind, members] of groups) {
      const label = kind === 'image' ? (english ? localize('Images') : '사진')
        : kind === 'hangul' ? (english ? localize('Hangul') : '한글')
        : kind === 'pdf' ? 'PDF' : kind.slice(4).toUpperCase() || (english ? localize('Other') : '기타');
      addScope(label, members, subset?.selected[0] === members[0]);
    }
    return toggles;
  }

  function paint() {
    const files = shelf.selection;
    intro.hidden = !!files.length;
    workspace.hidden = !files.length;
    if (!files.length) {
      choices = subset = null;
      fill(workspace);
      changed();
      if (!document.querySelector('dialog:modal')) pick.focus();
      return;
    }
    const count = locale.startsWith('zh') ? files.length + ' 份' : locale === 'ja' ? files.length + '件' : english ? (files.length === 1 ? '1 file' : files.length + ' files') : files.length + '개';
    const total = fmtBytes(files.reduce((n, f) => n + f.size, 0));
    const heading = h('h1', { tabIndex: -1 }, english ? localize('Selected files') : '선택한 파일',
      h('small', null, files.length > 1 ? count + ' · ' + total : count));
    const rows = files.map((file, i) => {
      const kind = kindOf(file);
      const remove = h('button', { type: 'button', 'aria-label': file.name + uiText(' 빼기'),
        onclick() {
          const remaining = files.filter(f => f !== file);
          // Keep the type filters available without reselecting the removed file under All.
          if (subset) subset = { original:subset.original.filter(f => f !== file), selected:remaining };
          shelf.select(remaining);
          workspace.querySelectorAll('.start-row button')[Math.min(i, remaining.length - 1)]?.focus();
        } }, icon('close'));
      return h('li', { class: 'start-row', dataset: { kind } },
        h('b', { 'aria-hidden': 'true' }, kind ? extOf(file.name).slice(0, 5).toUpperCase() || kind : '?'),
        h('span', { title: file.name }, file.name), h('small', null, fmtBytes(file.size)), remove);
    });
    choices = selectionPanel(files, go, clearQuery);
    fill(workspace,
      h('div', { class: 'start-selection' },
        h('div', { class: 'start-top' }, heading,
          h('button', { class: 'text-button', type: 'button', onclick: () => shelf.select([]) }, english ? localize('Deselect all') : '선택 해제')),
        scopes(files), h('ul', { 'aria-label':english ? localize('Selected files') : '선택한 파일' }, rows),
        h('button', { class: 'start-add', type: 'button', onclick: () => input.click() }, icon('plus'), uiText('파일 더 넣기'))),
      choices.panel);
    changed();
  }
  return { panel, resumeSelection, find: query => choices?.find(query) };
}
