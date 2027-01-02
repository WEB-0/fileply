// The same place on the other pages of a file. A scanner takes paper in upside down, a little askew or too far to one side, and a
// table that goes on over several pages begins and ends elsewhere on each of them. So a box stays in the cell or the column that it was
// drawn into. Outside of tables, it stays beside what is printed there. What is not sure is said, because a name could be left open.
import { scaleCanvas } from '../core/image.js';
import { connected, turned, turnedRule } from './_ruled-grid.js';
import { densityOf, withoutRules } from './_scan-table.js';

// All lengths are in points.
const NEAR = 3;        // So close to one another are two scans of a line.
const HAND = 6;        // So far off a line is a box that was drawn along it.
const SPECK = 3;       // square points of ink. Less than that is dust.
const ROOM = 40;       // A longer name needs no more beside a box.
const REACH = 24;      // So far can paper lie to one side.
const BESIDE = 60;     // What is printed so far beside a box tells where it is.
const BLOCK = 24;      // In a block of that size, there is some paper between the letters.
const SMALL = 6;       // The page as a whole is compared in squares of that size.
const SAMPLES = 4000;  // of a part that is compared. More do not tell more, and a few of them tell where to look.
const FEW = 500;
const ALIKE = .74;     // Two scans of one text reach .8 and more, and two names of one length seldom .65.
const LEAN = .05;      // A page that lies more askew is a photo.

const free = (canvas) => { canvas.width = canvas.height = 0; };
const lengthOf = ([from, to]) => to - from;
const middleOf = ([from, to]) => (from + to) / 2;
const within = (at, from, to) => Math.max(from, Math.min(to, at));
const highest = (list, valueOf) => list.reduce((best, item) => (valueOf(item) > valueOf(best) ? item : best));
/** An area is [[left, right], [top, bottom]]. Here, `side` is the one of this axis. */
const areaOf = (axis, side, other) => (axis ? [other, side] : [side, other]);
const grown = (area, by) => area.map(([from, to]) => [from - by, to + by]);
const common = (a, b) => a.map(([from, to], axis) => [Math.max(from, b[axis][0]), Math.min(to, b[axis][1])]);
const moved = (area, by) => area.map((side, axis) => side.map((at) => at + by[axis]));
/** Whether an area is more than what a hand draws too much. */
const isWide = (area) => area.every((side) => lengthOf(side) > HAND);
const everyEnd = (valueOf) => [0, 1].map((axis) => [0, 1].map((end) => valueOf(axis, end)));

/** How dark each point is against the paper around it, from 0 to 1, and a little blurred, because no two scans are alike. */
function inkOf(data, width, height) {
  const cols = Math.ceil(width / BLOCK), rows = Math.ceil(height / BLOCK), paper = new Float32Array(cols * rows), tone = new Float32Array(width * height), ink = new Float32Array(width * height);
  for (let i = 0; i < tone.length; i++) tone[i] = (data[i * 4] * 3 + data[i * 4 + 1] * 6 + data[i * 4 + 2]) / 10;
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    const list = [];
    for (let y = row * BLOCK; y < Math.min(height, (row + 1) * BLOCK); y++) for (let x = col * BLOCK; x < Math.min(width, (col + 1) * BLOCK); x++) list.push(tone[y * width + x]);
    paper[row * cols + col] = list.sort((a, b) => a - b)[Math.floor(list.length * .9)];
  }
  const between = (x, y) => {
    const u = within((x + .5) / BLOCK - .5, 0, cols - 1), v = within((y + .5) / BLOCK - .5, 0, rows - 1), col = Math.min(Math.max(0, cols - 2), u | 0), row = Math.min(Math.max(0, rows - 2), v | 0);
    const at = row * cols + col, next = at + (cols > 1 ? 1 : 0), below = rows > 1 ? cols : 0, f = u - col, g = v - row;
    return (paper[at] * (1 - f) + paper[next] * f) * (1 - g) + (paper[at + below] * (1 - f) + paper[next + below] * f) * g;
  };
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) tone[i] = Math.max(0, 1 - tone[i] / (between(x, y) || 1));
  for (const [from, to, next] of [[tone, ink, 1], [ink, tone, width]]) for (let i = 0; i < from.length; i++) to[i] = (from[i] * 2 + (from[i - next] ?? 0) + (from[i + next] ?? 0)) / 4;
  // A pale scan shows as much as a dark one.
  const dark = tone.filter((value) => value > .08).sort(), more = within(.6 / (dark[Math.floor(dark.length * .95)] || 1), 1, 2);
  return more > 1 ? tone.map((value) => Math.min(1, value * more)) : tone;
}

/** The strokes, without how dark it is around them. Otherwise, any two names of one length are alike. */
function strokesOf({ ink, width, height }) {
  const line = width + 1, sums = new Float64Array(line * (height + 1)), strokes = new Float32Array(ink.length);
  for (let y = 0; y < height; y++) for (let x = 0, sum = 0; x < width; x++) sums[(y + 1) * line + x + 1] = sums[y * line + x + 1] + (sum += ink[y * width + x]);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const [left, right, top, bottom] = [Math.max(0, x - NEAR), Math.min(width, x + NEAR + 1), Math.max(0, y - NEAR), Math.min(height, y + NEAR + 1)];
    strokes[y * width + x] = ink[y * width + x] - (sums[bottom * line + right] - sums[top * line + right] - sums[bottom * line + left] + sums[top * line + left]) / ((right - left) * (bottom - top));
  }
  return strokes;
}

