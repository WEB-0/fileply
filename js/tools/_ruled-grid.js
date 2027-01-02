import { findSeparators, groupRows, joinItems, median, sideOf } from './_cv-text.js';

// Only use painted vector rules. Incomplete grids fall back to whitespace.
async function rules(page, rotation = page.rotate) {
  const { OPS: O, Util } = window.pdfjsLib;
  const { fnArray, argsArray } = await page.getOperatorList();
  const stack = [],
    lines = [];
  let matrix = page.getViewport({ scale: 1, rotation }).transform,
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
export function connected(lines) {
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
  return [...sets.values()];
}
const hasBoth = (set) => set.some((l) => l.axis === 0) && set.some((l) => l.axis === 1);
const groups = (lines) => connected(lines).filter((set) => set.length >= 5 && hasBoth(set));

/**
 * The lines without those below words, or none if there is no table: no grid, and no rows that are all as long. A frame is none.
 */
export function tableLines(lines) {
  const placesLike = (l) => lines.filter((other) => other.axis === 1 && Math.abs(other.min - l.min) < 4 && Math.abs(other.max - l.max) < 4).map(({ pos }) => Math.round(pos / 6));
  const inRows = lines.filter((l) => l.axis === 1 && new Set(placesLike(l)).size > 2);
  return inRows.length || groups(lines).length ? connected(lines).flatMap((set) => set.length > 1 ? set : set.filter((l) => inRows.includes(l))) : [];
}

/** Where a place is after its page was turned clockwise. `width` and `height` are those of the page before. */
export const turned = ([x, y], turn, width, height) => (turn === 90 ? [height - y, x] : turn === 180 ? [width - x, height - y] : turn === 270 ? [y, width - x] : [x, y]);

/** The same for a line of a table. */
export function turnedRule({ axis, pos, min, max }, turn, width, height) {
  const [a, b] = [min, max].map((end) => turned(axis ? [end, pos] : [pos, end], turn, width, height)), to = turn % 180 ? 1 - axis : axis;
  return { axis: to, pos: a[to], min: Math.min(a[1 - to], b[1 - to]), max: Math.max(a[1 - to], b[1 - to]) };
}

/** Many tables have no lines at their sides. The others end where those would be. */
function withSides(set) {
  const across = set.filter((l) => l.axis === 1),
    xs = set.filter((l) => l.axis === 0).map((l) => l.pos);
  const sides = [];
  for (const [end, pick] of [['min', Math.min], ['max', Math.max]]) {
    const pos = pick(...across.map((l) => l[end]));
    const ends = across.filter((l) => Math.abs(l[end] - pos) < 3).map((l) => l.pos);
    const min = Math.min(...ends),
      max = Math.max(...ends);
    if (Math.abs(pos - pick(...xs)) > 6 && max - min > 6) sides.push({ axis: 0, pos, min, max, open: true });
  }
  return [...set, ...sides];
}

/** The places of the lines of one direction → [{ pos, edges }], in order. */
function placesOf(lines, axis) {
  const list = [];
  for (const l of lines.filter((l) => l.axis === axis).sort((a, b) => a.pos - b.pos)) {
    if (!list.length || l.pos - list.at(-1).pos > 2) list.push({ pos: l.pos, edges: [] });
    list.at(-1).edges.push(l);
  }
  return list;
}

/** How much of the way from one place to another a line covers. */
function coverOf(edges, from, to) {
  let end = from,
    sum = 0;
  for (const { min, max } of [...edges].sort((a, b) => a.min - b.min)) {
    sum += Math.max(0, Math.min(max, to) - Math.max(min, end));
    end = Math.max(end, max);
  }
  return sum / (to - from);
}

/** A line of a scan can have a gap, or end before the next one. It counts from line to line where most of it is there. */
function closeGaps(set) {
  const places = [placesOf(set, 0), placesOf(set, 1)];
  return places.flatMap((list, axis) =>
    list.flatMap(({ pos, edges }) => {
      const ends = places[1 - axis].map((place) => place.pos),
        out = [];
      for (let i = 1; i < ends.length; i++) {
        if (coverOf(edges, ends[i - 1], ends[i]) < 0.6) continue;
        if (out.at(-1)?.max === ends[i - 1]) out.at(-1).max = ends[i];
        else out.push({ axis, pos, min: ends[i - 1], max: ends[i], open: edges.every((edge) => edge.open) });
      }
      return out;
    }),
  );
}

const middle = (it) => it.y - it.size * 0.35;
/** Cells of one row can have different numbers of lines. Then their lines stand less than a line apart. */
function overlapping(rows) {
  const groups = [];
  for (const row of rows) {
    const last = groups.at(-1);
    if (last && row.y - last.at(-1).y < row.size * 0.95) last.push(row);
    else groups.push([row]);
  }
  return groups;
}
function columnsOf(rows) {
  const joined = overlapping(rows).map((group) => {
    const items = group.flatMap((row) => row.items).sort((a, b) => a.x - b.x);
    return { items, x0: items[0].x, x1: Math.max(...items.map((it) => it.x1)) };
  });
  return findSeparators(joined, median(joined.flatMap(({ items }) => items.map((it) => it.size))) * 0.66);
}
/** Text without a wide gap: a single cell, or text that is no part of a table. */
const isPlain = (row) => row.items.every((it, i) => !i || it.x - row.items[i - 1].x1 < Math.min(it.size, row.items[i - 1].size));
const isFar = (row, other) => other && Math.abs(row.y - other.y) > Math.max(row.size, other.size) * 2.2;
/** Whether text goes through a border, in one piece or letter by letter. */
const crosses = (row, x) => {
  const next = row.items.findIndex((it) => (it.x + it.x1) / 2 > x);
  const [a, b] = [row.items.at(next < 0 ? -1 : next - 1), row.items[next]];
  if (next <= 0) return (b ?? a).x < x - 1 && (b ?? a).x1 > x + 1;
  return a.x1 > x + 1 || b.x < x - 1 || b.x - a.x1 < Math.min(a.size, b.size) * 0.45;
};
const cellsOf = (row, edges) =>
  edges.slice(1).map((end, c) => row.items.filter((it) => (it.x + it.x1) / 2 > edges[c] && (it.x + it.x1) / 2 <= end));

/** The last row above a line can be the heading of the next table. It stands further away than the next line of a cell. */
const headingOf = (rows) => {
  const [above, last] = rows.slice(-2);
  return last && isPlain(last) && last.y - above.y > last.size * 1.75 ? last : null;
};
/** Whether the rows above and below have each of their columns at the same place. */
function isInLine(above, below, columns) {
  const edges = [-Infinity, ...columns, Infinity];
  const [a, b] = [above, below].map((rows) => {
    const cells = rows.filter((row) => !isPlain(row)).map((row) => cellsOf(row, edges));
    return edges.slice(1).map((_, c) => cells.flatMap(({ [c]: cell }) => (cell.length ? [{ x0: cell[0].x, x1: cell.at(-1).x1 }] : [])));
  });
  return a.every((cells, c) => !cells.length || !b[c].length || !sideOf(cells) || !sideOf(b[c]) || sideOf([...cells, ...b[c]]));
}

/**
 * Lines of one width can belong to several tables. Each table is a run of bands that share their columns.
 * Text between two tables goes through the borders of those columns and stands apart from other text.
 */
function tableRuns(bands) {
  const runs = [];
  let run,
    columns = [];
  bands.forEach((band, i) => {
    if (band.every(isPlain)) return;
    const own = columnsOf(band);
    const isBetween = band.some((row, k) => isPlain(row) && (isFar(row, band[k - 1]) || isFar(row, band[k + 1])) &&
      [...columns, ...own].some((x) => crosses(row, x)));
    const above = run && !isBetween ? bands.slice(run.from, run.to + 1).flat() : [],
      shared = above.length ? columnsOf([...above, ...band]) : [];
    // A single cell can also divide two tables, so the columns above and below it must be the same.
    const heading = above.length && i === run.to + 1 ? headingOf(bands[i - 1]) : null;
    const goesOn = heading || i > run?.to + 1
      ? shared.length === columns.length && own.length === columns.length && isInLine(above, band, shared) : shared.length > 0;
    if (isBetween) run = null;
    else if (run && goesOn) run.to = i;
    else {
      if (heading) run.heading = heading;
      runs.push((run = { from: i, to: i, isNext: !!heading }));
    }
    columns = !run ? [] : run.from === i ? own : shared;
  });
  return runs;
}

/** Rows next to the first or last line that have the same columns. Many tables have no line around them. */
function rowsBeyond(rows, line, edges, isBelow) {
  const found = [],
    groups = overlapping(rows);
  let end = line,
    reach = 1.3;
  for (const group of isBelow ? groups : groups.reverse()) {
    const tops = group.map((row) => row.y - row.size * 0.85),
      bottoms = group.map((row) => row.y + row.size * 0.15);
    const gap = isBelow ? Math.min(...tops) - end : end - Math.max(...bottoms);
    const columns = new Set(group.flatMap((row) => cellsOf(row, edges).flatMap((cell, c) => (cell.length ? c : []))));
    if (gap > group[0].size * reach || columns.size < 2 || group.some((row) => edges.slice(1, -1).some((x) => crosses(row, x)))) break;
    found.push(...group);
    end = isBelow ? Math.max(...bottoms) : Math.min(...tops);
    reach = 0.8;
  }
  return found.length && { rows: found.sort((a, b) => a.y - b.y), end: end + (isBelow ? 2 : -2) };
}

/**
 * Rows of text between two lines. One row of a table can hold several of them. They belong together
 * as long as every column goes on where its line above was full.
 */
function splitRows(rows, edges) {
  const out = [];
  let above = []; // the last line in each column
  for (const group of overlapping(rows)) {
    const lines = group.map((row) => cellsOf(row, edges)),
      columns = edges.slice(1).map((_, c) => lines.flatMap((cells) => (cells[c].length ? [cells[c]] : [])));
    const { size } = group[0],
      last = out.at(-1)?.at(-1),
      filled = columns.filter((cell) => cell.length).length;
    const width = (cell) => cell.at(-1).x1 - cell[0].x,
      isLong = (cell) => cell && width(cell) > size * 8;
    // In a wrapped cell the line above is full, so the next word had no room in it.
    const hasRoom = ([cell], c) => {
      if (!cell || !above[c]) return false;
      const word = cell.findIndex((it, i) => i && it.x - cell[i - 1].x1 > it.size * 0.15);
      const first = width(cell.slice(0, word < 0 ? cell.length : word)),
        next = filled > 1 && !isLong(above[c]) ? Math.min(first, size * 1.3) : first;
      return edges[c + 1] - edges[c] - width(above[c]) > next + size * 1.2;
    };
    // All columns seldom go on together, unless they hold long texts.
    const isFull = filled > 2 && columns.every((cell, c) => cell.length && above[c]) && above.filter(isLong).length < 2;
    const starts = isFull || group[0].y - last?.y > size * 1.75 || columns.some(hasRoom);
    if (!out.length || starts) {
      out.push([]);
      above = [];
    }
    out.at(-1).push(...group);
    columns.forEach((cell, c) => { if (cell.length) above[c] = cell.at(-1); });
  }
  return out;
}

/** Tables that have lines between their rows alone. White gaps through all rows are the borders of their columns. */
function rowTables(lines, items) {
  const spans = [];
  for (const line of lines.sort((a, b) => a.pos - b.pos)) {
    const same = spans.find((l) => line.pos - l.pos < 2 && line.min - l.max < 3 && l.min - line.max < 3);
    if (same) Object.assign(same, { min: Math.min(same.min, line.min), max: Math.max(same.max, line.max) });
    else spans.push({ ...line });
  }
  const sets = [];
  for (const line of spans) {
    const set = sets.find((s) => Math.abs(s[0].min - line.min) < 4 && Math.abs(s[0].max - line.max) < 4);
    if (set) set.push(line);
    else sets.push([line]);
  }
  return sets.flatMap((set) => {
    const [{ min, max }] = set,
      text = items.filter((it) => !it.angled && (it.x + it.x1) / 2 > min && (it.x + it.x1) / 2 < max);
    const between = (top, bottom) => groupRows(text.filter((it) => middle(it) > top && middle(it) < bottom));
    // The text above the first line, between two lines each, and below the last line.
    const bands = [-Infinity, ...set.map((line) => line.pos)].map((top, i) => between(top, set[i]?.pos ?? Infinity));
    return tableRuns(bands.slice(1, -1)).flatMap(({ from, to, heading, isNext }) => {
      const own = bands.slice(from + 1, to + 2),
        rules = set.slice(from, to + 2);
      if (heading) {
        // The line below the heading begins the next table, so this one ends above the heading.
        own.push(own.pop().filter((row) => row !== heading));
        rules.pop();
        rules.push({ axis: 1, pos: Math.max(...own.at(-1).map((row) => row.y + row.size * 0.15)) + 2, min, max, open: true });
      }
      // A heading can stand above several columns, so look for the gaps below it.
      const below = own.slice(1).flat(),
        inner = columnsOf(below.length > 1 ? below : own.flat()),
        edges = [min, ...inner, max];
      const head = rowsBeyond(bands[from], rules[0].pos, edges, false),
        foot = heading ? null : rowsBeyond(bands[to + 2], rules.at(-1).pos, edges, true);
      for (const [more, add] of [[head, 'unshift'], [foot, 'push']]) if (more) {
        own[add](more.rows);
        rules[add]({ axis: 1, pos: more.end, min, max, open: true });
      }
      const added = [min, max].map((pos) => ({ axis: 0, pos, min: rules[0].pos, max: rules.at(-1).pos, open: true }));
      let filled = 0;
      own.forEach((band, i) => {
        let top = rules[i].pos;
        const parts = splitRows(band, edges);
        parts.forEach((part, k) => {
          const next = parts[k + 1]?.[0];
          const bottom = next ? (part.at(-1).y + next.y - next.size * 0.7) / 2 : rules[i + 1].pos;
          if (next) added.push({ axis: 1, pos: bottom, min, max, open: true });
          const free = inner.filter((x) => !part.some((row) => crosses(row, x)));
          for (const pos of free) added.push({ axis: 0, pos, min: top, max: bottom, open: true });
          if (new Set(part.flatMap((row) => row.items.map((it) => free.filter((x) => x < (it.x + it.x1) / 2).length))).size > 1) filled++;
          top = bottom;
        });
      });
      // One row is enough in a list of tables with headings between them.
      return filled > (isNext ? 0 : 1) ? [[...rules, ...added]] : [];
    });
  });
}

/** The lines of each table, with those that the page leaves out. */
function tableSets(lines, items, isScan) {
  const all = connected(lines),
    whole = all.filter(hasBoth);
  const inside = (l) => whole.some((set) => {
    const ys = set.filter((k) => k.axis === 1).map((k) => k.pos);
    return l.pos > Math.min(...ys) - 2 && l.pos < Math.max(...ys) + 2;
  });
  const loose = all.filter((set) => !hasBoth(set)).flat().filter((l) => l.axis === 1 && !inside(l));
  return [...whole.map(withSides).map((set) => (isScan ? closeGaps(set) : set)), ...rowTables(loose, items)].filter((set) => set.length >= 5);
}

export async function ruledGrid(page, items, toValue, detected, rotation) {
  if (!items.length) return null;
  const lines = detected ?? (await rules(page, rotation));
  if (!lines.length || lines.length > 5000) return null;
  const candidates = tableSets(lines, items, !!detected);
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

const cellText = (group) =>
  groupRows(group)
    .map((row) => joinItems(row.items))
    .join('\n');
function parseGrid(lines, items, toValue, cellOf = (group) => toValue(cellText(group))) {
  if (!items.length || items.some((i) => i.angled)) return null;
  const x = placesOf(lines, 0),
    y = placesOf(lines, 1),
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
  for (const [id, group] of buckets) grid[Math.floor(id / w)][id % w] = cellOf(group);
  if (!buckets.size) return null;
  // Keep captions and page numbers outside the grid. Align accompanying
  // labels to the nearest column without introducing extra table merges.
  function margins(list) {
    return groupRows(list).map((row) => {
      const cells = Array.from({ length: w }, () => []);
      let col = 0;
      for (const [i, item] of row.items.entries()) {
        // Words of one sentence stay together.
        if (!i || item.x - row.items[i - 1].x1 > item.size) col = item.x >= x.at(-1).pos ? w - 1 : Math.max(0, find(x, item.x + 0.5));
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
    // Lines that the page does not draw.
    hidden: [x, y].map((axis) => axis.map((k) => k.edges.every((e) => e.open))),
  };
}

/**
 * Complete ruled tables with the pieces of text in each cell. A table inside a cell of another one
 * is listed in that cell and marked as `inner`.
 */
export async function pageTables(page, items, detected, rotation) {
  if (!items.length) return [];
  const lines = detected ?? (await rules(page, rotation));
  if (!lines.length || lines.length > 5000) return [];
  const at = (set, axis) => set.filter((l) => l.axis === axis).map((l) => l.pos);
  const sets = tableSets(lines, items, !!detected).map((set) => {
    const xs = at(set, 0),
      ys = at(set, 1);
    return { set, x0: Math.min(...xs), x1: Math.max(...xs), y: Math.min(...ys), bottom: Math.max(...ys) };
  });
  if (sets.length > 80) return [];
  const order = new Map(items.map((item, i) => [item, i]));
  const tables = [],
    unused = new Set(items);
  // Inner tables are smaller. They take their text before the one around them.
  for (const { set, ...box } of sets.sort((a, b) => (a.x1 - a.x0) * (a.bottom - a.y) - (b.x1 - b.x0) * (b.bottom - b.y))) {
    const isInside = (x, y) => x >= box.x0 && x < box.x1 && y >= box.y && y < box.bottom;
    const members = [...unused].filter((it) => isInside((it.x + it.x1) / 2, it.y - it.size * 0.35));
    const inner = tables.filter((t) => !t.inner && isInside((t.x0 + t.x1) / 2, (t.y + t.bottom) / 2));
    // A cell can hold nothing but a table, so let that table stand for its text.
    const held = inner.map((table) => ({ table, str: '', x: table.x0, x1: table.x1, y: (table.y + table.bottom) / 2, size: 0 }));
    const grid = parseGrid(set, [...members, ...held], null, (group) => group);
    if (!grid || grid.grid.length * grid.grid[0].length < 2) continue;
    const { xs, ys, merges, hidden } = grid;
    const covered = new Set(),
      ends = new Map();
    for (const { s, e } of merges) {
      ends.set(s.r + ',' + s.c, e);
      for (let r = s.r; r <= e.r; r++) for (let c = s.c; c <= e.c; c++) if (r !== s.r || c !== s.c) covered.add(r + ',' + c);
    }
    const rows = grid.grid.map((row, r) =>
      row.flatMap((group, c) => {
        if (covered.has(r + ',' + c)) return [];
        const end = ends.get(r + ',' + c) ?? { r, c };
        const content = (group ?? []).filter((it) => !it.table).sort((a, b) => order.get(a) - order.get(b));
        return [{ col: c, colSpan: end.c - c + 1, rowSpan: end.r - r + 1, x: xs[c], x1: xs[end.c + 1], y: ys[r], bottom: ys[end.r + 1],
          items: content, tables: (group ?? []).flatMap((it) => it.table ?? []) }];
      }),
    );
    for (const table of inner) table.inner = true;
    for (const it of members) unused.delete(it);
    tables.push({
      ...box, rows, ruled: true, hidden: hidden.flat().includes(true) ? hidden : null, members,
      order: Math.min(...members.map((it) => order.get(it)), ...inner.map((t) => t.order)),
      widths: xs.slice(1).map((x, i) => x - xs[i]),
      heights: ys.slice(1).map((y, i) => y - ys[i]),
    });
  }
  return tables;
}

// Rectangular spans have already been validated in parseGrid. The slide
// renderer also checks the visible background of each complete span.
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
