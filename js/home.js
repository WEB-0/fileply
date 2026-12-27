import { searchCatalog, sectionsFor } from './catalog.js';
import { english, uiText } from './lang.js';
// 홈과 도구 목록은 같은 검색·분류 상태를 사용합니다.
import { TOOLS, SHORTCUTS, getTool } from './registry.js';
import { h, fill, icon } from './core/dom.js';
import { toolArt } from './core/tool-art.js';
import { directory, groupFor } from './groups.js';
import { startPanel } from './start.js';
import { shelf } from './core/shelf.js';
import { savedTasks } from './core/presets.js';
import { acceptsSelection } from './core/file-actions.js';

const queries = new Map();
const sectionState = new Map();
const toolUrl = tool => tool.href || '#/' + tool.id;

export function resetHome() { queries.clear(); }

export function renderHome(app, mode, { isFav, toggleFav, go, category, title, finder, resume, onCleanup, recent, store }) {
  const landing = mode === 'home';
  if (landing && resume) queries.delete(mode);
  const favorites = mode === 'favorites';
  const history = mode === 'recent';
  const sections = [
    ['quick', english ? 'Quick tools' : '바로 쓰기'],
    ['favorites', uiText('즐겨찾기')],
    ['recent', english ? 'Recent' : '최근 사용'],
  ];
  let section = store.get('home-section', 'quick');
  if (!sections.some(([id]) => id === section)) section = 'quick';
  const switcher = landing ? h('div', { class: 'home-switch', role: 'group', 'aria-label': uiText('작업 공간') },
    sections.map(([id, text]) => h('button', {
      type: 'button', dataset: { section: id },
      onclick() {
        section = id;
        store.set('home-section', id);
        paint();
      },
    }, text))) : null;
  const browse = landing ? h('a', { class: 'browse-all', href: '#/tools' },
    uiText('전체 도구'), ' ', String(directory().length), icon('arrowR')) : null;
  const workspace = landing ? startPanel(go, onCleanup, paint, clearQuery) : null;
  const start = workspace?.panel;
  const catalog = h('section', { class: 'catalog' });
  function clearQuery() {
    search.value = '';
    queries.delete(mode);
    paint();
    search.focus();
  }
  const list = h('div');
  const fold = mode === 'tools' ? h('button', { type: 'button', class: 'text-button catalog-fold',
    onclick() {
      const open = !list.querySelector('details[open]');
      for (const section of list.querySelectorAll('details')) section.open = open;
      updateFold();
    },
  }) : null;
  // A native toggle event can arrive after a search replaces the list.
  function rememberSections() {
    for (const element of list.querySelectorAll('.catalog-section'))
      sectionState.set(element.dataset.section, element.open);
  }
  if (fold) onCleanup(rememberSections);
  function updateFold() {
    fold.textContent = list.querySelector('details[open]')
      ? (english ? 'Collapse all' : '전체 접기') : (english ? 'Expand all' : '전체 펼치기');
  }
  function grid(tools) {
    return h('div', { class: 'tool-grid' + (asList ? ' as-list' : '') }, tools.map(tile));
  }
  function sectionList(tools) {
    const expanded = !matchMedia('(max-width:660px)').matches;
    return sectionsFor(tools).map(({ id, title, hint, tools }) => {
      const details = h('details', { class: 'catalog-section', dataset: { section: id }, open: sectionState.get(id) ?? expanded },
        h('summary', null, icon('down'), h('span', null, title, h('small', null, String(tools.length)),
          h('span', { class: 'catalog-hint' }, hint))), grid(tools));
      details.addEventListener('toggle', () => {
        if (!list.contains(details)) return;
        sectionState.set(id, details.open);
        updateFold();
      });
      return details;
    });
  }
  const label = h(landing ? 'h2' : 'h1');
  const count = h('small', { role: 'status' });
  const clear = history ? h('button', { class: 'text-button', type: 'button', onclick() {
    recent = [];
    store.set('recent', recent);
    paint();
  } }, uiText('목록 지우기')) : null;
  const hint = h('kbd', { 'aria-hidden': 'true' }, '/');
  const modified = e => e.isComposing || e.keyCode === 229 || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey;
  function focusResult(link) {
    link.focus({ preventScroll:true });
    link.scrollIntoView({ block:'nearest' });
  }
  const search = h('input', {
    class: 'search-inp', type: 'search', autocomplete: 'off', value: queries.get(mode) || '',
    placeholder: favorites ? uiText('즐겨찾기에서 검색') : landing || mode === 'tools' ? uiText('도구 검색') : uiText('이 화면에서 검색'),
    'aria-label': uiText('도구 검색'),
    'aria-description': english ? 'Use arrow keys to choose a result. Escape returns to search.'
      : '방향키로 결과를 고르고 Esc로 검색창에 돌아올 수 있습니다.',
    oninput() { queries.set(mode, search.value); paint(); },
    onkeydown(event) {
      if (modified(event) || !search.value.trim()) return;
      if (event.key === 'Escape') { event.preventDefault(); clearQuery(); return; }
      if (!['Enter','ArrowDown','ArrowUp'].includes(event.key)) return;
      // Never jump to an unrelated tool when no match accepts the entire selection.
      const target = start?.querySelector('.start-row') ? start : list;
      const links = target.querySelectorAll('.tool-link');
      event.preventDefault();
      if (!links.length) return;
      if (event.key === 'Enter') links[0].click();
      else focusResult(links[event.key === 'ArrowUp' ? links.length - 1 : 0]);
    },
  });
  finder.append(h('label', { class: 'tool-search' }, icon('search'), search, hint));

  // Use the actual grid so that arrow keys also work in list view and at any zoom.
  function navigate(event) {
    if (modified(event) || !search.value.trim() || !event.target.matches('.tool-link')) return;
    const grid = event.target.closest('.tool-grid,.choice-links');
    if (!grid) return;
    const links = [...grid.querySelectorAll('.tool-link')];
    const i = links.indexOf(event.target);
    const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    let next;
    switch (event.key) {
      case 'ArrowRight': next = i + 1; break;
      case 'ArrowLeft': next = i - 1; break;
      case 'ArrowDown': next = Math.min(i + columns, links.length - 1); break;
      case 'ArrowUp': next = i - columns; break;
      case 'Home': next = 0; break;
      case 'End': next = links.length - 1; break;
      case 'Escape': next = -1; break;
      default: return;
    }
    event.preventDefault();
    if (next < 0) { search.focus(); search.select(); }
    else if (links[next]) focusResult(links[next]);
  }
  list.addEventListener('keydown', navigate);
  start?.addEventListener('keydown', navigate);
  const views = h('div', { class: 'layout-toggle' },
    [['grid', uiText('격자 보기')], ['list', uiText('목록 보기')]].map(([id, name]) =>
      h('button', { type: 'button', title: name, 'aria-label': name, dataset: { id },
        onclick() { store.set('layout', id); layout(id); } }, icon(id))));
  let otherQuery = '';
  const otherCount = h('span');
  const others = h('button', {
    class:'other-matches', type:'button', hidden:true, 'aria-expanded':'false',
    onclick() { showOthers(others.getAttribute('aria-expanded') !== 'true'); },
  }, icon('down'), english ? 'Open without this selection' : '선택한 파일 없이 열기', otherCount);
  function showOthers(open) {
    others.setAttribute('aria-expanded', String(open));
    list.hidden = views.hidden = !open;
  }
  let asList;
  function layout(id) {
    asList = id === 'list';
    for (const group of list.querySelectorAll('.tool-grid')) group.classList.toggle('as-list', asList);
    for (const b of views.children) b.setAttribute('aria-pressed', String(b.dataset.id === id));
  }
  layout(store.get('layout', 'grid') === 'list' ? 'list' : 'grid');

  function tile(tool) {
    const mark = h('button', {
      type: 'button', class: 'save-tool', dataset: { tool: tool.id }, 'aria-label': tool.title + uiText(' 즐겨찾기'),
      title: uiText('즐겨찾기'), 'aria-pressed': String(isFav(tool.id)),
      onclick() { toggleFav(tool.id); refresh(); },
    }, icon('star'));
    return h('article', { class: 'tool-tile' },
      h('a', { class: 'tool-link', href: toolUrl(tool), onclick(event) {
        // Only the visible home selection is in scope. Keep ordinary links in other views.
        if (tool.href || event.button || event.metaKey || event.ctrlKey || event.altKey ||
            event.shiftKey || event.defaultPrevented) return;
        if (tool.settings) {
          // Selection-specific matches are handled in the workspace above.
          event.preventDefault();
          go(tool.id, [], new Map([[tool.id, tool.settings]]));
          return;
        }
        if (!start?.querySelector('.start-row')) return;
        const files = shelf.selection;
        if (!acceptsSelection(tool.id, files)) return;
        event.preventDefault();
        go(tool.id, files);
      } },
        h('span', { class: 'card-icon' }, toolArt(tool.icon)),
        h('span', { class: 'tile-text' }, h('strong', null, tool.title), h('small', null, tool.desc))),
      mark);
  }

  function shortcuts(query, selected) {
    const tasks = savedTasks().filter(({id,name}) => !query ||
      (name+' '+getTool(id)?.title).toLowerCase().includes(query.toLowerCase()));
    if (!tasks.length) return null;
    const files = selected ? shelf.selection : [];
    return h('section', { class:'saved-tasks' },
      h('h2', null, english ? 'My tasks' : '내 작업'),
      h('div', { class:'tool-grid' }, tasks.map(({id,name}) => {
        const tool = getTool(id);
        if (!tool) return null;
        const ready = !files.length || acceptsSelection(id,files);
        return h('button', { type:'button', class:'saved-task', disabled:!ready,
          onclick() { go(id, files.slice(), new Map([['presetName',name]])); } },
          icon('bookmark'), h('span', null, h('strong', null, name),
            h('small', null, tool.title, ready ? '' : english ? ' · Check file types' : ' · 파일 형식 확인')),
          icon('arrowR'));
      })));
  }
  const watch = e => { if (!e.key || e.key.startsWith('ps:presets:1:')) paint(); };
  window.addEventListener('storage', watch);
  onCleanup(() => window.removeEventListener('storage', watch));

  function paint() {
    const query = search.value.trim();
    hint.textContent = query ? (english ? '↓ Select' : '↓ 선택') : '/';
    const matching = workspace?.find(query);
    const selected = !!start?.querySelector('.start-row');
    if (landing) search.placeholder = selected ? (english ? 'Find a task' : '가능한 작업 검색') : uiText('도구 검색');
    const homeSection = landing && !query ? section : null;
    const pinned = favorites || homeSection === 'favorites';
    const past = history || homeSection === 'recent';
    const options = past ? (Array.isArray(recent) ? recent : []).map(getTool).filter(Boolean)
      : homeSection === 'quick' ? SHORTCUTS.map(getTool).filter(Boolean) : TOOLS;
    if (switcher) {
      switcher.hidden = !homeSection;
      label.hidden = count.hidden = !!homeSection;
      for (const button of switcher.children) {
        button.setAttribute('aria-pressed', String(homeSection === button.dataset.section));
      }
    }
    const browsing = !query && !pinned && !past && homeSection !== 'quick';
    let hit = browsing ? directory(category?.id) : searchCatalog(options.filter(tool => (!pinned || isFav(tool.id))
      && (!category || tool.cat === category.id || tool.also?.includes(category.id))), query, pinned || past);
    if (matching) hit = hit.filter(tool => !matching.has(groupFor(tool.id)?.id ?? tool.id));
    catalog.hidden = !!matching && !hit.length;
    if (browse) browse.hidden = !homeSection || !hit.length;
    others.hidden = !matching;
    if (matching) {
      label.hidden = count.hidden = true;
      otherCount.textContent = String(hit.length);
      if (otherQuery !== query) showOthers(false);
    } else {
      list.hidden = views.hidden = false;
    }
    otherQuery = matching ? query : '';
    label.textContent = query ? uiText('검색 결과') : pinned ? uiText('즐겨찾기') : title;
    count.textContent = hit.length;
    if (clear) clear.hidden = !options.length;
    if (start) start.hidden = !!query && !selected;
    let empty;
    const tasks = pinned ? shortcuts(query, selected) : null;
    if (!hit.length && !tasks) {
      const noSaved = pinned && !TOOLS.some(tool => isFav(tool.id));
      const noneRecent = past && !options.length;
      empty = h('div', { class: 'catalog-empty' }, icon(noSaved ? 'star' : noneRecent ? 'history' : 'search'),
        h('strong', null, noSaved ? uiText('아직 즐겨찾기가 비어 있어요') : noneRecent ? uiText('최근 사용한 도구가 없습니다.') : uiText('조건에 맞는 도구가 없어요')),
        noSaved || noneRecent ? h('a', { class: 'text-button', href: '#/tools' }, noSaved ? uiText('전체 도구에서 별을 눌러 추가하기') : uiText('전체 도구'), icon('arrowR'))
          : h('button', { class: 'text-button', type: 'button', onclick: clearQuery }, uiText('검색과 분류 초기화'), icon('arrowR')));
    }
    if (fold) { rememberSections(); fold.hidden = !browsing; }
    if (fold && browsing) {
      fill(list, sectionList(hit));
      updateFold();
    } else fill(list, tasks, grid(hit), empty);
  }
  function refresh() {
    const active = document.activeElement;
    const focused = list.contains(active);
    const tile = active.closest('.tool-tile');
    const id = tile?.querySelector('.save-tool')?.dataset.tool;
    const index = [...list.querySelectorAll('.tool-tile')].indexOf(tile);
    paint();
    if (focused) {
      const marks = [...list.querySelectorAll('.save-tool')];
      const mark = marks.find(b => b.dataset.tool === id) || marks[Math.min(index, marks.length - 1)];
      const next = active.matches('.tool-link') ? mark?.parentElement.querySelector('.tool-link') : mark;
      (next || search).focus({ preventScroll: true });
    }
  }
  paint();
  fill(catalog, h('div', { class: 'catalog-heading' }, switcher, label, count, clear, fold, others, views), list, browse);
  fill(app, start, catalog);
  if (resume && shelf.selection.length) workspace?.resumeSelection();
  return refresh;
}