/** The tables among lines → [{ sides, rules, lines }] with the area of each, its lines, and the places of those across and down */
function tablesOf(rules) {
  const sets = [];
  for (const set of connected(rules)) {
    // Some tables have only lines between their rows. All of these are of one length.
    const [{ axis, min, max }] = set, isPlain = set.every((rule) => rule.axis === axis), others = isPlain && sets.find((known) => known.isPlain && known[0].axis === axis && Math.abs(known[0].min - min) < HAND && Math.abs(known[0].max - max) < HAND);
    if (others) others.push(...set);
    else sets.push(Object.assign([...set], { isPlain }));
  }
  return sets.map((set) => {
    const sides = [0, 1].map((axis) => {
      const ends = set.flatMap((rule) => (rule.axis === axis ? [rule.pos] : [rule.min, rule.max]));
      return [Math.min(...ends), Math.max(...ends)];
    });
    const lines = sides.map((side, axis) => [...side, ...set.filter((rule) => rule.axis === axis).map(({ pos }) => pos)].sort((a, b) => a - b).filter((pos, i, all) => !i || pos - all[i - 1] > 1.5));
    return { sides, rules: [...set], lines };
  }).filter(({ sides }) => sides.every((side) => lengthOf(side) > 2 * HAND));
}

/**
 * Lines of dots between the cells of tables are no lines yet. They are faint, but they go from one side to the other. This takes them out of
 * the ink, and gives them as lines.
 */
function dotted({ ink, width, tables }) {
  const found = [];
  for (const { sides, lines } of tables) for (const axis of [0, 1]) {
    const [from, to] = sides[1 - axis].map(Math.round), place = (at, along) => (axis ? at * width + along : along * width + at), shares = new Map();
    for (let at = Math.ceil(sides[axis][0]) + HAND; at < sides[axis][1] - HAND; at++) {
      let count = 0;
      for (let along = from + NEAR; along < to - NEAR; along++) if (Math.max(ink[place(at - 1, along)], ink[place(at, along)], ink[place(at + 1, along)]) > .05) count++;
      shares.set(at, count / (to - from - 2 * NEAR));
    }
    for (const [at, share] of shares) if (share > .85 && [1, 2].every((by) => share >= (shares.get(at - by) ?? 0) && share > (shares.get(at + by) ?? 0) - .001) && [-4, 4].every((by) => (shares.get(at + by) ?? 0) < .6) && lines[axis].every((line) => Math.abs(line - at) > NEAR)) {
      found.push({ axis, pos: at + .5, min: sides[1 - axis][0], max: sides[1 - axis][1] });
      for (let along = from; along < to; along++) { const beside = Math.min(ink[place(at - 3, along)], ink[place(at + 3, along)]); for (let by = -2; by <= 2; by++) ink[place(at + by, along)] = Math.min(ink[place(at + by, along)], beside); }
    }
  }
  return found;
}

/** The lines of a table that go through most of a `span`. In a form, most of its lines part only some of its cells. */
function linesAt(table, axis, span) {
  const parts = (at) => table.rules.reduce((sum, rule) => sum + (rule.axis === axis && Math.abs(rule.pos - at) < 2 ? Math.max(0, lengthOf(common([span], [[rule.min, rule.max]])[0])) : 0), 0);
  return table.lines[axis].filter((at) => table.sides[axis].includes(at) || parts(at) > lengthOf(span) / 2);
}

const complete = (page) => ({ ...page, strokes: strokesOf(page), tables: tablesOf(page.rules) });

/** A page drawn anew. `old` leads from a place on it to the one before, and `next` the other way. */
function drawnAnew(page, width, height, old, next, rules) {
  const ink = new Float32Array(width * height), at = (x, y) => (x < 0 || y < 0 || x >= page.width || y >= page.height ? 0 : page.ink[y * page.width + x]);
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) {
    const [u, v] = old(x + .5, y + .5), col = Math.floor(u - .499), row = Math.floor(v - .499), f = Math.max(0, u - .5 - col), g = Math.max(0, v - .5 - row);
    ink[i] = (at(col, row) * (1 - f) + at(col + 1, row) * f) * (1 - g) + (at(col, row + 1) * (1 - f) + at(col + 1, row + 1) * f) * g;
  }
  return complete({ width, height, ink, rules, there: (x, y) => next(...page.there(x, y)), back: (x, y) => page.back(...old(x, y)) });
}

/** The same page turned clockwise. */
function turnedPicture(page, turn) {
  if (!turn) return page;
  const { width, height } = page, size = turn % 180 ? [height, width] : [width, height], upright = 360 - turn;
  const old = (x, y) => turned([x, y], upright, ...size), next = (x, y) => turned([x, y], turn, width, height);
  return { ...drawnAnew(page, ...size, old, next, page.rules.map((rule) => turnedRule(rule, turn, width, height))),
    there: (x, y) => next(...page.there(...turned([x, y], upright, 1, 1))), back: (x, y) => turned(page.back(...old(x, y)), turn, 1, 1) };
}

/** The same page `k` times as large across and down. A photo from closer up shows everything larger, and a scanner can pull paper in too fast. */
const scaledPicture = (page, [k, l]) => drawnAnew(page, Math.round(page.width * k), Math.round(page.height * l), (x, y) => [x / k, y / l], (x, y) => [x * k, y * l],
  page.rules.map(({ axis, pos, min, max }) => { const [by, along] = axis ? [l, k] : [k, l]; return { axis, pos: pos * by, min: min * along, max: max * along }; }));

