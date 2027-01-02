import { uiText } from '../lang.js';
// 편집기·가리기 공통: 쪽 썸네일 줄
import { h } from '../core/dom.js';
import { renderPage } from '../core/pdf.js';
import { queue } from '../core/ui.js';

/**
 * thumbStrip(doc, { onPick(n), overlay(n, pt), turnOf(n) }) → { el, setCurrent(n), setBadge(n, 글자|'', 주의), redraw(n), destroy() }
 * 보이는 썸네일만 차례로 그립니다. turnOf 는 쪽을 시계 방향으로 더 돌려 보여 줄 각도입니다.
 */
export function thumbStrip(doc, { onPick, overlay, turnOf = () => 0 }) {
  let alive = true;
  const el = h('div', { class: 'ed-thumbs' });
  const items = [];
  const rendered = new Map();
  function paint(n, canvas) {
    const img = items[n-1].querySelector('.ed-th-img');
    rendered.set(n,canvas);
    img.replaceChildren(canvas);
    updateObjects(n);
  }
  function updateObjects(n) {
    if (!overlay) return;
    const canvas = rendered.get(n);
    if (!canvas) return;
    const img = canvas.parentElement;
    img.querySelector('svg')?.remove();
    const art = overlay(n,canvas._pt);
    if (art) img.append(art);
  }
  const shown = new Set();
  const draw = n => queue(async () => {
    if (!alive || rendered.has(n)) return;
    try {
      const turn = turnOf(n), c = await renderPage(doc, n, { width: 150, turn });
      if (alive && !rendered.has(n) && turn === turnOf(n)) paint(n,c);
    } catch { /* 썸네일은 없어도 됩니다 */ }
  });
  const io = new IntersectionObserver(entries => {
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      io.unobserve(en.target);
      const n = +en.target.dataset.n;
      shown.add(n);
      draw(n);
    }
  }, { root: null, rootMargin: '200px' });
  for (let n = 1; n <= doc.numPages; n++) {
    const b = h('button', { class: 'ed-th', type: 'button', dataset: { n }, 'aria-label': uiText`${n}쪽`, onclick: () => onPick(n) },
      h('span', { class: 'ed-th-img' }), h('span', { class: 'ed-th-no' }, n), h('span', { class: 'ed-th-badge', hidden: true }));
    items.push(b);
    io.observe(b);
  }
  el.append(...items);
  return {
    el,
    // Reuse the already rendered page. Retain only a thumbnail-sized bitmap.
    setPreview(n, original) {
      if (!alive || !original.width) return;
      const c = document.createElement('canvas');
      c.width = 150; c.height = Math.min(1200,Math.max(1,Math.round(150*original.height/original.width)));
      c._pt = original._pt;
      c.getContext('2d').drawImage(original,0,0,c.width,c.height);
      paint(n,c);
    },
    /** 돌린 쪽을 다시 그립니다. */
    redraw(n) {
      rendered.delete(n);
      if (shown.has(n)) draw(n);
    },
    refreshObjects(page) {
      if (page) updateObjects(page);
      else for (const n of rendered.keys()) updateObjects(n);
    },
    setCurrent(n) {
      items.forEach((b, i) => b.classList.toggle('on', i === n - 1));
      const b = items[n - 1];
      if (!b) return;
      // 줄 안에서만 움직이게(화면 전체가 튀지 않도록)
      const r = b.getBoundingClientRect(), R = el.getBoundingClientRect();
      if (r.top < R.top || r.bottom > R.bottom) el.scrollTop += r.top - R.top - 20;
      if (r.left < R.left || r.right > R.right) el.scrollLeft += r.left - R.left - 20;
    },
    setBadge(n, text, warn = false) {
      const s = items[n - 1] && items[n - 1].querySelector('.ed-th-badge');
      if (!s) return;
      s.hidden = !text && text !== 0;
      s.textContent = text === true ? '' : text;
      s.classList.toggle('dot', text === true);
      s.classList.toggle('warn', warn);
    },
    destroy() { alive = false; io.disconnect(); rendered.clear(); },
  };
}
