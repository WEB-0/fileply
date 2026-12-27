import { english, uiText } from './lang.js';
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

  function add(id, glyph, title, count) {
    const link = h('a', { href: id === 'home' ? '#/' : '#/' + id },
      icon(glyph), title, count ? h('small', null, count) : null);
    links.set(id, { link, title });
    nav.append(link);
  }
  add('home', 'tray', uiText('작업 공간'));
  add('tools', 'grid', uiText('전체 도구'), directory().length);
  add('favorites', 'star', uiText('즐겨찾기'));
  add('recent', 'history', uiText('최근 사용'));
  nav.append(h('h2', null, english ? 'Files' : '파일 도구'));
  add('batch-convert', 'layers', uiText('파일별 일괄 변환'));
  const glyphs = { organize: 'layers', edit: 'edit', security: 'lock', optimize: 'compress',
    hangul: 'hwp', 'to-pdf': 'download', 'from-pdf': 'upload', image: 'image', make: 'pen', formats: 'swap', media: 'sliders' };
  function categories(ids) {
    for (const id of ids) {
      const group = CATEGORIES.find(c => c.id === id);
      const title = id === 'organize' ? uiText('PDF 정리') : id === 'edit' ? uiText('PDF 편집') : group.title;
      const count = directory(id).length;
      add('tools/' + id, glyphs[id], title, count);
    }
  }
  categories(['hangul', 'image', 'media', 'formats', 'make']);
  nav.append(h('h2', null, 'PDF'));
  categories(['organize', 'edit', 'to-pdf', 'from-pdf', 'security', 'optimize']);
  document.getElementById('language').prepend(icon('globe'));
  document.getElementById('about').prepend(icon('info'));
  toggle.append(icon('sidebar'));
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
    if (compact.matches) { panel.showModal(); sync(); }
    else { collapsed = !collapsed; layout(); toggle.focus(); }
  };
  compact.addEventListener('change', layout);
  panel.addEventListener('close', sync);
  panel.addEventListener('click', event => {
    if (compact.matches && (event.target.closest('a') || event.clientX >= panel.getBoundingClientRect().right)) panel.close();
  });
  layout();

  return {
    select(id, tool, back) {
      if (compact.matches) panel.close();
      const active = tool && links.has(tool.id) ? tool.id : id;
      for (const [key, { link }] of links) {
        if (key === active) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      }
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