/** How far lines of text drop for each point. If they are straight, all of the ink falls onto a few of the rows, or of the columns. */
function leanOf({ width, height, ink }) {
  const places = [];
  for (let i = 0; i < ink.length; i++) if (ink[i] > .2) places.push([i % width, i / width | 0, ink[i]]);
  const best = highest([0, 1].map((axis) => {
    const tries = [];
    for (let step = -LEAN * 400; step <= LEAN * 400; step++) {
      const lean = step / 400, sums = new Float32Array(2 * Math.max(width, height));
      for (const [x, y, dark] of places) sums[Math.round((axis ? y - lean * x : x + lean * y) + sums.length / 4)] += dark;
      tries.push({ lean, sum: sums.reduce((sum, dark) => sum + dark * dark, 0) });
    }
    const most = highest(tries, ({ sum }) => sum);
    return { ...most, clearness: most.sum / tries.map(({ sum }) => sum).sort((a, b) => a - b)[tries.length >> 1] };
  }), ({ clearness }) => clearness);
  return best.clearness > 1.15 ? best.lean : 0;
}

/**
 * What a drawn page shows, which uses the canvas up → { width, height, ink, strokes, rules, tables, there, back }. It lies flat there, and
 * without the lines of its tables. All places are in points, and there is one value of `ink` for each. `there` leads to them from a place
 * on the canvas, which is given in parts of its sides, and `back` leads from them to such a place.
 */
export function pictureOf(canvas, scale) {
  const size = [canvas.width, canvas.height], flat = withoutRules(canvas, scale), page = flat?.page ?? canvas, dense = flat?.scale ?? densityOf(canvas, scale);
  const small = scaleCanvas(page, page.width / dense, page.height / dense), { width, height } = small, rules = flat?.rules ?? [];
  const ink = inkOf(small.getContext('2d').getImageData(0, 0, width, height).data, width, height);
  for (const used of [canvas, page, small]) free(used);
  rules.push(...dotted({ ink, width, tables: tablesOf(rules) }));
  const picture = complete({ width, height, ink, rules,
    there: (x, y) => (flat ? flat.there(x * size[0], y * size[1]) : [x * width, y * height]),
    back: (x, y) => (flat ? flat.back(x, y).map((at, i) => at / size[i]) : [x / width, y / height]) });
  const lean = flat ? 0 : leanOf(picture), around = (sin) => (x, y) => [x - (y - height / 2) * sin, y + (x - width / 2) * sin];
  return lean ? drawnAnew(picture, width, height, around(lean), around(-lean), rules) : picture;
}

/** How much ink there is in an area, in square points. At its edges, something of a line can be left. */
function inkIn({ ink, width, height }, [[left, right], [top, bottom]], inset = 2) {
  let sum = 0;
  for (let y = Math.max(0, Math.ceil(top + inset)); y < Math.min(height, bottom - inset); y++)
    for (let x = Math.max(0, Math.ceil(left + inset)); x < Math.min(width, right - inset); x++) if (ink[y * width + x] > .15) sum += ink[y * width + x];
  return sum;
}
const isBlank = (page, area) => inkIn(page, area) < SPECK;
const sizeOf = (page, axis) => (axis ? page.height : page.width);

/** What is printed beside an area, up to `most` → { free, far }: so much is blank up to the first ink, and so far goes the last of it */
function roomAt(page, area, axis, end, most) {
  let sum = 0, free, far = 0;
  for (let step = 0; step < most; step++) {
    const at = area[axis][end] + (end ? step : -step - 1);
    if (at < 0 || at >= sizeOf(page, axis)) break;
    const dark = inkIn(page, areaOf(axis, [at, at + 1], area[1 - axis]), 0);
    sum += dark;
    if (dark > .5) far = step + 1;
    if (sum > SPECK) free ??= Math.max(0, step - 1);
  }
  return { free: free ?? most, far: sum > SPECK / 2 ? far : 0 };
}

/** The rows in an area, or its columns → { count, gap }: how many there are, and the widest gap between two of them */
function rowsIn(page, area, axis) {
  let count = 0, gap = 0, last;
  for (let at = Math.ceil(area[axis][0]); at < area[axis][1]; at++) if (inkIn(page, areaOf(axis, [at, at + 1], area[1 - axis]), 0) > .5) {
    if (last == null || at - last > NEAR) count++;
    if (last != null) gap = Math.max(gap, at - last - 1);
    last = at;
  }
  return { count, gap: count > 1 ? gap : 0 };
}

/**
 * Where a part of one page is on another one, up to `reach` from where it should be after each of the `moves`, and not nearer than `least`
 * → { score, move }. The score is 1 for the same picture, and about 0 for any other. What is in the area `but` is left out.
 */
function find(from, area, to, moves, reach, but, least = 0) {
  const [[left, right], [top, bottom]] = common(area, [[0, from.width], [0, from.height]]), step = Math.max(1, Math.ceil(Math.sqrt((right - left) * (bottom - top) / SAMPLES))), list = [];
  let dark = 0;
  for (let y = Math.ceil(top); y < bottom; y += step) for (let x = Math.ceil(left); x < right; x += step) if (!but || x < but[0][0] || x > but[0][1] || y < but[1][0] || y > but[1][1]) {
    list.push(x, y, from.strokes[y * from.width + x]);
    dark += from.ink[y * from.width + x];
  }
  const at = Float32Array.from(list), { strokes, width, height } = to, tried = new Map();
  if (!(dark * step ** 2 > 3 * SPECK)) return { score: 0, move: moves[0] };
  const look = ([dx, dy], skip = 1) => {
    const col = Math.floor(dx), row = Math.floor(dy), f = dx - col, g = dy - row, isEven = !f && !g;
    let count = 0, own = 0, spread = 0, sum = 0, squares = 0, both = 0;
    for (let i = 0; i < at.length; i += 3 * skip) {
      const u = at[i] + col, v = at[i + 1] + row, k = v * width + u, dark = at[i + 2];
      const other = u < 0 || v < 0 || u >= width - 1 || v >= height - 1 ? 0 : isEven ? strokes[k] : (strokes[k] * (1 - f) + strokes[k + 1] * f) * (1 - g) + (strokes[k + width] * (1 - f) + strokes[k + width + 1] * f) * g;
      count++;
      own += dark;
      spread += dark * dark;
      sum += other;
      squares += other * other;
      both += dark * other;
    }
    // Along a line, one place is as good as the next.
    return { score: (both - own * sum / count) / Math.sqrt((spread - own * own / count) * (squares - sum * sum / count) || Infinity) - Math.min(...moves.map(([x, y]) => Math.hypot(dx - x, dy - y))) / 500, move: [dx, dy] };
  };
  const skip = Math.max(1, Math.floor(at.length / 3 / FEW));
  for (const move of moves) for (let dy = Math.round(move[1] - reach); dy <= move[1] + reach; dy++) for (let dx = Math.round(move[0] - reach); dx <= move[0] + reach; dx++)
    if (!tried.has(dx * 1e4 + dy) && Math.max(Math.abs(dx), Math.abs(dy)) >= least) tried.set(dx * 1e4 + dy, look([dx, dy], skip));
  let best = [...tried.values()].sort((a, b) => b.score - a.score).slice(0, skip > 1 ? 8 : 1).map(({ move }) => look(move)).concat({ score: 0, move: moves[0] }).reduce((a, b) => (b.score > a.score ? b : a));
  for (const by of [.5, .25]) { const [x, y] = best.move; for (const dy of [-by, 0, by]) for (const dx of [-by, 0, by]) if (dx || dy) { const hit = look([x + dx, y + dy]); if (hit.score > best.score) best = hit; } }
  return best;
}

