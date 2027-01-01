import { searchCatalog, sectionsFor } from './catalog.js';
import { english, uiText, localize } from './lang.js';
// 홈과 도구 목록은 같은 검색·분류 상태를 사용합니다.
import { TOOLS, SHORTCUTS, getTool, toolTitle } from './registry.js';
import { h, fill, icon } from './core/dom.js';
import { groupArt } from './core/desk-art.js';
import { toolIcon } from './core/tool-icons.js';
import { directory, groupFor, listed, partsOf, placeOf } from './groups.js';
import { startPanel } from './start.js';
import { shelf } from './core/shelf.js';
import { savedTasks } from './core/presets.js';
import { acceptsSelection } from './core/file-actions.js';

// Keep the scroll position from before a search, even across a trip into a tool.
const queries = new Map();
const sectionState = new Map();
const toolUrl = tool => tool.href || '#/' + tool.id;

export function resetHome() { queries.clear(); }

export function renderHome(app, mode, { isFav, toggleFav, go, group, title, finder, resume, onCleanup, recentTools, saveRecent, store, searchAll }) {
  const landing = mode === 'home';
  if (landing && resume) queries.delete(mode);
  const favorites = mode === 'favorites';
  const history = mode === 'recent';
  const sections = [
    ['quick', english ? localize('Quick tools') : '바로 쓰기'],
    ['favorites', uiText('즐겨찾기')],
    ['recent', english ? localize('Recent') : '최근 사용'],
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
  const chosen = () => !!start?.querySelector('.start-work:not([hidden])');
  const catalog = h('section', { class: landing ? 'catalog' : 'catalog directory' });
  function filter() {
    const top = queries.get(mode)?.top ?? window.scrollY;
    const active = !!search.value.trim();
    if (active) queries.set(mode, { value: search.value, top });
    else queries.delete(mode);
    paint();
    if (!landing) window.scrollTo({ top: active ? 0 : top, behavior: 'instant' });
  }
  function clearQuery() {
    search.value = '';
    filter();
    search.focus({ preventScroll: true });
  }
  const list = h('div');
  const fold = mode === 'tools' ? h('button', { type: 'button', class: 'text-button catalog-fold',
    onclick() {
      const open = !list.querySelector('details[open]');
      for (const section of list.querySelectorAll('details')) section.open = open;
      updateFold();
    },
  }) : null;
  const jumpLabel = english ? localize('Jump to') : '분류 이동';
  // Goes to a section of All tools, or to a heading of a group that has several.
  const targets = fold ? sectionsFor(directory()) : group?.parts.length > 1 ? partsOf(group, directory(group.id)) : null;
  const picker = targets && h('select', {
    'aria-label': english ? localize('Jump to category') : '분류로 이동',
    onchange() {
      const target = list.querySelectorAll(fold ? '.catalog-section' : '.tool-part')[picker.selectedIndex - 1];
      if (!target) return;
      picker.selectedIndex = 0;
      if (fold) target.open = true;
      const heading = target.querySelector('summary,h2');
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: 'start' });
    },
  }, h('option', { value: '', disabled: true, selected: true }, jumpLabel),
    targets.map(({ id, title }) => h('option', { value: id }, title)));
  const jump = picker && h('label', { class: 'catalog-jump' }, jumpLabel, icon('down'), picker);
  // A native toggle event can arrive after a search replaces the list.
  function rememberSections() {
    for (const element of list.querySelectorAll('.catalog-section'))
      sectionState.set(element.dataset.section, element.open);
  }
  if (fold) onCleanup(rememberSections);
  function updateFold() {
    fold.textContent = list.querySelector('details[open]')
      ? (english ? localize('Collapse all') : '전체 접기') : (english ? localize('Expand all') : '전체 펼치기');
  }
  // The tools of a list lie on one pane. It has the colour of their group, if they share one.
  const pane = (tone, ...content) => h('div', { class: 'tool-pane', dataset: tone && { tone } }, content);
  const grid = tiles => h('div', { class: 'tool-grid' + (asList ? ' as-list' : '') }, tiles);
  // A group with several parts gets a heading for each one.
  function partList(parts, tone) {
    return parts.map(({ id, title, tools }) => {
      const tiles = grid(tools.map(tool => tile(tool, tone)));
      return parts.length < 2 ? tiles
        : h('section', { class: 'tool-part', dataset: { part: id } }, h('h2', { tabindex: '-1' }, title), tiles);
    });
  }
  function sectionList(tools) {
    const expanded = !matchMedia('(max-width:660px)').matches;
    return sectionsFor(tools).map(({ id, title, hint, parts, tools }) => {
      const details = h('details', { class: 'catalog-section', dataset: { section: id, tone: id }, open: sectionState.get(id) ?? expanded },
        h('summary', null, groupArt(id),
          h('span', { class:'section-title' }, title, h('small', null, tools.length),
            h('span', { class:'catalog-hint' }, hint)), icon('down')), partList(parts, id));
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
    saveRecent([]);
    paint();
  } }, uiText('목록 지우기')) : null;
  const hint = h('kbd', { 'aria-hidden': 'true' }, '/');
  const modified = e => e.isComposing || e.keyCode === 229 || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey;
  function focusResult(link) {
    link.focus({ preventScroll:true });
    link.scrollIntoView({ block:'nearest' });
  }
  const search = h('input', {
    class: 'search-inp', type: 'search', autocomplete: 'off', value: queries.get(mode)?.value || '',
    placeholder: favorites ? uiText('즐겨찾기에서 검색') : landing || mode === 'tools' ? uiText('도구 검색') : uiText('이 화면에서 검색'),
    'aria-label': uiText('도구 검색'),
    'aria-description': english ? 'Use arrow keys to choose a result. Escape returns to search.'
      : '방향키로 결과를 고르고 Esc로 검색창에 돌아올 수 있습니다.',
    oninput: filter,
    onkeydown(event) {
      if (modified(event) || !search.value.trim()) return;
      if (event.key === 'Escape') { event.preventDefault(); clearQuery(); return; }
      if (!['Enter','ArrowDown','ArrowUp'].includes(event.key)) return;
      // Never jump to an unrelated tool when no match accepts the entire selection.
      const target = chosen() ? start : list;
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
  }, icon('down'), english ? localize('Open without this selection') : '선택한 파일 없이 열기', otherCount);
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

  const toneOf = tool => placeOf(tool.cat).group.id;
  // No line begins with a middle dot. An invisible joiner holds it at the word before.
  const joined = text => text.replaceAll('·', '\u2060·');
  function tile(tool, tone = toneOf(tool)) {
    const mark = h('button', {
      type: 'button', class: 'save-tool', dataset: { tool: tool.id }, 'aria-label': toolTitle(tool) + uiText(' 즐겨찾기'),
      title: isFav(tool.id) ? (english ? localize('Remove from favorites') : '즐겨찾기에서 빼기')
        : (english ? localize('Add to favorites') : '즐겨찾기에 추가'), 'aria-pressed': String(isFav(tool.id)),
      onclick() { toggleFav(tool.id); refresh(); },
    }, icon('star'));
    return h('article', { class: 'tool-tile', dataset: { tone } },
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
        if (!chosen()) return;
        const files = shelf.selection;
        if (!acceptsSelection(tool.id, files)) return;
        event.preventDefault();
        go(tool.id, files);
      } },
        toolIcon(tool),
        h('span', { class: 'tile-text' }, h('strong', null, tool.title, tool.badge && h('span', { class: 'tool-badge' }, tool.badge)), h('small', null, joined(tool.desc)))),
      mark);
  }

  function shortcuts(query, selected) {
    const tasks = savedTasks().filter(({id,name}) => !query ||
      (name+' '+getTool(id)?.title).toLowerCase().includes(query.toLowerCase()));
    if (!tasks.length) return null;
    const files = selected ? shelf.selection : [];
    return h('section', { class:'saved-tasks tool-pane' },
      h('h2', null, english ? localize('My tasks') : '내 작업'),
      grid(tasks.map(({id,name}) => {
        const tool = getTool(id);
        if (!tool) return null;
        const ready = !files.length || acceptsSelection(id,files);
        return h('button', { type:'button', class:'saved-task', dataset:{ tone:toneOf(tool) }, disabled:!ready,
          onclick() { go(id, files.slice(), new Map([['presetName',name]])); } },
          toolIcon(tool), h('span', { class:'tile-text' }, h('strong', null, name),
            h('small', null, toolTitle(tool), ready ? '' : english ? ' · Check file types' : ' · 파일 형식 확인')),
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
    const selected = chosen();
    if (landing) search.placeholder = selected ? (english ? localize('Find a task') : '가능한 작업 검색') : uiText('도구 검색');
    const homeSection = landing && !query ? section : null;
    const pinned = favorites || homeSection === 'favorites';
    const past = history || homeSection === 'recent';
    const options = past ? recentTools()
      : homeSection === 'quick' ? SHORTCUTS.map(getTool).filter(Boolean) : TOOLS;
    if (switcher) {
      switcher.hidden = !homeSection;
      label.hidden = count.hidden = !!homeSection;
      for (const button of switcher.children) {
        button.setAttribute('aria-pressed', String(homeSection === button.dataset.section));
      }
    }
    const browsing = !query && !pinned && !past && homeSection !== 'quick';
    let hit = browsing ? directory(group?.id) : searchCatalog(options.filter(tool => (!pinned || isFav(tool.id))
      && listed(tool, group?.id)), query, pinned || past);
    if (matching) hit = hit.filter(tool => !matching.has(groupFor(tool.id)?.id ?? tool.id));
    // The page for an opened document already shows every task it fits.
    catalog.hidden = matching ? !hit.length : !query && !!start?.querySelector('.desk');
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
          : h('button', { class: 'text-button', type: 'button', onclick: clearQuery },
            english ? localize('Clear search') : '검색어 지우기', icon('close')),
        group && query && searchCatalog(TOOLS, query).length ? h('button', {
          class: 'btn search-all', type: 'button',
          onclick() {
            queries.set('tools', { value: search.value, top: 0 });
            searchAll();
          },
        }, icon('search'), english ? localize('Search all tools') : '전체 도구에서 검색') : null);
    }
    if (jump) jump.hidden = !browsing;
    if (fold) { rememberSections(); fold.hidden = !browsing; }
    const tone = group?.id;
    if (fold && browsing) {
      fill(list, sectionList(hit));
      updateFold();
    } else fill(list, tasks, hit.length ? pane(tone, group && browsing ? partList(partsOf(group, hit), tone)
      : grid(hit.map(tool => tile(tool, tone)))) : null, empty);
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
  fill(catalog, h('div', { class: 'catalog-heading' }, switcher, label, count, clear, jump, fold, others, views), list, browse);
  fill(app, start, catalog);
  if (resume && shelf.selection.length) workspace?.resumeSelection();
  return refresh;
}
