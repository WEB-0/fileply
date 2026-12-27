import { english, uiText } from '../lang.js';
import { fill, h } from '../core/dom.js';

// Keep the page boxes for scrolling, but retain only the nearby bitmaps.
// Only one render runs at a time, including when the SVG fallback is decoding.
export function previews(hw, list, render) {
  const pending = new Set();
  let busy = false, frame = 0, closed = false;
  function discard(cell) {
    pending.delete(cell);
    const slot = cell.firstElementChild;
    const canvas = slot.querySelector('canvas');
    if (canvas) canvas.width = canvas.height = 0;
    fill(slot);
  }
  function schedule() {
    if (!closed && !busy && !frame && pending.size) frame = requestAnimationFrame(paint);
  }
  async function paint() {
    frame = 0;
    const cell = pending.values().next().value;
    if (!cell || closed) return;
    busy = true;
    try {
      const i = Number(cell.dataset.i);
      const { w, h } = hw.sizes[i];
      const width = Math.max(1,cell.clientWidth) * Math.min(devicePixelRatio || 1,2);
      const scale = Math.min(width/w, 1500/Math.max(w,h), Math.sqrt(1350000/(w*h)));
      const canvas = await render(hw,i,96*scale);
      if (closed || !pending.has(cell) || !cell.isConnected) canvas.width = canvas.height = 0;
      else {
        canvas.role = 'img';
        canvas.setAttribute('aria-label',uiText`${i+1}쪽`);
        canvas.style.cssText = 'display:block;width:100%;height:100%';
        fill(cell.firstElementChild, canvas);
      }
    } catch {
      if (!closed && pending.has(cell)) cell.firstElementChild.textContent =
        english ? 'Preview unavailable' : '미리 보기를 표시할 수 없어요.';
    } finally {
      pending.delete(cell);
      busy = false;
      schedule();
    }
  }
  const observer = new IntersectionObserver(entries => {
    if (closed) return;
    for (const {target,isIntersecting} of entries) {
      if (!isIntersecting) discard(target);
      else if (!target.firstElementChild.childElementCount) pending.add(target);
    }
    schedule();
  }, {root:list, rootMargin:'240px 0px'});
  for (const cell of list.children) observer.observe(cell);
  return () => {
    closed = true;
    cancelAnimationFrame(frame);
    observer.disconnect();
    pending.clear();
    for (const canvas of list.querySelectorAll('canvas')) {
      canvas.width = canvas.height = 0;
      canvas.remove();
    }
  };
}