/** How likely so many lines fall onto others by chance, if `a` and `b` lines lie anywhere on a `length`. */
const chanceOf = (pairs, a, b, length) => Array.from({ length: Math.max(0, pairs) }, (_, i) => (a - i) / (i + 1) * Math.min(1, 2 * NEAR * b / length)).reduce((all, one) => all * one, 1);

/**
 * Which lines of one table are those of another → { pairs, isSame, k }. The `pairs` are the most that fall onto one another, in order. All
 * of one direction are the same if they reach from end to end, and hardly any line has no partner. The other table is `k` times as large.
 */
export function fitOf(a, b) {
  const stretch = lengthOf([b[0], b.at(-1)]) / lengthOf([a[0], a.at(-1)]), isEven = Math.abs(stretch - 1) < .015;
  let best = { pairs: [], off: 0 };
  for (const [k, move] of [[stretch, b[0] - a[0] * stretch], ...a.flatMap((from) => b.map((to) => [1, to - from]))]) {
    const pairs = [];
    let next = 0, off = 0;
    for (const from of a) {
      const at = from * k + move;
      while (next < b.length - 1 && Math.abs(b[next + 1] - at) <= Math.abs(b[next] - at)) next++;
      const gap = Math.abs(b[next] - at), last = pairs.at(-1);
      if (gap > NEAR || last?.to === b[next] && last.gap <= gap) continue;
      if (last?.to === b[next]) off -= pairs.pop().gap;
      pairs.push({ from, to: b[next], gap });
      off += gap;
    }
    if (pairs.length > best.pairs.length || pairs.length === best.pairs.length && off < best.off) best = { pairs, off };
  }
  const { pairs } = best, [least, most] = [a.length, b.length].sort((x, y) => x - y), isWhole = [[0, 'from', a], [-1, 'from', a], [0, 'to', b], [-1, 'to', b]].every(([end, key, lines]) => Math.abs(pairs.at(end)[key] - lines.at(end)) <= 2 * NEAR);
  // By chance, a few lines also fit if one table is stretched to the length of the other.
  return { pairs, k: stretch, isSame: isWhole && pairs.length >= Math.max(least * .75, most * .6) && (isEven || chanceOf(pairs.length - 2, a.length - 2, b.length - 2, lengthOf([b[0], b.at(-1)])) < .005) };
}

/** How the lines of two tables go together across and down, if they are two parts of one table or the same form. */
function fitTables(table, other) {
  const fit = [0, 1].map((axis) => fitOf(table.lines[axis], other.lines[axis]));
  return fit.some(({ isSame }) => isSame) ? fit : null;
}

/** How much alike two such tables are: all that is printed in a form, or the heading of a list. */
function likeness(from, table, to, other, fit) {
  const down = fit[0].isSame ? 1 : 0, head = linesAt(table, down, table.sides[1 - down]).find((at) => at > table.sides[down][0] + 2 * HAND) ?? Infinity, isForm = fit.every(({ isSame }) => isSame);
  const area = table.sides.map((side, axis) => (isForm || axis !== down ? side : [side[0], Math.min(side[1], side[0] + 5 * HAND, head)]));
  return find(from, area, to, [other.sides.map((side, axis) => side[0] - table.sides[axis][0])], NEAR).score;
}

/** A page in few values, to compare it as a whole. */
function smaller({ width, height, ink }) {
  const w = Math.floor(width / SMALL), h = Math.floor(height / SMALL), sums = new Float32Array(w * h);
  for (let y = 0; y < h * SMALL; y++) for (let x = 0; x < w * SMALL; x++) sums[(y / SMALL | 0) * w + (x / SMALL | 0)] += ink[y * width + x] / SMALL ** 2;
  return { width: w, height: h, ink: sums, strokes: sums };
}

