import { groupRows, joinItems } from './_cv-text.js';

// Only use painted vector rules. Incomplete grids fall back to whitespace.
async function rules(page) {
  const { OPS: O, Util } = window.pdfjsLib;
  const { fnArray, argsArray } = await page.getOperatorList();
  const stack = [],
    lines = [];
  let matrix = page.getViewport({ scale: 1 }).transform,
    path = [],
    pen,
    start;
  const paint = new Set([
    O.stroke,
    O.closeStroke,
    O.fillStroke,
    O.eoFillStroke,
    O.closeFillStroke,
    O.closeEOFillStroke,
  ]);
  const point = (x, y) => Util.applyTransform([x, y], matrix);
  function edge(a, b) {
    if (!a || !b) return;
    const axis = Math.abs(a[0] - b[0]) < 0.3 ? 0 : Math.abs(a[1] - b[1]) < 0.3 ? 1 : -1;
    if (axis < 0 || Math.abs(a[1 - axis] - b[1 - axis]) < 6) return;
    path.push({
      axis,
      pos: a[axis],
      min: Math.min(a[1 - axis], b[1 - axis]),
      max: Math.max(a[1 - axis], b[1 - axis]),
    });
  }
  for (let i = 0; i < fnArray.length; i++) {
    const op = fnArray[i],
      a = argsArray[i];
    if (op === O.save) stack.push(matrix);
    if (op === O.restore) matrix = stack.pop() || matrix;
    if (op === O.transform) matrix = Util.transform(matrix, a);
    if (op === O.paintFormXObjectBegin) {
      stack.push(matrix);
      if (a[0]) matrix = Util.transform(matrix, a[0]);
    }
    if (op === O.paintFormXObjectEnd) matrix = stack.pop() || matrix;
    if (op === O.constructPath) {
      const [ops, coords] = a;
      let j = 0;
      const next = () => point(coords[j++], coords[j++]);
      for (const cmd of ops) {
        if (cmd === O.moveTo) start = pen = next();
        else if (cmd === O.lineTo) {
          const q = next();
          edge(pen, q);
          pen = q;
        } else if (cmd === O.rectangle) {
          const [x, y, w, h] = coords.slice(j, j + 4);
          j += 4;
          const corners = [point(x, y), point(x + w, y), point(x + w, y + h), point(x, y + h)];
          for (let k = 0; k < 4; k++) edge(corners[k], corners[(k + 1) % 4]);
          start = pen = corners[0];
        } else if (cmd === O.closePath) {
          edge(pen, start);
          pen = start;
        } else {
          j += cmd === O.curveTo ? 4 : 2;
          pen = next();
        }
        if (path.length + lines.length > 5000) return [];
      }
    }
    if (paint.has(op) || op === O.fill || op === O.eoFill || op === O.endPath) {
      if (
        paint.has(op) ||
        (op !== O.endPath &&
          path.length === 2 &&
          path[0].axis === path[1].axis &&
          Math.abs(path[0].pos - path[1].pos) < 2)
      )
        lines.push(...path);
      path = [];
      start = pen = null;
    }
  }
  return lines;
}

// Join segments that touch or cross. Each connected set describes one
// candidate table. A broken grid must not consume text belonging to another.
function groups(lines) {
  const parent = lines.map((_, i) => i);
  function root(i) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  const boxes = lines.map((l) =>
    l.axis === 0 ? [l.pos, l.min, l.pos, l.max] : [l.min, l.pos, l.max, l.pos],
  );
  for (let i = 0; i < boxes.length; i++) {
    const [x, y, right, bottom] = boxes[i];
    for (let j = 0; j < i; j++) {
      const b = boxes[j];
      if (b[0] <= right + 2 && b[2] >= x - 2 && b[1] <= bottom + 2 && b[3] >= y - 2)
        parent[root(j)] = root(i);
    }
  }
  const sets = new Map();
  for (const [i, l] of lines.entries()) {
    const key = root(i);
    if (!sets.has(key)) sets.set(key, []);
    sets.get(key).push(l);
  }
  return [...sets.values()].filter(
    (g) => g.length >= 5 && g.some((l) => l.axis === 0) && g.some((l) => l.axis === 1),
  );
}

export async function ruledGrid(page, items, toValue, detected) {
  if (!items.length) return null;
  const lines = detected ?? (await rules(page));
  if (!lines.length || lines.length > 5000) return null;
  const candidates = groups(lines);
  if (candidates.length > 80) return null;
  const spans = candidates
    .map((segments) => {
      const xs = segments.filter((l) => l.axis === 0).map((l) => l.pos);
      const ys = segments.filter((l) => l.axis === 1).map((l) => l.pos);
      return {
        segments,
        x: Math.min(...xs),
        right: Math.max(...xs),
        y: Math.min(...ys),
        bottom: Math.max(...ys),
      };
    })
    .sort((a, b) => a.y - b.y || a.x - b.x);
  if (spans.length === 1) return parseGrid(spans[0].segments, items, toValue);
  const unused = new Set(items),
    blocks = [];
  for (const { segments, x, right, y, bottom } of spans) {
    const inside = [...unused].filter((it) => {
      const cx = (it.x + it.x1) / 2,
        cy = it.y - it.size * 0.35;
      return cx >= x && cx < right && cy >= y && cy < bottom;
    });
    const table = parseGrid(segments, inside, toValue);
    if (!table) continue;
    blocks.push({ y, ...table });
    for (const it of inside) unused.delete(it);
  }
  if (!blocks.length) return null;
  for (const row of groupRows([...unused]))
    blocks.push({ y: row.y, grid: [[joinItems(row.items)]], merges: [] });
  const grid = [],
    merges = [];
  for (const block of blocks.sort((a, b) => a.y - b.y)) {
    for (const { s, e } of block.merges)
      merges.push({ s: { r: s.r + grid.length, c: s.c }, e: { r: e.r + grid.length, c: e.c } });
    for (const row of block.grid) grid.push(row);
  }
  const width = Math.max(...grid.map((row) => row.length));
  for (const row of grid) while (row.length < width) row.push(null);
  return { grid, merges };
}

