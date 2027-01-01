import './offline.js';
import { markInstalled } from './install.js';
import { english, uiText, localize, locale } from './lang.js';
// 홈 화면, 주소(#/도구) 이동, 도구 화면 틀
import { SITE, CATEGORIES, getTool, toolTitle, moduleOf } from './registry.js';
import { h, fill, icon, toast, confirmBox, dismissModals } from './core/dom.js';
import { toolIcon } from './core/tool-icons.js';
import { directory, groupFor, headingOf, placeOf } from './groups.js';
import { modeNav } from './modes.js';
import { mountRail } from './rail.js';
import { renderHome, resetHome } from './home.js';
import { mountSimpleTool } from './core/ui.js';
import { describeError } from './core/files.js';
import { installMotion } from './core/motion.js';

import { sheetHints } from './core/photo-specs.js';
import { holdWork, takeWork } from './core/language-transfer.js';
import { readReload, saveReload } from './core/reload.js';
import { mountTray } from './tray.js';
import { shelf } from './core/shelf.js';
import { listenForLaunchFiles } from './launch-files.js';

const app = document.getElementById('app');
const catOf = id => CATEGORIES.find(c => c.id === id);

// ── 브라우저에 기억해 두는 것(즐겨찾기·최근 사용) ───────────────────────
const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem('ps:' + k)); return v ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('ps:' + k, JSON.stringify(v)); } catch { /* 저장 못 해도 동작에는 지장 없음 */ } },
};
function readFavorites() {
  const ids = store.get('fav', null);
  return Array.isArray(ids) ? [...new Set(ids)].filter(getTool) : [];
}
let favs = readFavorites();
let refreshFavorites;
window.addEventListener('storage', event => {
  if (!['ps:fav', 'ps:recent', null].includes(event.key) || event.storageArea !== localStorage) return;
  favs = readFavorites();
  rail.count('favorites', favs.length);
  rail.count('recent', recentTools().length);
  if (event.key === 'ps:recent' && view !== 'recent' && view !== 'home') return;
  refreshFavorites?.();
});
const isFav = id => favs.includes(id);
function toggleFav(id) {
  favs = isFav(id) ? favs.filter(x => x !== id) : [...favs, id];
  store.set('fav', favs);
  rail.count('favorites', favs.length);
}
function recentTools() {
  const saved = store.get('recent', []);
  return Array.isArray(saved) ? saved.map(getTool).filter(Boolean) : [];
}
function saveRecent(ids) {
  store.set('recent', ids);
  rail.count('recent', ids.length);
}

// ── 이동 ───────────────────────────────────────────────────────────────
let cleanups = [];
let pendingDrafts = readReload();
let activeTool;
window.addEventListener('pagehide', () => saveReload(activeTool));
let pendingFiles = null;   // 다른 도구에서 넘겨받은 파일
const scrollPositions = new Map();
let view = '';

/** replace: 뒤로 가기에 남기지 않고 옮깁니다. 한 도구 안에서 탭을 바꿀 때 씁니다. */
function go(id, files, drafts, { replace = false } = {}) {
  pendingDrafts = drafts ? { id, drafts } : null;
  pendingFiles = files && files.length ? files : null;
  if (pendingFiles) shelf.remember(pendingFiles);
  if (replace) history.replaceState(history.state, '', location.pathname + location.search + '#/' + id);
  if (location.hash === '#/' + id) route(); else location.hash = '#/' + id;
}