/** The ways in which a page can lie, compared with the first one → [{ turn, page, score, move }], the likeliest first. `only` is a turn that is known. */
function waysOf(from, page, only) {
  const size = [from.width, from.height];
  const all = (only == null ? [0, 180, 90, 270] : [only]).map((turn) => {
    const sides = turn % 180 ? [page.height, page.width] : [page.width, page.height], tables = tablesOf(page.rules.map((rule) => turnedRule(rule, turn, page.width, page.height)));
    // Lines tell the most, above all those between columns of different widths.
    const fits = from.tables.flatMap((table) => tables.map((other) => fitTables(table, other)).filter(Boolean).map((fit) => ({
      k: fit.map(({ isSame, k }, axis) => (isSame ? k : fit[1 - axis].k)), lines: fit.reduce((sum, { pairs, isSame }, axis) => sum + (isSame ? (pairs.length - 2) / Math.max(1, table.lines[axis].length - 2) : 0), .1),
    })));
    return { turn, isAsLarge: sides.every((side, axis) => Math.abs(side / size[axis] - 1) < .12), ...fits.sort((a, b) => b.lines - a.lines)[0] };
  });
  const most = Math.max(...all.map(({ lines = 0 }) => lines)), likely = all.filter(({ lines, isAsLarge }) => (most ? lines > most - .3 : isAsLarge)), small = smaller(from);
  return (likely.length ? likely : all.slice(0, 1)).map(({ turn, k = [1, 1] }) => {
    let to = turnedPicture(page, turn);
    if (k.some((by) => Math.abs(by - 1) > .003)) to = scaledPicture(to, k.map((by) => 1 / by));
    const { score, move } = find(small, [[0, small.width], [0, small.height]], smaller(to), [[0, 0]], REACH / SMALL), fits = from.tables.flatMap((table) => to.tables.map((other) => [table, other, fitTables(table, other)])).filter(([, , fit]) => fit);
    return { turn, page: to, move: move.map((at) => (score > .35 ? at * SMALL : 0)), score: score + Math.max(0, ...fits.map(([table, other, fit]) => likeness(from, table, to, other, fit))) };
  }).sort((a, b) => b.score - a.score);
}

/** Where a place of one table is on the other. Between two lines, it stays as far from them. */
function carried(pairs, at) {
  const i = pairs.findIndex(({ from }) => from >= at), next = pairs[i], last = pairs.at(i < 0 ? -1 : i - 1);
  if (i < 1) return (next ?? last).to + at - (next ?? last).from;
  return last.to + (at - last.from) * (next.to - last.to) / (next.from - last.from);
}

/**
 * Where a box ends on one side of its cell: at the line, unless something is left open up to there. A list goes on over empty cells,
 * because they can be filled on the next page.
 */
function edgeOf(page, table, area, axis, end, isList) {
  const at = area[axis][end], sign = end ? 1 : -1, lines = linesAt(table, axis, area[1 - axis]), strip = (a, b) => areaOf(axis, [Math.min(a, b), Math.max(a, b)], area[1 - axis]);
  // A little of the next cell can be covered by chance.
  const over = lines.find((line) => (at - line) * sign > 0 && (at - line) * sign <= 2 * HAND && isBlank(page, strip(line, at)));
  if (over != null) return over;
  const beyond = lines.filter((line) => (line - at) * sign >= -HAND).sort((a, b) => (a - b) * sign);
  let edge;
  for (const line of beyond) {
    if (edge != null && !isList || Math.abs(line - at) > HAND && !isBlank(page, strip(at, line))) break;
    edge = line;
  }
  return edge ?? at + sign * (isList ? roomAt(page, area, axis, end, Math.abs(beyond[0] - at)).free : 0);
}

/**
 * If a box ends where nothing was printed beside it, a longer name can go on there, and so can a list. So it grows as far as that does, but
 * not over what was left open. `most` tells how far the next line is on each side.
 */
function overInk(from, area, to, place, most = everyEnd(() => Infinity), isOpen = false) {
  const rows = [0, 1].map((axis) => rowsIn(from, area, axis));
  let out = place;
  for (let round = 0; round < 2; round++) out = everyEnd((axis, end) => {
    const sign = end ? 1 : -1, { free } = roomAt(from, area, axis, end, ROOM), { count, gap } = rows[axis], next = gap * 1.5 + 4, limit = place[axis][end] + sign * most[axis][end];
    let at = out[axis][end];
    const go = (far) => { const by = roomAt(to, areaOf(axis, end ? [out[axis][0], at] : [at, out[axis][1]], out[1 - axis]), axis, end, Math.min(far, (limit - at) * sign)).far; at += sign * (by && by + 2); return by; };
    go(Math.max(0, free - (at - place[axis][end]) * sign));
    if (isOpen && count > 1 || free >= (count > 1 ? Math.min(next, ROOM) : ROOM)) while (go(next) > 2);
    return end ? Math.min(at, Math.max(limit, out[axis][end])) : Math.max(at, Math.min(limit, out[axis][end]));
  });
  return out;
}
/** So far are the next lines of a table, or of all tables beside a place. */
const toLines = (table, place) => everyEnd((axis, end) => {
  const at = place[axis][end], lines = linesAt(table, axis, place[1 - axis]).filter((line) => (end ? line >= at - HAND : line <= at + HAND));
  return Math.max(0, end ? Math.min(...lines) - at : at - Math.max(...lines));
});
const toTables = (page, place) => everyEnd((axis, end) => Math.min(Infinity, ...page.tables.filter(({ sides }) => lengthOf(common([place[1 - axis]], [sides[1 - axis]])[0]) > 0)
  .map(({ sides }) => (end ? sides[axis][0] - place[axis][1] : place[axis][0] - sides[axis][1])).filter((far) => far > -HAND).map((far) => Math.max(0, far))));

/** Boxes in one column of a table, one below the other, are one list. */
function joined(from, table, areas) {
  const list = areas.map((area) => everyEnd((axis, end) => edgeOf(from, table, area, axis, end)));
  for (let i = 0; i < list.length; i++) for (let j = list.length - 1; j > i; j--) for (const axis of [0, 1]) {
    const [a, b] = [list[i], list[j]].sort((a, b) => a[axis][0] - b[axis][0]), gap = [a[axis][1], b[axis][0]];
    if (!a[1 - axis].every((at, end) => Math.abs(at - b[1 - axis][end]) < HAND) || lengthOf(gap) > HAND && !isBlank(from, areaOf(axis, gap, a[1 - axis]))) continue;
    list[i] = areaOf(axis, [a[axis][0], Math.max(a[axis][1], b[axis][1])], [0, 1].map((end) => (end ? Math.max : Math.min)(a[1 - axis][end], b[1 - axis][end])));
    list.splice(j, 1);
    j = list.length;
    break;
  }
  return list;
}

