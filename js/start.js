import { english, uiText } from './lang.js';
import { h, icon, fill } from './core/dom.js';
import { extOf, fmtBytes } from './core/files.js';
import { fileGroups, kindOf, pickAccept } from './core/file-actions.js';
import { selectionPanel } from './selection.js';

import { shelf } from './core/shelf.js';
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
  const intro = h('div', { class: 'hero-intro' },
    h('label', { class: 'folder-pick', for: input.id, 'aria-label': uiText('파일 선택') },
      h('picture', null,
        h('source', { media: '(prefers-reduced-motion: no-preference)', srcset: 'about/folder.svg?v=2&motion=1#open' }),
        h('img', { class: 'file-stack', src: 'about/folder.svg?v=2', alt: '', draggable: false }))),
    h('h1', null, uiText('작업할 파일을 고르세요')),
    h('p', null,
      english ? 'Merge PDFs, compress photos or convert HWP to PDF.' : 'PDF 합치기, 사진 용량 줄이기, 한글 문서 변환 등',
      h('br'),
      english ? 'We’ll suggest tools for the files you choose.' : '선택한 파일에 맞는 작업을 추천해요.'),
    h('div', { class: 'hero-actions' }, pick,
      h('div', { class: 'hero-notes' },
        h('span', { class: 'drop-hint' }, uiText('여기에 끌어다 놓아도 돼요')),
        h('small', { class: 'local-note' }, icon('lock'), english ? 'Processed locally' : '내 기기에서 처리'))), resume);
  const workspace = h('div', { class: 'start-work', hidden: true });
  const panel = h('section', { class:'studio-hero' }, input, intro, workspace);
  const overlay = h('div', { class:'home-drop', hidden:true, 'aria-hidden':'true' },
    h('div', null, icon('plus'), h('span')));
  document.body.append(overlay);

  // Accept an explicit file drop anywhere on Home, including over search results.
  // Dialogs and editors have their own receivers. Never read the clipboard on load.
  const controller = new AbortController();
  const blocked = () => !!document.querySelector('dialog:modal,.modal-back');
  const hide = () => { overlay.hidden = true; };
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
    if (!overlay.hidden) return;
    overlay.querySelector('span').textContent = workspace.hidden
      ? (english ? 'Drop files to start' : '파일을 놓아 작업 시작')
      : (english ? 'Add files to selection' : '선택한 파일에 추가');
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
  window.addEventListener('blur', hide, {signal:controller.signal});
  onCleanup(() => { controller.abort(); overlay.remove(); });

  // A new pick starts a fresh selection. Resume uses the same selection as Work files.
  function sync() {
    const count = shelf.selection.length;
    resume.hidden = !count;
    resume.textContent = english ? 'Continue with selected files (' + count + ')' : '작업 파일 ' + count + '개 이어서';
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
      'aria-label':english ? 'Select by file type' : '종류별로 선택' });
    const addScope = (label, members, pressed) => toggles.append(h('button', {
      type:'button', 'aria-pressed':String(pressed), onclick:() => select(members),
    }, label, ' ', String(members.length)));
    addScope(english ? 'All' : '전체', subset?.original || files, !subset);
    for (const [kind, members] of groups) {
      const label = kind === 'image' ? (english ? 'Images' : '사진')
        : kind === 'hangul' ? (english ? 'Hangul' : '한글')
        : kind === 'pdf' ? 'PDF' : kind.slice(4).toUpperCase() || (english ? 'Other' : '기타');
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
    const count = english ? (files.length === 1 ? '1 file' : files.length + ' files') : files.length + '개';
    const total = fmtBytes(files.reduce((n, f) => n + f.size, 0));
    const heading = h('h1', { tabIndex: -1 }, english ? 'Selected files' : '선택한 파일',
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
          h('button', { class: 'text-button', type: 'button', onclick: () => shelf.select([]) }, english ? 'Deselect all' : '선택 해제')),
        scopes(files), h('ul', { 'aria-label':english ? 'Selected files' : '선택한 파일' }, rows),
        h('button', { class: 'start-add', type: 'button', onclick: () => input.click() }, icon('plus'), uiText('파일 더 넣기'))),
      choices.panel);
    changed();
  }
  return { panel, resumeSelection, find: query => choices?.find(query) };
}