// Only an explicit return uses the checked Work files. Normal Home visits stay fresh.
let returnToFiles = false;
function filesButton() {
  const back = h('button', { type:'button', class:'back-to-files', async onclick() {
    const ctx = activeTool;
    if (!ctx || !shelf.selection.length) return;
    if (ctx.isBusy?.() || app.querySelector('.tool-body :is(.progress,.cover,.bc-panel[aria-busy=true])')) {
      toast(english ? localize('Finish or stop the task first.') : '작업을 끝내거나 중단한 후 이동하세요.', 'warn');
      return;
    }
    if (ctx.hasUnsavedChanges?.() && !await confirmBox(
      english ? localize('Return to the workspace?') : '작업 공간으로 돌아갈까요?',
      english ? localize('You’ll lose unsaved edits to this PDF.') : '저장하지 않은 PDF 편집 내용이 사라져요.',
      english ? localize('Discard edits') : '편집 내용 버리기', true)) return;
    if (!ctx.active) return;
    returnToFiles = true;
    go('');
  } }, icon('arrowL'), h('span', null, uiText('작업 공간')));
  function update() {
    const n = shelf.selection.length;
    back.hidden = !n;
    back.title = uiText`선택한 파일 ${n}개로 할 수 있는 작업 보기`;
  }
  update();
  cleanups.push(shelf.subscribe(update));
  return back;
}