/** Boxes outside of tables that stand in one column or row, with hardly anything between them, are one list, too. */
function listed(page, areas) {
  const list = [...areas];
  for (let i = 0; i < list.length; i++) for (let j = list.length - 1; j > i; j--) for (const axis of [1, 0]) {
    const [a, b] = [list[i], list[j]].sort((a, b) => a[axis][0] - b[axis][0]), gap = [a[axis][1], b[axis][0]], [both] = common([a[1 - axis]], [b[1 - axis]]), all = [0, 1].map((k) => [Math.min(a[k][0], b[k][0]), Math.max(a[k][1], b[k][1])]);
    if (lengthOf(both) < Math.min(lengthOf(a[1 - axis]), lengthOf(b[1 - axis])) * .6 || lengthOf(gap) > BESIDE || inkIn(page, areaOf(axis, gap, all[1 - axis])) * 2 > Math.min(inkIn(page, a), inkIn(page, b))) continue;
    list[i] = all;
    list.splice(j, 1);
    j = list.length;
    break;
  }
  return list;
}

/** The cells of a form on another copy of it */
function sameCells(from, table, areas, to, other, fit) {
  return joined(from, table, areas).map((area) => {
    const counts = [0, 1].map((axis) => linesAt(table, axis, area[1 - axis]).filter((line) => line > area[axis][0] + HAND && line < area[axis][1] - HAND).length), ends = everyEnd((axis, end) => edgeOf(from, table, area, axis, end, counts[axis] > 0 && counts[axis] >= counts[1 - axis]));
    const place = everyEnd((axis, end) => carried(fit[axis].pairs, ends[axis][end]));
    return overInk(from, ends, to, place, toLines(other, place));
  });
}

/**
 * A column that goes on over several pages is covered as far as the table reaches there. Only what was left open at its ends stays
 * open, such as its heading, if the same is printed there. `axis` is the direction in which both tables have the same lines.
 */
function sameColumns(from, table, areas, to, other, fit) {
  const axis = fit[0].isSame ? 0 : 1, down = 1 - axis, columns = [], found = [], [all, there] = [table.sides[down], other.sides[down]];
  let lost = 0;
  for (const area of joined(from, table, areas)) {
    const column = columns.find(({ side }) => side.every((at, end) => Math.abs(at - area[axis][end]) < HAND));
    if (column) column.spans.push(area[down]);
    else columns.push({ side: area[axis], spans: [area[down]] });
  }
  for (const { side, spans } of columns) {
    const place = side.map((at) => carried(fit[axis].pairs, at)), ink = (span) => inkIn(from, areaOf(axis, side, span)), move = middleOf(place) - middleOf(side), sum = (valueOf) => spans.reduce((total, span) => total + valueOf(span), 0);
    spans.sort((a, b) => a[0] - b[0]);
    if (sum(ink) * 2 > ink(all) || sum(lengthOf) * 2 > lengthOf(all)) {
      const whole = areaOf(axis, side, [spans[0][0], Math.max(...spans.map(([, end]) => end))]), area = areaOf(axis, place, [0, 1].map((end) => {
        const at = edgeOf(from, table, whole, down, end, true), rest = end ? [at, all[1]] : [all[0], at], shift = there[end] - all[end];
        if (lengthOf(rest) <= HAND || ink(rest) < SPECK) return there[end];
        // The rest of the row tells more than the one cell. But what the cell holds has to be the same, too.
        const isAlike = [side, table.sides[axis]].every((width) => find(from, areaOf(axis, width, rest), to, [areaOf(axis, move, shift)], NEAR).score > ALIKE);
        return isAlike ? linesAt(other, down, place).find((line) => Math.abs(line - at - shift) <= NEAR + 1) ?? at + shift : there[end];
      }));
      const most = toLines(other, area);
      most[down] = [0, 0];
      found.push(overInk(from, whole, to, area, most));
      continue;
    }
    // Only some of the rows were covered. What else is in them tells where they are.
    for (const span of spans) {
      const area = areaOf(axis, side, span), row = areaOf(axis, table.sides[axis], [span[0] - 2, span[1] + 2]), moves = [];
      for (let at = there[0] - all[1]; at <= there[1] - all[0]; at += 2 * NEAR) moves.push(areaOf(axis, move, at));
      const { score, move: way } = find(from, row, to, [areaOf(axis, move, there[0] - all[0]), ...moves], NEAR, grown(area, 2)), isThere = score > ALIKE, lines = linesAt(other, down, place);
      if (!isThere) lost++;
      const [top, bottom] = span.map((at) => at + (isThere ? way[down] : there[0] - all[0])), cell = areaOf(axis, place, [lines.filter((line) => line <= top + HAND).at(-1) ?? top, lines.find((line) => line >= bottom - HAND) ?? bottom]);
      found.push(overInk(from, area, to, cell, toLines(other, cell)));
    }
  }
  return { found, lost };
}

/**
 * What is printed beside a box tells where it is, and so does what it holds, if that is the same on all pages. In a list, the rows are so
 * alike that nothing does.
 */
