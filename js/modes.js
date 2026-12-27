import { h } from './core/dom.js';
import { groupFor } from './groups.js';

// Editors with their own controls expose shortcuts only before a file is opened.
// Other modes may explicitly offer their live input list to siblings.
export function modeNav(tool, ctx) {
  const family = groupFor(tool.id);
  if (!family) return null;
  const nav = h('nav', { class: 'tool-modes', 'aria-label': family.title });
  for (const { id, label } of family.items) {
    const current = id === tool.id;
    nav.append(h('a', { href: '#/' + id, 'aria-current': current ? 'page' : null,
      onclick(event) {
        if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.button) return;
        event.preventDefault();
        if (!current && ctx.active) ctx.go(id, ctx.modeFiles?.());
      } }, label));
  }
  ctx.shareInputs = read => {
    ctx.modeFiles = () => [...read()];
    nav.classList.add('live');
  };
  return nav;
}
