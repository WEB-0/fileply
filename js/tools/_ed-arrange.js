import { r2 } from './_ed-geom.js';

// 좌표와 맞춤 허용 거리는 확대율과 무관한 PDF 쪽 좌표(pt)다.
export function bounds(list) {
  if (!list.length) return { x: 0, y: 0, w: 0, h: 0 };
  let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity;
  for (const o of list) {
    x = Math.min(x, o.x);
    y = Math.min(y, o.y);
    right = Math.max(right, o.x + o.w);
    bottom = Math.max(bottom, o.y + o.h);
  }
  return { x, y, w: right - x, h: bottom - y };
}

export function intersects(o, box) {
  return o.x <= Math.max(box.x, box.x + box.w) && o.x + o.w >= Math.min(box.x, box.x + box.w)
    && o.y <= Math.max(box.y, box.y + box.h) && o.y + o.h >= Math.min(box.y, box.y + box.h);
}

// 드래그 중에는 시작 시점의 복사본을, 정렬할 때는 개체 자체를 original로 쓴다.
export function translate(o, original, dx, dy) {
  o.x = original.x + dx;
  o.y = original.y + dy;
  if (original.pts) o.pts = original.pts.map((v, i) => r2(v + (i % 2 ? dy : dx)));
  if ('x1' in original) {
    o.x1 = original.x1 + dx;
    o.x2 = original.x2 + dx;
    o.y1 = original.y1 + dy;
    o.y2 = original.y2 + dy;
  }
}

export function arrange(list, action, { W, H }) {
  if (!list.length) return false;
  const horizontal = ['left', 'center', 'right', 'spaceX'].includes(action);
  const pos = horizontal ? 'x' : 'y', span = horizontal ? 'w' : 'h';
  let changed = false;
  function place(o, start) {
    const delta = start - o[pos];
    // 같은 정렬을 다시 눌렀을 때 부동소수점 오차가 실행 기록을 만들지 않게 한다.
    if (Math.abs(delta) < 1e-8) return;
    translate(o, o, horizontal ? delta : 0, horizontal ? 0 : delta);
    changed = true;
  }
  if (action === 'spaceX' || action === 'spaceY') {
    if (list.length < 3) return false;
    // 양 끝은 고정하고 실제 개체 너비/높이를 제외한 여백을 균등하게 나눈다.
    const sorted = [...list].sort((a, b) => a[pos] - b[pos]);
    const first = sorted[0], last = sorted[sorted.length - 1];
    const occupied = sorted.reduce((sum, o) => sum + o[span], 0);
    const gap = (last[pos] + last[span] - first[pos] - occupied) / (sorted.length - 1);
    let start = first[pos] + first[span] + gap;
    for (let i = 1; i < sorted.length - 1; i++) {
      place(sorted[i], start);
      start += sorted[i][span] + gap;
    }
  } else {
    const ratio = { left: 0, center: 0.5, right: 1, top: 0, middle: 0.5, bottom: 1 }[action];
    if (typeof ratio !== 'number') return false;
    const box = list.length === 1 ? { x: 0, y: 0, w: W, h: H } : bounds(list);
    for (const o of list) place(o, box[pos] + (box[span] - o[span]) * ratio);
  }
  return changed;
}

// 목록 마지막이 맨 앞에 그려진다. 여러 개를 함께 옮겨도 서로의 순서는 유지한다.
export function reorder(list, ids, action) {
  const selected = o => ids.has(o.id);
  if (action === 'front' || action === 'back') {
    const picked = [], rest = [];
    for (const o of list) (selected(o) ? picked : rest).push(o);
    const next = action === 'front' ? rest.concat(picked) : picked.concat(rest);
    if (next.every((o, i) => o === list[i])) return false;
    next.forEach((o, i) => { list[i] = o; });
    return true;
  }
  if (action !== 'forward' && action !== 'backward') return false;
  const step = action === 'forward' ? 1 : -1;
  let changed = false;
  for (let i = step > 0 ? list.length - 2 : 1; i >= 0 && i < list.length; i -= step) {
    if (selected(list[i]) && !selected(list[i + step])) {
      [list[i], list[i + step]] = [list[i + step], list[i]];
      changed = true;
    }
  }
  return changed;
}

function snapAxis(start, length, pageLength, tolerance) {
  let guide = null, offset = 0;
  function check(point, target) {
    const delta = target - point;
    if (Math.abs(delta) <= tolerance && (guide === null || Math.abs(delta) < Math.abs(offset))) {
      guide = target;
      offset = delta;
    }
  }
  const center = start + length / 2, end = start + length;
  check(center, pageLength / 2);
  check(start, 0);
  check(end, pageLength);
  return {
    consider(p, size) {
      check(center, p + size / 2);
      check(start, p);
      check(end, p + size);
      check(start, p + size);
      check(end, p);
    },
    result: () => ({ guide, offset }),
  };
}

export function snapMove(originals, others, { W, H }, dx, dy, tolerance) {
  if (!originals.length || tolerance < 0) return { dx, dy, x: null, y: null };
  const box = bounds(originals);
  const horizontal = snapAxis(box.x + dx, box.w, W, tolerance);
  const vertical = snapAxis(box.y + dy, box.h, H, tolerance);
  for (const o of others) {
    if (o.hidden) continue;
    horizontal.consider(o.x, o.w);
    vertical.consider(o.y, o.h);
  }
  const x = horizontal.result(), y = vertical.result();
  return { dx: dx + x.offset, dy: dy + y.offset, x: x.guide, y: y.guide };
}