function signsOf(page, area) {
  page.signs ??= new Map();
  const key = area.flat().join();
  if (!page.signs.has(key)) {
    const sides = everyEnd((axis, end) => areaOf(axis, end ? [area[axis][1], area[axis][1] + BESIDE] : [area[axis][0] - BESIDE, area[axis][0]], grown(area, 4)[1 - axis])).flat();
    page.signs.set(key, [...sides.map((side) => ({ side, least: ALIKE })), { side: grown(area, HAND), least: ALIKE + .1 }]
      .filter(({ side, least }) => find(page, side, page, [[0, 0]], BESIDE, null, HAND).score < least));
  }
  return page.signs.get(key);
}
function beside(from, area, to, moves, reach) {
  const hits = signsOf(from, area).map(({ side, least }) => { const { score, move } = find(from, side, to, moves, reach); return { score: score - least, move }; });
  return hits.length ? highest(hits, ({ score }) => score) : { score: -1 };
}

/** An area of a flat page as boxes on its canvas. If the page leans, several short ones cover less of what is beside it than a long one. */
function boxesOn(page, area) {
  const long = lengthOf(area[0]) > lengthOf(area[1]) ? 0 : 1, start = area[1 - long][0], [a, b] = area[long].map((at) => page.back(...areaOf(long, at, start)));
  const count = within(Math.ceil(Math.abs(a[1 - long] - b[1 - long]) * sizeOf(page, 1 - long) / NEAR - .5), 1, 12), part = lengthOf(area[long]) / count;
  return Array.from({ length: count }, (_, i) => {
    const [[left, right], [top, bottom]] = grown(areaOf(long, [0, 1].map((k) => area[long][0] + part * (i + k)), area[1 - long]), 1);
    const corners = [[left, top], [right, top], [right, bottom], [left, bottom]].map((corner) => page.back(...corner)), [x, y] = [0, 1].map((axis) => corners.map((corner) => within(corner[axis], 0, 1)));
    return { x: Math.min(...x), y: Math.min(...y), w: Math.max(...x) - Math.min(...x), h: Math.max(...y) - Math.min(...y) };
  });
}

/** The table that something stands at, just above it or below it or to one side → { table, axis, end } */
const tableAt = (page, area) => page.tables.filter(({ lines }) => lines.some((list) => list.length > 2)).flatMap((table) => everyEnd((axis, end) => ({
  table, axis, end, gap: lengthOf(common([area[1 - axis]], [table.sides[1 - axis]])[0]) > 0 ? (end ? area[axis][0] - table.sides[axis][1] : table.sides[axis][0] - area[axis][1]) : Infinity,
})).flat()).filter(({ gap }) => gap > -HAND && gap < BESIDE).sort((a, b) => a.gap - b.gap)[0];

/** What was marked on the first page, on a page that lies as that one does → { found, lost, missing, known } */
function placed(from, marks, { page: to, move }) {
  const marked = new Set(marks.map(({ table, area }) => table ?? tableAt(from, area)?.table)), off = ({ table, other }) => Math.hypot(...table.sides.map((side, axis) => middleOf(side) - middleOf(other.sides[axis]))), found = [], done = new Set();
  let lost = 0, missing = 0, known = 0;
  const partners = to.tables.flatMap((other) => {
    const all = from.tables.map((table) => ({ table, other, fit: fitTables(table, other) })).filter(({ fit }) => fit).map((two) => ({ ...two, like: likeness(from, two.table, to, other, two.fit) })), most = Math.max(...all.map(({ like }) => like));
    // If two of them are as good, it is better to cover too much.
    return all.filter(({ like }) => like > most - .1).sort((a, b) => marked.has(b.table) - marked.has(a.table) || off(a) - off(b)).slice(0, 1);
  });
  for (const { table, other, fit, like } of partners) {
    const areas = marks.filter((mark) => mark.table === table).map(({ area }) => area), lines = fit.reduce((sum, { pairs, isSame }) => sum + (isSame ? pairs.length - 2 : 0), 0);
    // A frame around a page is no table yet.
    if (!areas.length || lines < 2 && like < ALIKE) continue;
    const way = fit.every(({ isSame }) => isSame) ? { found: sameCells(from, table, areas, to, other, fit), lost: 0 } : sameColumns(from, table, areas, to, other, fit);
    found.push(...way.found);
    lost += way.lost;
    known += areas.length - way.lost;
    done.add(table);
  }
  // The paper may lie to one side. What is above a table or below it can have moved with the table, too.
  const movesOf = ({ table, other }, by) => [[0, 0], [0, 1], [1, 0], [1, 1]].filter((ends) => !by || ends[by.axis] === by.end).map((ends) => ends.map((end, axis) => other.sides[axis][end] - table.sides[axis][end]));
  // What is left on that side of those tables, up to the next one or to the edge of the paper
  const beyond = (area, there, among) => among.flatMap(({ table, other }) => everyEnd((axis, end) => {
    if (end ? area[axis][0] < table.sides[axis][1] - HAND : area[axis][1] > table.sides[axis][0] + HAND) return [];
    const at = other.sides[axis][end], across = grown(there, REACH)[1 - axis], next = to.tables.filter(({ sides }) => lengthOf(common([across], [sides[1 - axis]])[0]) > 0).map(({ sides }) => sides[axis][1 - end]).filter((line) => (end ? line > at : line < at));
    return [areaOf(axis, end ? [at + 1, Math.min(sizeOf(to, axis), ...next)] : [Math.max(0, ...next), at - 1], across)];
  }).flat(2));
  // There can be fewer of them on this page, as the last one of a class.
  const isDone = (table) => done.has(table) || table && [...done].some((known) => fitTables(known, table)?.every(({ isSame }) => isSame));
  const isInTable = (place) => to.tables.some(({ sides }) => isWide(common(place, sides)));
  for (const { table, area } of marks) {
    if (isDone(table)) continue;
    const isCell = table && lengthOf(table.lines[0]) + lengthOf(table.lines[1]) && table.lines.some((lines) => lines.length > 2), isList = [0, 1].some((axis) => rowsIn(from, area, axis).count > 1);
    // What stands at a table goes with it, and there can be more of such tables on this page, or fewer. It can also be where it was on the paper.
    const by = isCell ? null : tableAt(from, area), own = partners.filter((two) => two.table === by?.table);
    const ways = own.length ? own.map((two) => ({ moves: movesOf(two, by), among: [two] })) : partners.length ? [{ moves: partners.flatMap((two) => movesOf(two)), among: partners }] : [];
    const tries = [{ moves: [move, [0, 0]], among: own.length ? own : partners, isPaper: ways.length > 0, reach: REACH }, ...ways].map(({ moves, among, isPaper, reach = REACH / 2 }) => {
      const sign = beside(from, area, to, moves, reach), isSure = sign.score > 0 && !(own.length && !table && isInTable(moved(area, sign.move))), there = moved(area, isSure ? sign.move : moves[0]);
      const most = [[from, area], [to, there]].map(([page, place]) => toTables(page, place)), over = overInk(from, area, to, there, everyEnd((axis, end) => Math.min(...most.map((far) => far[axis][end]))), !isSure && isList), rest = isCell ? [] : beyond(area, there, among);
      // There is no such thing on this page if nothing is printed on that side of the table.
      return { isPaper, isSure, there, over, isNone: rest.length && rest.every((part) => isBlank(to, part)) && (!isSure || isBlank(to, over)) };
    }).filter(({ isNone, isPaper, isSure }) => !isNone && (isSure || !isPaper)), places = [];
    const put = (place) => {
      const i = places.findIndex((other) => common(place, other).every((side, axis) => lengthOf(side) > .7 * Math.min(lengthOf(place[axis]), lengthOf(other[axis]))));
      if (i < 0) places.push(place);
      else places[i] = places[i].map(([start, end], axis) => [Math.min(start, place[axis][0]), Math.max(end, place[axis][1])]);
    };
    for (const { over, isSure } of tries) if (isSure) put(over);
    let isKnown = places.length > 0;
    for (const { there, over, isSure } of tries) {
      if (isSure || tries[0].isPaper && places.length === 1) continue;
      // A table that is not there has no cells.
      if (isCell) { missing++; continue; }
      // A name that was written on blank paper is alone there.
      const isAlone = (page, place) => everyEnd((axis, end) => roomAt(page, place, axis, end, 2 * HAND).free >= 2 * HAND - 1).flat().every(Boolean) && !isBlank(page, place);
      if (!isList && isAlone(from, area) && isAlone(to, over)) { put(over); isKnown = true; continue; }
      lost++;
      if (!isBlank(to, grown(over, HAND)) && !(partners.length && isInTable(there))) put(grown(over, NEAR));
    }
    known += isKnown;
    found.push(...places);
  }
  return { found, lost, missing, known };
}