function route() {
  const resume = returnToFiles;
  returnToFiles = false;
  dismissModals();
  activeTool = null;
  cleanups.forEach(fn => { try { fn(); } catch (e) { console.warn(e); } });
  cleanups = [];
  const id = decodeURIComponent(location.hash.replace(/^#\/?/, '').split('?')[0]);
  if (id === 'school') history.replaceState(history.state, '', location.pathname + location.search + '#/');
  const tool = id && getTool(id);
  const isTool = !!(tool && !tool.href);
  // 예전 분류 주소(#/tools/organize 등)는 그 분류가 들어 있는 묶음을 열어 소제목으로 갑니다.
  const { group, part } = id.startsWith('tools/') && placeOf(id.slice(6)) || {};
  const page = group ? 'tools/' + group.id : id;
  if (page !== id) history.replaceState(history.state, '', location.pathname + location.search + '#/' + page);
  const nextView = isTool ? 'tool' : group || ['tools', 'favorites', 'recent'].includes(id) ? page : 'home';
  if (view && view !== 'tool') scrollPositions.set(view, window.scrollY);
  view = nextView;
  document.body.classList.toggle('on-tool', isTool);
  document.body.classList.toggle('at-home', view === 'home');
  const title = isTool ? rail.select('tools/' + placeOf(tool.cat).group.id, tool, pendingFiles?.length ? filesButton() : null)
    : rail.select(view);
  const finder = document.getElementById('finder');
  fill(finder);
  if (isTool) renderTool(tool);
  else {
    document.title = view === 'home' ? SITE.name + ' — ' + SITE.tagline : title + ' — ' + SITE.name;
    refreshFavorites = renderHome(app, view, {
      isFav, toggleFav, go, group, title, finder, resume, onCleanup: fn => cleanups.push(fn), recentTools, saveRecent, store,
      searchAll() {
        scrollPositions.delete('tools');
        location.hash = '#/tools';
      },
    });
    window.scrollTo({ top: resume ? 0 : scrollPositions.get(view) || 0, behavior: 'instant' });
    if (part && part !== group.parts[0]) {
      app.querySelector('[data-part="' + part.categories[0] + '"]')?.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  }
}

// 한컴이 공개한 HWP 형식 문서의 고지 조건에 따라 한글 문서를 다루는 도구의 사용법에 표시합니다.
// 본 제품은 한글과컴퓨터의 한글 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다.
const NOTICES = 'https://github.com/WEB-0/fileply/blob/main/THIRD_PARTY_NOTICES.md';
const hwpTools = ['pdf-to-hwpx', 'image-to-pdf', 'image-to-hwpx'];
const hwpCredit = () => h('p', { class: 'help-credit' },
  english ? localize('This product was developed with reference to Hancom’s public documentation of the Hangul document file format (.hwp).')
    : '본 제품은 한글과컴퓨터의 한글 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다.', ' ',
  h('span', null, english ? localize('HWP engine: ') : '한글 문서 엔진: ',
    h('a', { href: 'https://github.com/edwardkim/rhwp', target: '_blank', rel: 'noopener noreferrer' }, 'rhwp'), ' (MIT) · ',
    h('a', { href: NOTICES, target: '_blank', rel: 'noopener noreferrer' }, english ? localize('Open-source licenses') : '오픈소스 라이선스')));

// ── 도구 화면 ──────────────────────────────────────────────────────────
async function renderTool(tool) {
  document.title = `${toolTitle(tool)} — ${SITE.name}`;
  saveRecent([tool.id, ...recentTools().map(t => t.id).filter(id => id !== tool.id)].slice(0, 8));
  const c = catOf(tool.cat);
  const root = h('div', { class: 'tool-body' }, h('div', { class: 'tool-loading' }, h('div', { class: 'spinner' }), uiText('도구를 불러오는 중…')));
  refreshFavorites = () => {
    star.classList.toggle('on', isFav(tool.id));
    star.setAttribute('aria-pressed', String(isFav(tool.id)));
  };
  const star = h('button', {
    title: uiText('즐겨찾기'), class: 'btn btn-sm fav-btn' + (isFav(tool.id) ? ' on' : ''), 'aria-pressed': String(isFav(tool.id)),
    onclick: () => { toggleFav(tool.id); refreshFavorites(); toast(isFav(tool.id) ? uiText('즐겨찾기에 넣었습니다.') : uiText('즐겨찾기에서 뺐습니다.'), 'ok', 1600); },
  }, icon('star'), h('span', null, uiText('즐겨찾기')));
  const helpBox = h('div', { id: 'tool-help', class: 'help-box', hidden: true });
  const helpBtn = h('button', { title: uiText('사용법'), class: 'btn btn-sm', hidden: true, 'aria-controls': 'tool-help', 'aria-expanded': 'false', onclick: () => {
    helpBox.hidden = !helpBox.hidden;
    helpBtn.setAttribute('aria-expanded', String(!helpBox.hidden));
  } }, icon('help'), h('span', null, uiText('사용법')));
  const family = groupFor(tool.id);
  const heading = headingOf(tool);
  const related = directory(tool.cat).filter(t => t.id !== tool.id && (!family || groupFor(t.id) !== family)).slice(0, 8);

  fill(app,
    h('div', { class: 'tool-page hue-' + c.hue },
      h('header', { class: 'tool-head', dataset: { tone: placeOf(tool.cat).group.id } },
        toolIcon({ id: tool.id, title: heading.title }),
        h('div', { class: 'tool-head-text' }, h('h1', null, heading.title, tool.badge && h('span', { class: 'tool-badge' }, tool.badge)), h('p', null, heading.desc)),
        h('div', { class: 'tool-head-actions' }, helpBtn, star)),
      helpBox,
      root,
      h('div', { class: 'privacy-note' }, icon('lock'), h('span', null, tool.id==='device-link' ? uiText('직접 보낸 파일과 글은 연결된 기기로 전달됩니다.') : tool.id==='network-check' ? uiText('측정을 시작하면 Cloudflare와 시험 데이터를 주고받습니다.') : uiText('변환과 편집은 사용자의 기기에서 처리하며 원본을 서버에 올리지 않습니다.'))),
      related.length ? h('section', { class: 'related' }, h('h2', null, uiText`‘${c.title}’의 다른 도구`),
        h('div', { class: 'related-list' }, related.map(t => h('a', { class: 'chip', href: t.href || '#/' + t.id }, toolTitle(t))))) : null));
  window.scrollTo({ top: 0, behavior: 'instant' });

  const myCleanups = cleanups;
  const ctx = {
    id: tool.id,
    info: tool,
    preset: tool.preset || {},
    initialFiles: pendingFiles,
    modeDrafts: pendingDrafts?.id === tool.id ? pendingDrafts.drafts : new Map(),
    tool: getTool,
    go,
    toast,
    onCleanup: fn => myCleanups.push(fn),
    get active() { return myCleanups === cleanups; },
    done() {},
  };
  activeTool = ctx;
  pendingFiles = pendingDrafts = null;
  const modes = modeNav(tool, ctx);
  if (modes) root.before(modes);

  let def;
  try {
    def = (await import(moduleOf(tool))).default;
  } catch (e) {
    console.error(e);
    if (myCleanups !== cleanups) return;
    fill(root, h('div', { class: 'panel empty' }, h('h3', null, uiText('이 도구를 불러오지 못했습니다')),
      h('p', null, uiText('인터넷 연결을 확인한 뒤 새로 고침 해 주세요.')), h('p', { class: 'muted small' }, String(e.message || e))));
    return;
  }
  if (myCleanups !== cleanups) return;   // 불러오는 사이에 다른 화면으로 이동함
  const url = new URL(location.href);
  if (tool.id === 'merge' && url.searchParams.get('demo') === 'orbit' && !ctx.initialFiles) {
    const reverse = url.searchParams.get('sampleOrder') === 'reverse';
    url.searchParams.delete('demo');
    url.searchParams.delete('sampleOrder');
    history.replaceState(history.state, '', url);
    try {
      ctx.initialFiles = await (await import('./sample.js')).sampleFiles();
      if (reverse) ctx.initialFiles.reverse();
    } catch {
      if (myCleanups === cleanups) toast(english ? 'Sample unavailable. Choose your own files below.' : '예시를 열 수 없습니다. 파일을 직접 선택하세요.', 'warn');
    }
    if (myCleanups !== cleanups) return;
  }
  if (def.help && def.help.length) {
    helpBtn.hidden = false;
    fill(helpBox, h('ol', null, def.help.map(s => h('li', null, s))),
      tool.cat === 'hangul' || hwpTools.includes(tool.id) ? hwpCredit() : null);
  }
  fill(root);
  try {
    if (typeof def.mount === 'function') await def.mount(root, ctx);
    else mountSimpleTool(root, def, ctx);
  } catch (e) {
    console.error(e);
    fill(root, h('div', { class: 'panel empty' }, h('h3', null, uiText('도구를 여는 중에 문제가 생겼습니다')), h('p', null, describeError(e))));
  }
}

// ── 시작 ───────────────────────────────────────────────────────────────
document.querySelector('.skip-link').addEventListener('click', event => {
  event.preventDefault();
  app.focus();
});
function resetWorkspace() {
  resetHome();
  scrollPositions.set('home', 0);
  if (view === 'home') {
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (location.hash === '#/') route();
  }
}
for (const home of document.querySelectorAll('#brand,.compact-brand')) home.addEventListener('click', resetWorkspace);
const language = document.getElementById('language');
language.value = locale;
language.setAttribute('aria-label', {
  ko: '언어 선택', en: 'Language', ja: '言語', 'zh-CN': '语言', 'zh-TW': '語言',
}[locale]);
const about = document.getElementById('about');
about.textContent = {
  ko: 'Fileply 소개', en: 'About Fileply', ja: 'Fileply 紹介', 'zh-CN': 'Fileply 简介', 'zh-TW': 'Fileply 簡介',
}[locale];
about.lang = locale;
if (english) {
  document.documentElement.lang = locale;
  document.querySelector('meta[name=description]').content = 'Merge PDFs, convert documents and edit images, video and audio in your browser with Fileply.';
  document.querySelector('.skip-link').textContent = localize('Skip to content');
  document.querySelector('#brand').setAttribute('aria-label', localize('Fileply home'));
  document.querySelector('.top-nav').setAttribute('aria-label', localize('Main navigation'));
  document.querySelector('.policy-link strong').textContent = {
    en: 'Privacy Policy (Korean)', ja: 'プライバシーポリシー（韓国語）',
    'zh-CN': '隐私政策（韩语）', 'zh-TW': '隱私權政策（韓文）',
  }[locale];
  document.querySelector('.privacy-link').href = 'about/#privacy';
  document.querySelector('.privacy-link').textContent = localize('Privacy');
  document.querySelector('.issue-link').textContent = localize('Report an issue');
} else {
  about.href = 'about/ko.html';
}
let reopened;
try {
  reopened = await takeWork();
  if (reopened) {
    const selected = [];
    for (const {file, result, source, checked, sheet} of reopened.rows) {
      if (sheet) sheetHints.set(file,sheet);
      shelf.remember([file], result, [source]);
      if (checked) selected.push(file);
    }
    shelf.select(selected);
    if (reopened.tool) {
      pendingFiles = reopened.inputs;
      pendingDrafts = {id:reopened.tool, drafts:new Map([['recovered',reopened.settings]])};
    }
  }
} catch {
  toast(english ? 'The transfer expired. Select the original files again.'
    : '임시 전달이 만료됐어요. 원본 파일을 다시 선택하세요.', 'warn', 7000);
}
const rail = mountRail();
rail.count('favorites', favs.length);
rail.count('recent', recentTools().length);
mountTray(go);
language.onchange = () => switchTo(language.value);
async function switchTo(next) {
  // Keep displaying the active language until a transfer succeeds. Cancelling
  // a prompt or losing access to the transfer worker leaves this page intact.
  language.value = locale;
  if (language.disabled || next === locale) return;
  const url = new URL(location.href);
  url.searchParams.set('lang', next);
  const ctx = activeTool;
  if (view === 'tool' && !confirm(english
    ? localize('Work files will carry over. Processing stops and unsaved edits, text and page ranges will be lost. Continue?')
    : '작업 파일은 유지됩니다. 실행 중인 작업은 중단되고 저장하지 않은 편집 내용과 입력한 문구·쪽 범위는 사라집니다. 언어를 바꿀까요?')) return;
  language.disabled = true;
  try {
    if (shelf.size || ctx?.currentFiles?.().length) {
      await holdWork(() => ({
        rows:shelf.rows.map(row=>({
          file:row.file, result:row.result, source:row.source?.file,
          checked:row.selected, sheet:sheetHints.get(row.file),
        })),
        home:!!document.querySelector('.start-work:not([hidden])'),
        tool:ctx?.id, inputs:ctx?.currentFiles?.(), settings:ctx?.readOptions?.(),
      }),url, () => ctx === activeTool && location.hash === url.hash);
      if (ctx !== activeTool || location.hash !== url.hash) return;
    }
    try { localStorage.setItem('ps:language', next); } catch { /* explicit link still works */ }
    location.replace(url);
  } catch {
    toast(english ? 'This browser could not transfer the files. The current workspace is still open. Save results before switching.'
      : '이 브라우저에서 파일을 전달할 수 없어 작업 화면을 유지했어요. 결과를 저장하고 작업 파일을 비운 뒤 다시 시도하세요.', 'warn', 7500);
  } finally { language.disabled = false; }
}
window.addEventListener('hashchange', route);
// “/” 를 누르면 검색 칸으로
window.addEventListener('keydown', e => {
  if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.altKey ||
      document.querySelector('dialog:modal,.modal-back')) return;
  if (view === 'home' && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'o') {
    e.preventDefault();
    const search = document.querySelector('.search-inp');
    if (search?.value) { search.value = ''; search.dispatchEvent(new Event('input')); }
    document.querySelector('.studio-hero input')?.click();
    return;
  }
  if (e.key !== '/' || e.ctrlKey || e.metaKey || e.shiftKey || e.target.isContentEditable ||
      e.target.closest?.('input,textarea,select,[role="textbox"],[role="searchbox"],[role="combobox"]')) return;
  const inp = document.querySelector('.search-inp');
  if (inp) { e.preventDefault(); inp.focus({ preventScroll: true }); }
});
installMotion();
// 창에 파일을 떨어뜨렸을 때 브라우저가 그 파일을 열어 버리지 않게
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => e.preventDefault());
route();
const resumeFiles = () => document.querySelector('.resume-files:not([hidden])')?.click();
if (reopened?.home && view === 'home') resumeFiles();
reopened = null;
listenForLaunchFiles(window.launchQueue, {
  shelf, locale, notify: toast, onLaunch: markInstalled,
  canOpen: () => view === 'home' && !document.querySelector('dialog:modal,.modal-back')
    && !document.querySelector('.search-inp')?.value,
  openSelection() {
    resumeFiles();
    window.scrollTo({ top: 0, behavior: 'instant' });
  },
});

// 개발·점검용 도우미 (주소 끝에 ?dev 를 붙이거나 내 컴퓨터에서 열었을 때만)
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) || /[?&]dev\b/.test(location.search)) {
  import('./dev.js').then(m => m.install({ go }));
}
