import { english, uiText, localize, locale } from './lang.js';
import { h, icon, fill, toast } from './core/dom.js';
import { extOf, fmtBytes } from './core/files.js';
import { fileGroups, kindOf, pickAccept } from './core/file-actions.js';
import { selectionPanel } from './selection.js';
import { deskPanel } from './desk.js';
import { system, labelShortcut } from './platform.js';

import { shelf } from './core/shelf.js';
import { loadFolderLayers } from './folder.js';

function folderArt(input, onCleanup) {
  const base = 'assets/folder/';
  const still = h('img', { class:'file-stack', alt:'', draggable:false, src:base + 'still.webp' });
  const model = h('span', { class:'folder-model', 'aria-hidden':'true' }, still);
  const folder = h('label', { class:'folder-pick', for:input.id, 'aria-label':uiText('파일 선택') }, model);
  const track = matchMedia('(any-hover:hover) and (prefers-reduced-motion:no-preference)');
  let frame = 0, pointerX, pointerY, pending = false, disposed = false;
  async function updateMotion() {
    reset();
    if (!track.matches || pending || model.classList.contains('layered')) return;
    pending = true;
    try {
      const parts = await loadFolderLayers(base);
      if (!disposed && track.matches) {
        model.append(...parts);
        model.classList.add('layered');
      }
    } catch {
      // Keep the static artwork and file picker usable when offline.
    } finally { pending = false; }
  }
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
  track.addEventListener('change', updateMotion);
  updateMotion();
  onCleanup(() => {
    disposed = true;
    reset();
    track.removeEventListener('change', updateMotion);
  });
  return folder;
}

export function startPanel(go, onCleanup, changed, clearQuery) {
  let choices, subset, desk;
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
  const canDrop = matchMedia('(any-pointer:fine)').matches;
  const dropTitle = english ? localize('Drop your files here') : '파일을 여기에 놓으세요';
  const intro = h('div', { class: 'hero-intro' },
    folderArt(input, onCleanup),
    h('h1', null, canDrop ? dropTitle : uiText('작업할 파일을 고르세요')),
    h('div', { class:'hero-drop-message' }, icon('download'), dropTitle),
    h('p', null, english ? localize('We’ll suggest tools for the files you choose.') : '선택한 파일에 맞는 도구를 바로 보여드려요.'),
    h('div', { class: 'hero-actions' }, pick, sample, resume),
    h('div', { class: 'hero-notes' },
      h('a', { class: 'local-note', href: english ? 'about/#privacy' : 'about/ko.html#privacy',
        target:'_blank', rel:'noopener', title: english ? localize('Privacy') : '개인정보 안내' },
        icon('lock'), english ? localize('Processed on your device') : '사용자의 기기에서 처리'),
      shortcutHint()));
  if (canDrop) labelShortcut(intro);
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
  onCleanup(() => { controller.abort(); overlay.remove(); desk?.close(); });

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

  function leaveOut(file) {
    const files = shelf.selection;
    const remaining = files.filter(f => f !== file);
    // Keep the type filters available without reselecting the removed file under All.
    if (subset) subset = { original:subset.original.filter(f => f !== file), selected:remaining };
    shelf.select(remaining);
    const buttons = workspace.querySelectorAll('.start-row button,.desk-remove');
    (buttons[Math.min(files.indexOf(file), buttons.length - 1)] || workspace.querySelector('h1'))?.focus();
  }

  // Go on with a file that was just made, as if it had been chosen first.
  function openResult(file) {
    shelf.select([file]);
    workspace.querySelector('h1')?.focus({ preventScroll:true });
    window.scrollTo({ top:0 });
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
    // Saving a result also updates Work files. Keep the page that is saving it.
    if (!desk?.shows(files)) {
      desk?.close();
      desk = files.length && files.every(file => kindOf(file) === 'hangul')
        ? deskPanel(files, { go, leaveOut, openResult, clearQuery, addFiles: () => input.click() }) : null;
      workspace.classList.toggle('desk', !!desk);
      if (desk) fill(workspace, desk.nodes);
    }
    if (desk) {
      choices = desk;
      desk.setScopes(scopes(files));
      changed();
      return;
    }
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
    const rows = files.map(file => {
      const kind = kindOf(file);
      const remove = h('button', { type: 'button', 'aria-label': file.name + uiText(' 빼기'),
        onclick: () => leaveOut(file) }, icon('close'));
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

// A local folder shortcut belongs to the desktop app. On the web, link to
// its short demonstration rather than implying that the browser owns the key.
function shortcutHint() {
  if (system === 'other') return h('span', { class:'drop-hint' }, uiText('여기에 끌어다 놓아도 돼요'));
  const key = h('kbd', { 'data-shortcut':'' }, '/');
  if (window.fileplyDesktop) {
    const name = system === 'mac' ? 'Finder' : ({
      ko:'탐색기', en:'Explorer', ja:'エクスプローラー', 'zh-CN':'资源管理器', 'zh-TW':'檔案總管'
    })[locale];
    return h('span', { class:'drop-hint' }, ({
      ko:name+'에서 파일 선택 후', en:'Select in '+name+' and press', ja:name+' で選択して',
      'zh-CN':'在'+name+'中选择后按', 'zh-TW':'在'+name+'中選取後按',
    })[locale], ' ', key);
  }
  const desktop = system === 'mac' ? 'Mac' : 'Windows';
  return h('a', { class:'drop-hint', href:english ? 'about/#shortcut' : 'about/ko.html#shortcut',
    target:'_blank', rel:'noopener' }, desktop, ({
    ko:' 앱 단축키', en:' app shortcut', ja:' アプリのショートカット',
    'zh-CN':' 应用快捷键', 'zh-TW':' App 快速鍵',
  })[locale], ' ', key);
}