/**
 * The boxes of a page on another one, both as pictureOf gives them → { turn, boxes, doubt }. Turned clockwise by `turn` degrees, the other
 * page lies as the first one does, and the boxes are for that page. Each is { x, y, w, h } in parts of its sides. `only` is the turn, if
 * it is known. The `doubt` is 'turn' if nothing tells how the page lies, 'place' if nothing tells where a box belongs, 'none' if the
 * table with the boxes is not there, or nothing else of what was covered, and '' if all boxes are where they should be or the page is blank.
 */
export function repeatBoxes(from, boxes, page, only) {
  if (inkIn(page, [[0, page.width], [0, page.height]]) < 10 * SPECK) return { turn: only ?? 0, boxes: [], doubt: '' };
  const all = boxes.flatMap(({ x, y, w, h }) => {
    // If the page leans, the middle of each side is where it was meant to be.
    const [a, b, c, d] = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map((corner) => from.there(...corner)), area = [[(a[0] + d[0]) / 2, (b[0] + c[0]) / 2], [(a[1] + b[1]) / 2, (c[1] + d[1]) / 2]];
    const inside = from.tables.map((table) => ({ table, area: common(area, table.sides) })).filter((part) => isWide(part.area));
    // What is above a table can be marked together with a part of it.
    const rest = inside.reduce((list, { table: { sides: [x, y] } }) => list.flatMap(([across, down]) => [[[across[0], Math.min(across[1], x[0])], down], [[Math.max(across[0], x[1]), across[1]], down],
      ...[[down[0], Math.min(down[1], y[0])], [Math.max(down[0], y[1]), down[1]]].map((part) => [common([across], [x])[0], part])]).filter((part) => isWide(part) && !isBlank(from, part)), [area]);
    return [...inside, ...(inside.length ? rest : [area]).map((area) => ({ area }))];
  }), marks = [...all.filter(({ table }) => table), ...listed(from, all.filter(({ table }) => !table).map(({ area }) => area)).map((area) => ({ area }))];
  const [first, ...others] = waysOf(from, page, only), isClear = !others.length || first.score - others[0].score > .25;
  // If the page as a whole does not tell how it lies, what is printed around the boxes does.
  const [best, next] = (isClear ? [first] : [first, ...others]).map((way) => ({ ...way, ...placed(from, marks, way) })).sort((a, b) => b.known - a.known || b.score - a.score);
  const holds = (a, b) => common(a, b).every((side, axis) => lengthOf(side) > lengthOf(b[axis]) - 1), places = best.found.filter((area, i) => !best.found.some((other, j) => j !== i && holds(other, area) && (j < i || !holds(area, other))));
  return { turn: best.turn, boxes: places.flatMap((area) => boxesOn(best.page, area)), doubt: best.missing || !places.length ? 'none' : next && best.known === next.known && best.score - next.score < .1 ? 'turn' : best.lost ? 'place' : '' };
}
