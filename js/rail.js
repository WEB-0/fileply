import { english, uiText, localize } from './lang.js';
import { h, icon, fill } from './core/dom.js';
import { directory } from './groups.js';
import { MENU } from './registry.js';

export function mountRail() {
  const panel = document.getElementById('rail');
  const toggle = document.getElementById('toggle-rail');
  const nav = panel.querySelector('nav');
  const compact = matchMedia('(max-width: 1020px)');
  const links = new Map();
  let collapsed = false;

  function add(id, glyph, title, count) {
    const link = h('a', { href: id === 'home' ? '#/' : '#/' + id },
      icon(glyph), h('span', null, title), count != null ? h('small', { hidden: !count }, count) : null);
    links.set(id, { link, title });
    nav.append(link);
  }
  add('home', 'tray', uiText('작업 공간'));
  add('tools', 'grid', uiText('전체 도구'), directory().length);
  add('favorites', 'star', uiText('즐겨찾기'), 0);
  add('recent', 'history', uiText('최근 사용'), 0);
  for (const { id, icon: glyph, title } of MENU) add('tools/' + id, glyph, title);
  document.querySelector('.language-picker').prepend(icon('globe'));
  document.getElementById('about').prepend(icon('info'));
  panel.querySelector('.rail-head').append(h('button', {
    type: 'button', class: 'rail-close', 'aria-label': english ? localize('Close sidebar') : '사이드바 닫기',
    onclick: () => panel.close(),
  }, icon('close')));
  toggle.append(icon('sidebar'));
  function reveal() {
    if (panel.open) nav.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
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
    else { collapsed = !collapsed; layout(); toggle.focus(); reveal(); }
  };
  compact.addEventListener('change', () => { layout(); reveal(); });
  panel.addEventListener('close', sync);
  panel.addEventListener('click', event => {
    if (compact.matches && (event.target.closest('a') || event.clientX >= panel.getBoundingClientRect().right)) panel.close();
  });
  layout();

  return {
    count(id, value) {
      const badge = links.get(id).link.querySelector('small');
      badge.hidden = !value;
      badge.textContent = value;
    },
    /** Marks the open page. A tool shows the way back to its group, or `back` when it came with files. */
    select(id, tool, back) {
      if (compact.matches) panel.close();
      for (const [key, { link }] of links) {
        if (key === id) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      }
      reveal();
      const { title } = links.get(id);
      const heading = document.getElementById('view-name');
      if (tool) fill(heading, back, h('a', { href: '#/' + id, title: uiText`‘${title}’의 다른 도구` }, icon('arrowL'), h('span', null, title)));
      else heading.textContent = title;
      return title;
    },
  };
}