function parseGrid(lines, items, toValue) {
  if (!items.length || items.some((i) => i.angled)) return null;
  function clusters(axis) {
    const list = [];
    for (const l of lines.filter((l) => l.axis === axis).sort((a, b) => a.pos - b.pos)) {
      if (!list.length || l.pos - list.at(-1).pos > 2) list.push({ pos: l.pos, edges: [] });
      list.at(-1).edges.push(l);
    }
    return list;
  }
  const x = clusters(0),
    y = clusters(1),
    w = x.length - 1,
    h = y.length - 1;
  if (w < 1 || h < 1 || w > 128 || h > 1000 || w * h > 12000) return null;
  const full = (line, axis, i) =>
    line.edges.some((e) => e.min <= axis[i].pos + 2 && e.max >= axis[i + 1].pos - 2);
  const v = (r, c) => full(x[c], y, r),
    u = (r, c) => full(y[r], x, c);
  const grid = Array.from({ length: h }, () => Array(w).fill(null));
  const owners = new Int32Array(w * h).fill(-1),
    merges = [],
    buckets = new Map();
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      const id = r * w + c;
      if (owners[id] !== -1) continue;
      let right = c + 1,
        below = r + 1;
      while (right < w && !v(r, right)) right++;
      while (below < h && !u(below, c)) below++;
      for (let a = r; a < below; a++)
        for (let b = c; b < right; b++) {
          if (
            owners[a * w + b] !== -1 ||
            v(a, b) !== (b === c) ||
            u(a, b) !== (a === r) ||
            (b === right - 1 && !v(a, right)) ||
            (a === below - 1 && !u(below, b))
          )
            return null;
          owners[a * w + b] = id;
        }
      if (right > c + 1 || below > r + 1) merges.push({ s: { r, c }, e: { r: below - 1, c: right - 1 } });
    }
  const find = (a, p) => a.findIndex((l) => l.pos > p) - 1;
  const before = [],
    after = [];
  for (const item of items) {
    const middle = item.y - item.size * 0.35;
    if (middle < y[0].pos) {
      before.push(item);
      continue;
    }
    if (middle > y.at(-1).pos) {
      after.push(item);
      continue;
    }
    const c = find(x, (item.x + item.x1) / 2),
      r = find(y, item.y - item.size * 0.35);
    if (r < 0 || c < 0) return null;
    const id = owners[r * w + c];
    if (!buckets.has(id)) buckets.set(id, []);
    buckets.get(id).push(item);
  }
  for (const [id, group] of buckets)
    grid[Math.floor(id / w)][id % w] = toValue(
      groupRows(group)
        .map((row) => joinItems(row.items))
        .join('\n'),
    );
  if (!buckets.size) return null;
  // Keep captions and page numbers outside the grid. Align accompanying
  // labels to the nearest column without introducing extra table merges.
  function margins(list) {
    return groupRows(list).map((row) => {
      const cells = Array.from({ length: w }, () => []);
      for (const item of row.items) {
        const col = item.x >= x.at(-1).pos ? w - 1 : Math.max(0, find(x, item.x + 0.5));
        cells[col].push(item);
      }
      return cells.map((group) => (group.length ? toValue(joinItems(group)) : null));
    });
  }
  const top = margins(before);
  for (const m of merges) {
    m.s.r += top.length;
    m.e.r += top.length;
  }
  return {
    grid: [...top, ...grid, ...margins(after)],
    merges,
    xs: x.map((k) => k.pos),
    ys: y.map((k) => k.pos),
  };
}

// A native slide table replaces only regular grids. Merges and complex
// backgrounds retain their original rules and individual text boxes.
export async function slideGrids(page, items) {
  if (!items.length) return [];
  const lines = await rules(page);
  if (lines.length > 2500) return [];
  const out = [];
  for (const set of groups(lines).slice(0, 40)) {
    const positions = (axis) => set.filter((l) => l.axis === axis).map((l) => l.pos);
    const x = positions(0),
      y = positions(1);
    const left = Math.min(...x),
      top = Math.min(...y),
      right = Math.max(...x),
      bottom = Math.max(...y);
    const members = items.filter(
      (it) => it.x < right && it.x1 > left && it.y >= top && it.y - it.size < bottom,
    );
    if (
      !members.length ||
      members.some((it) => it.angled || it.x < left - 1 || it.x1 > right + 1 || it.y > bottom + 1)
    )
      continue;
    const table = parseGrid(set, members, (s) => s);
    if (
      !table ||
      table.merges.length ||
      table.grid.length < 2 ||
      table.grid.length > 60 ||
      table.grid[0].length < 2 ||
      table.grid[0].length > 24 ||
      table.grid.flat().some((s) => s?.includes('\n'))
    )
      continue;
    if (table.grid.length !== table.ys.length - 1) continue;
    out.push({ ...table, members });
  }
  return out;
}
