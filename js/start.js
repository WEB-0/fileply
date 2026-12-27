import { english, uiText } from './lang.js';
import { h, icon, fill } from './core/dom.js';
import { extOf, fmtBytes } from './core/files.js';
import { actionsFor, kindOf, pickAccept } from './core/file-actions.js';
import { getTool } from './registry.js';
import { fileChoices } from './core/file-choices.js';

import { shelf } from './core/shelf.js';
export function startPanel(go, onCleanup) {
  const input = h('input', {
    type: 'file', multiple: true, hidden: true, accept: pickAccept,
    onchange() { add(input.files); input.value = ''; },
  });
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const pick = h('button', { class: 'hero-cta', type: 'button', onclick: () => input.click() },
    icon('plus'), uiText('파일 선택'), h('kbd', { 'aria-hidden': 'true' }, mac ? '⌘ O' : 'Ctrl O'));
  const resume = h('button', { class: 'resume-files', type: 'button', onclick: resumeSelection });
  const intro = h('div', { class: 'hero-intro' },
    h('img', { class: 'file-stack', src: 'assets/file-stack.svg', alt: '', draggable: false }),
    h('h1', null, uiText('파일을 여기에 놓으세요')),
    h('p', null, english ? 'Choose files to see what you can do with them.' : '파일 형식에 맞는 도구를 바로 보여드려요.'),
    h('div', { class: 'hero-actions' }, pick,
      h('small', { class: 'local-note' }, icon('lock'), english ? 'Processed locally' : '내 기기에서 처리')), resume);
  const workspace = h('div', { class: 'start-work', hidden: true });
  const panel = h('section', {
    class: 'studio-hero',
    ondragover(e) {
      if (!e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      panel.classList.add('drag-in');
    },
    ondragleave(e) { if (!panel.contains(e.relatedTarget)) panel.classList.remove('drag-in'); },
    ondrop(e) {
      e.preventDefault();
      panel.classList.remove('drag-in');
      add(e.dataTransfer.files);
    },
  }, input, intro, workspace);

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

  function paint() {
    const files = shelf.selection;
    intro.hidden = !!files.length;
    workspace.hidden = !files.length;
    if (!files.length) {
      fill(workspace);
      if (!document.querySelector('dialog:modal')) pick.focus();
      return;
    }
    const count = english ? (files.length === 1 ? '1 file' : files.length + ' files') : '파일 ' + files.length + '개';
    const heading = h('h1', { tabIndex: -1 }, count, h('small', null, fmtBytes(files.reduce((n, f) => n + f.size, 0))));
    const rows = files.map((file, i) => {
      const kind = kindOf(file);
      const remove = h('button', { type: 'button', 'aria-label': file.name + uiText(' 빼기'),
        onclick() {
          shelf.select(files.filter(f => f !== file));
          workspace.querySelectorAll('.start-row button')[Math.min(i, files.length - 2)]?.focus();
        } }, icon('close'));
      return h('li', { class: 'start-row', dataset: { kind } },
        h('b', null, kind ? extOf(file.name).slice(0, 5).toUpperCase() || kind : '?'),
        h('span', { title: file.name }, file.name), h('small', null, kind ? fmtBytes(file.size) : uiText('지원 안 됨')), remove);
    });
    const choices = actionsFor(files).map(getTool);
    const advice = files.some(file => !kindOf(file))
      ? uiText('지원하지 않는 파일을 빼면 가능한 작업이 표시됩니다.')
      : english ? 'Open these files separately.' : '이 조합은 한 번에 처리할 수 없어요. 파일을 하나씩 열어 주세요.';
    fill(workspace,
      h('div', { class: 'start-selection' },
        h('div', { class: 'start-top' }, heading,
          h('button', { class: 'text-button', type: 'button', onclick: () => shelf.select([]) }, english ? 'Deselect all' : '선택 해제')),
        h('ul', null, rows),
        h('button', { class: 'start-add', type: 'button', onclick: () => input.click() }, icon('plus'), uiText('파일 더 넣기'))),
      h('div', { class: 'start-choices' }, h('h2', null, uiText('어떤 작업을 할까요?')),
        choices.length ? h('div', { class: 'start-grid' },
          fileChoices(choices, id => go(id, files.slice()), { files, home: true, limit: 6 }))
          : h('p', { role: 'status' }, icon('info'), advice)));
  }
  return panel;
}
