// The chosen files at the side of their page, and the whole page for those without one of their own:
// videos, archives, drawings, Word documents and files of several kinds.
import { uiText } from './lang.js';
import { fill, h, icon } from './core/dom.js';
import { fileArt, paints } from './core/desk-art.js';
import { extOf, fmtBytes } from './core/files.js';
import { kindOf } from './core/file-actions.js';
import { nameParts } from './core/name-cleanup.js';
import { shelf } from './core/shelf.js';
import { selectionPanel } from './selection.js';

/** The mark on the sheet of a format and the colour of its letters */
export const sheets = Object.fromEntries([
  ['text', '#c02c22', 'pdf'],
  ['text', '#2a5ec4', 'docx', 'odt'],
  ['text', '#0a69a3', 'hwpx', 'hwp', 'hox'],
  ['grid', '#146e3d', 'xlsx', 'xls', 'csv'],
  ['slide', '#ad4315', 'pptx', 'ppt', 'ppsx'],
  ['photo', '#6344b2', 'jpg', 'png', 'webp', 'gif', 'tiff', 'bmp'],
  ['text', '#4b5462', 'txt', 'md', 'markdown'],
  ['code', '#4b5462', 'html', 'htm'],
].flatMap(([mark, colour, ...formats]) => formats.map(format => [format, { mark, colour }])));

// The colour of the page and what its tasks are called, with a sheet for every format not named above
const kind = (tone, title, mark = 'text', colour = '#435c86') => ({ tone, title, mark, colour });
const drawing = kind('cad', uiText('도면 작업'), 'cad', '#b35c0d'), model = kind('cad', uiText('3D 작업'), 'cube', '#b35c0d');
const office = kind('hangul', uiText('문서 작업')), book = kind('other', uiText('전자책 작업'), 'book');
const video = kind('media', uiText('영상 작업'), 'film', '#0c7f7b'), sound = kind('media', uiText('소리 작업'), 'wave', '#0c7f7b');
const kinds = {
  document: office, 'slides-export': office, 'ebook-export': book, 'comic-book': book,
  'dwg-convert': drawing, 'drawing-convert': drawing, 'model-viewer': model, 'model-convert': model,
  'archive-open': kind('other', uiText('압축 파일 작업'), 'zip'),
  'font-convert': kind('other', uiText('글꼴 작업'), 'letters'),
  'android-package': kind('other', uiText('앱 작업'), 'phone'),
  // These have a page of their own unless they come with others.
  pdf: kind('pdf'), hangul: kind('hangul'), image: kind('image', undefined, 'photo', '#6344b2'),
};
const sounds = ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus', 'aiff'];
function about(file) {
  const id = kindOf(file);
  return id !== 'media-convert' ? kinds[id] || kind('other') : sounds.includes(extOf(file.name)) ? sound : video;
}
function sheetOf(file) {
  const format = extOf(file.name), { mark, colour } = Object.hasOwn(sheets, format) ? sheets[format] : about(file);
  return fileArt(mark, format === 'markdown' ? 'MD' : format.slice(0, 5).toUpperCase(), colour);
}

// Long names lose their middle here and their end in a row. The extension always stays readable.
function briefName(name) {
  const letters = [...name];
  return letters.length > 48 ? letters.slice(0, 28).join('') + '…' + letters.slice(-16).join('') : name;
}
export function fileName(name) {
  const { stem, extension } = nameParts(name);
  return h('b', { class: 'desk-file-name', title: name }, h('i', null, stem), extension);
}

/** The chosen files: a picture of them, their name and size, and the buttons that change the choice.
 *  `view` opens one of them. Without it, each file of a list stands beside a small sheet. */
export function fileSide(files, { picture, view, viewLabel, rename, several, addFiles, leaveOut }) {
  const one = files.length === 1;
  const facts = h('small', { class: 'desk-facts' }, fmtBytes(files.reduce((sum, file) => sum + file.size, 0)));
  const scopes = h('div', { class: 'desk-scopes' });
  const act = (label, onclick) => h('button', { type: 'button', onclick }, label);
  const side = h('div', { class: 'desk-side' }, picture,
    h('div', { class: 'desk-title' },
      h('h1', { tabIndex: -1, title: one ? files[0].name : null },
        one ? briefName(files[0].name) : several?.(files.length) ?? uiText`파일 ${files.length}개`), rename),
    facts, scopes,
    one ? null : h('ul', { class: 'desk-files', 'aria-label': uiText('선택한 파일') }, files.map(file =>
      h('li', { class: 'desk-file' + (view ? '' : ' start-row') },
        view ? h('button', { type: 'button', class: 'desk-open', title: file.name + ' · ' + viewLabel, onclick: () => view(file) }, fileName(file.name))
          : [sheetOf(file), h('span', null, fileName(file.name))],
        h('button', { type: 'button', class: 'desk-remove', 'aria-label': file.name + uiText(' 빼기'), onclick: () => leaveOut(file) }, icon('close'))))),
    h('div', { class: 'desk-acts desk-glass' }, one && view ? act(viewLabel, () => view(files[0])) : null,
      act(uiText('파일 추가'), addFiles), act(uiText('비우기'), () => shelf.select([]))),
    // The Mac app counts these to learn that every file arrived. Installed copies rely on the name.
    one || view ? h('span', { hidden: true }, files.map(file => h('i', { class: 'start-row' }, one && h('span', null, file.name)))) : null);
  return { side, facts, setScopes: toggles => fill(scopes, toggles) };
}

/** Panes of glass shine where the pointer is. */
export function lightUnderPointer(...nodes) {
  for (const node of nodes) node.addEventListener('pointermove', event => {
    const pane = event.target.closest('.desk-glass');
    if (!pane) return;
    const box = pane.getBoundingClientRect();
    pane.style.setProperty('--mx', event.clientX - box.left + 'px');
    pane.style.setProperty('--my', event.clientY - box.top + 'px');
  });
}

export const sameFiles = (one, other) => one.length === other.length && one.every((file, i) => file === other[i]);
const shared = list => list.every(item => item === list[0]) ? list[0] : undefined;

/** The page for any files: their sheets at the side, and the tasks that take all of them. */
export function filesPanel(files, { go, addFiles, leaveOut, clearQuery }) {
  const facts = files.map(about), [first] = files;
  // Two of different formats say more about the files than two of the same.
  const second = files.find(file => extOf(file.name) !== extOf(first.name)) || files[1];
  const { side, setScopes } = fileSide(files, { addFiles, leaveOut,
    picture: h('div', { class: 'desk-stand' + (second ? ' two' : '') }, second && sheetOf(second), sheetOf(first)) });
  const choices = selectionPanel(files, go, clearQuery, shared(facts.map(({ title }) => title)));
  const body = h('div', { class: 'desk-main' }, choices.panel);
  lightUnderPointer(side, body);
  return {
    tone: shared(facts.map(({ tone }) => tone)) || 'other', nodes: [paints(), side, body],
    find: choices.find, shows: list => sameFiles(list, files), setScopes, close() {},
  };
}
