import { english, uiText, localize } from './lang.js';
import { h, icon, fill } from './core/dom.js';
import { directory } from './groups.js';
import { CATEGORIES } from './registry.js';

export function mountRail() {
  const panel = document.getElementById('rail');
  const toggle = document.getElementById('toggle-rail');
  const nav = panel.querySelector('nav');
  const compact = matchMedia('(max-width: 1020px)');
  const links = new Map();
  let collapsed = false;

  function add(id, glyph, title, count, parent = nav) {
    const link = h('a', { href: id === 'home' ? '#/' : '#/' + id },
      icon(glyph), h('span', null, title), id === 'batch-convert' ? icon('arrowUpRight')
        : count != null ? h('small', { hidden: !count }, count) : null);
    links.set(id, { link, title });
    parent.append(link);
  }
  add('home', 'tray', uiText('작업 공간'));
  add('tools', 'grid', uiText('전체 도구'), directory().length);
  add('favorites', 'star', uiText('즐겨찾기'), 0);
  add('recent', 'history', uiText('최근 사용'), 0);
  add('batch-convert', 'layers', uiText('파일별 일괄 변환'));
  const glyphs = { organize: 'layers', edit: 'edit', security: 'lock', optimize: 'compress',
    hangul: 'hwp', 'to-pdf': 'download', 'from-pdf': 'upload', image: 'image', make: 'pen', formats: 'swap', media: 'sliders' };
  function categories(name, hint, ids) {
    const section = h('details', { open: true }, h('summary', null, name, h('span', null, hint), icon('down')));
    nav.append(section);
    for (const id of ids) {
      const group = CATEGORIES.find(c => c.id === id);
      const title = id === 'organize' ? uiText('PDF 정리') : id === 'edit' ? uiText('PDF 편집') : group.title;
      const count = directory(id).length;
      add('tools/' + id, glyphs[id], title, count, section);
    }
  }
  categories(english ? localize('Files & media') : '파일·미디어', english ? localize('Photos, video, HWP') : '이미지, 영상, 한글',
    ['hangul', 'image', 'media', 'formats', 'make']);
  categories('PDF', english ? localize('Merge, edit, convert') : '합치기, 편집, 변환',
    ['organize', 'edit', 'to-pdf', 'from-pdf', 'security', 'optimize']);
  document.querySelector('.language-picker').prepend(icon('globe'));
  document.getElementById('about').prepend(icon('info'));
  panel.querySelector('.rail-head').append(h('button', {
    type: 'button', class: 'rail-close', 'aria-label': english ? localize('Close sidebar') : '사이드바 닫기',
    onclick: () => panel.close(),
  }, icon('close')));
  toggle.append(icon('sidebar'));
  function reveal() {
    const link = nav.querySelector('[aria-current]');
    if (!link) return;
    const section = link.closest('details');
    if (section) section.open = true;
    if (panel.open) link.scrollIntoView({ block: 'nearest' });
  }
  toggle.setAttribute('aria-label', uiText('사이드바 열기/닫기'));
  function sync() {
    document.body.classList.toggle('with-rail', !compact.matches && panel.open);
    toggle.setAttribute('aria-expanded', String(panel.open));
  }
  function layout() {
    if (panel.open) panel.close();
    // Opening a non-modal sidebar must not steal focus from the workspace.
    if (!compact.matches && !collapsed) panel.open = true;
    sync();
  }
  toggle.onclick = () => {
    if (compact.matches) { panel.showModal(); sync(); reveal(); }
    else { collapsed = !collapsed; layout(); toggle.focus(); if (panel.open) reveal(); }
  };
  function setupGroups() {
    // A single expanded group keeps both headings within reach in the drawer.
    const groups = nav.querySelectorAll('details');
    groups.forEach((group, index) => {
      group.removeAttribute('name');
      group.open = !compact.matches || index === 0;
    });
    if (compact.matches) groups.forEach(group => group.setAttribute('name', 'rail-groups'));
    reveal();
  }
  compact.addEventListener('change', () => { layout(); setupGroups(); });
  panel.addEventListener('close', sync);
  panel.addEventListener('click', event => {
    if (compact.matches && (event.target.closest('a') || event.clientX >= panel.getBoundingClientRect().right)) panel.close();
  });
  layout();
  setupGroups();

  return {
    count(id, value) {
      const badge = links.get(id).link.querySelector('small');
      badge.hidden = !value;
      badge.textContent = value;
    },
    select(id, tool, back) {
      if (compact.matches) panel.close();
      const active = tool && links.has(tool.id) ? tool.id : id;
      for (const [key, { link }] of links) {
        if (key === active) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      }
      reveal();
      const title = links.get(id).title;
      const heading = document.getElementById('view-name');
      if (tool) {
        fill(heading, back, h('a', { href: '#/tools' }, uiText('전체 도구')), h('span', { 'aria-hidden': 'true' }, '/'),
          h('a', { href: '#/' + id }, title));
      } else heading.textContent = title;
      return title;
    },
  };
}
