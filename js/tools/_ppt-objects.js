import { slideGrids } from './_ruled-grid.js';

// A cropped render includes soft masks and clipping. Never extract an
// underlying PDF image directly: it may expose pixels hidden in the PDF.
function graphics(page, ops) {
  const { OPS: O, Util } = window.pdfjsLib;
  const stack = [],
    out = [];
  let m = page.getViewport({ scale: 1 }).transform,
    rect;
  const point = (x, y) => Util.applyTransform([x, y], m);
  function bounds(points) {
    const xs = points.map((p) => p[0]),
      ys = points.map((p) => p[1]);
    return { x: Math.min(...xs), y: Math.min(...ys), r: Math.max(...xs), b: Math.max(...ys) };
  }
  for (const [i, op] of ops.fnArray.entries()) {
    const a = ops.argsArray[i];
    if (op === O.save || op === O.paintFormXObjectBegin) {
      stack.push(m);
      if (op === O.paintFormXObjectBegin && a[0]) m = Util.transform(m, a[0]);
    } else if (op === O.restore || op === O.paintFormXObjectEnd) m = stack.pop() || m;
    else if (op === O.transform) m = Util.transform(m, a);
    else if ([O.paintImageXObject, O.paintInlineImageXObject].includes(op)) {
      out.push({ ...bounds([point(0, 0), point(1, 0), point(1, 1), point(0, 1)]), kind: 'image' });
    } else if (op === O.constructPath) {
      const [cmd, p] = a;
      rect = null;
      if (cmd.length === 1 && cmd[0] === O.rectangle) {
        const [x, y, w, h] = p;
        rect = bounds([point(x, y), point(x + w, y + h)]);
      } else if (cmd[0] === O.moveTo && p.length >= 6 && p.length <= 256 && !cmd.includes(O.rectangle)) {
        const pts = [];
        for (let j = 0; j < p.length; j += 2) pts.push(point(p[j], p[j + 1]));
        const polygon = p.length === 8 && cmd.slice(1, 4).every((o) => o === O.lineTo);
        rect = { ...bounds(pts), kind: polygon ? 'shape' : 'image' };
      }
    } else if (
      [O.stroke, O.closeStroke, O.fill, O.eoFill, O.endPath, O.fillStroke, O.eoFillStroke].includes(op)
    ) {
      if (rect && (op === O.fill || op === O.eoFill)) out.push({ kind: 'shape', ...rect });
      rect = null;
    }
    if (out.length > 180) return [];
  }
  return out;
}
const overlap = (a, b) => a.x < b.r && a.r > b.x && a.y < b.b && a.b > b.y;
const color = (px) => Array.from(px.slice(0, 3), (n) => n.toString(16).padStart(2, '0')).join('');
function plainPaper(ctx, x, y, w, h) {
  const white = (...p) => ctx.getImageData(...p).data.every((n) => n >= 248);
  return white(x, y, w, 1) && white(x, y + h - 1, w, 1) && white(x, y, 1, h) && white(x + w - 1, y, 1, h);
}
// A visible, isolated group can be moved as one image. Never split overlapping
// layers into hidden source pixels. Keep a table independent of its solid fills.
function clusters(parts, tables) {
  const out = [];
  for (let part of parts) {
    if (
      part.kind === 'shape' &&
      tables.some(
        (t) => part.x >= t.x - 0.5 && part.r <= t.r + 0.5 && part.y >= t.y - 0.5 && part.b <= t.b + 0.5,
      )
    )
      continue;
    for (let i = 0; i < out.length; ) {
      const p = out[i];
      if (!overlap(p, part)) {
        i++;
        continue;
      }
      out.splice(i, 1);
      part = {
        kind: 'image',
        x: Math.min(p.x, part.x),
        r: Math.max(p.r, part.r),
        y: Math.min(p.y, part.y),
        b: Math.max(p.b, part.b),
      };
      i = 0;
    }
    out.push(part);
  }
  return [...tables, ...out];
}

function slideRows(ctx, grid, scale, styles) {
  const xs = grid.xs.map((x) => Math.round(x * scale)),
    ys = grid.ys.map((y) => Math.round(y * scale));
  const gap = Math.ceil(scale * 1.5) + 1;
  const layout = grid.grid.map((row) => row.map(() => ({ rowspan: 1, colspan: 1 })));
  for (const { s, e } of grid.merges) {
    for (let r = s.r; r <= e.r; r++) for (let c = s.c; c <= e.c; c++) layout[r][c] = null;
    layout[s.r][s.c] = { rowspan: e.r - s.r + 1, colspan: e.c - s.c + 1 };
  }
  const rows = [];
  for (const [r, row] of layout.entries()) {
    const cells = [];
    for (const [c, span] of row.entries()) {
      if (!span) continue;
      const right = c + span.colspan,
        bottom = r + span.rowspan;
      const w = xs[right] - xs[c] - 2 * gap,
        h = ys[bottom] - ys[r] - 2 * gap;
      if (w < 3 || h < 3) return null;
      const pixels = ctx.getImageData(xs[c] + gap, ys[r] + gap, w, h).data;
      // Check across the complete span, including any missing internal rules.
      if (!pixels.every((v, i) => Math.abs(v - pixels[i % 4]) <= 2)) return null;
      const options = { ...span, fill: { color: color(pixels) } };
      const runs = grid.members.filter(
        (it) =>
          it.x >= grid.xs[c] - 1 &&
          it.x1 <= grid.xs[right] + 1 &&
          it.y >= grid.ys[r] &&
          it.y <= grid.ys[bottom] + 1,
      );
      if (runs.length) {
        const style = styles.get(runs[0]);
        options.color = style.color;
        options.fontFace = style.fontFace;
        options.bold = style.bold;
        const left = Math.min(...runs.map((t) => t.x)) - grid.xs[c],
          end = grid.xs[right] - Math.max(...runs.map((t) => t.x1));
        options.align = Math.abs(left - end) < 3 ? 'center' : left > end * 2 ? 'right' : 'left';
      } else if (grid.grid[r][c]) return null;
      cells.push({ text: grid.grid[r][c] || '', options });
    }
    if (!cells.length) return null;
    rows.push(cells);
  }
  return rows;
}
export async function isolate(page, ops, items, text, bg, box, inch) {
  const ctx = bg.getContext('2d'),
    scale = bg._pt.scale;
  const tables = [];
  for (const table of await slideGrids(page, items)) {
    tables.push({
      kind: 'table',
      x: table.xs[0],
      r: table.xs.at(-1),
      y: table.ys[0],
      b: table.ys.at(-1),
      table,
    });
  }
  const candidates = clusters(graphics(page, ops), tables);
  const styles = new Map(items.map((it, i) => [it, text[i][1]]));
  const consumed = new Set(),
    parts = [];
  let budget = 14000000;
  for (const part of candidates) {
    if (candidates.some((o) => o !== part && overlap(o, part))) continue;
    const { x, y, r, b, kind, table } = part;
    if (!(r - x >= 8 && b - y >= 8)) continue;
    const pad = kind === 'table' ? Math.ceil(scale * 1.5) + 1 : 2;
    const left = Math.floor(x * scale) - pad,
      top = Math.floor(y * scale) - pad;
    const w = Math.ceil(r * scale) + pad - left,
      h = Math.ceil(b * scale) + pad - top;
    if (left < 0 || top < 0 || w + left > bg.width || h + top > bg.height || (budget -= w * h) < 0) continue;
    if (!plainPaper(ctx, left, top, w, h)) continue;
    const pos = { x: box.x + x * inch, y: box.y + y * inch, w: (r - x) * inch, h: (b - y) * inch };
    if (kind === 'table') {
      const rows = slideRows(ctx, table, scale, styles);
      if (!rows) continue;
      const indices = table.members.map((it) => items.indexOf(it));
      const fontSize = Math.min(...indices.map((i) => text[i][1].fontSize));
      const widths = (axis) => axis.slice(1).map((v, i) => (v - axis[i]) * inch);
      const rowH = widths(table.ys);
      if (fontSize < 4 || rowH.some((h) => h * 72 < fontSize * 1.12)) continue;
      parts.push({
        kind,
        rows,
        opts: {
          ...pos,
          autoPage: false,
          margin: 0.018,
          border: { type: 'solid', pt: 0.75, color: '444444' },
          fill: 'FFFFFF',
          fontFace: 'Malgun Gothic',
          fontSize,
          align: 'left',
          valign: 'middle',
          colW: widths(table.xs),
          rowH,
        },
      });
      indices.forEach((i) => consumed.add(i));
    } else if (kind === 'shape') {
      const inset = pad + 1;
      const pixels = ctx.getImageData(left + inset, top + inset, w - 2 * inset, h - 2 * inset).data;
      if (pixels.every((n) => n >= 248) || !pixels.every((n, i) => n === pixels[i % 4])) continue;
      parts.push({ kind, opts: { ...pos, fill: { color: color(pixels) }, line: { transparency: 100 } } });
    } else {
      // A scan covering the page must remain available to the OCR step.
      if (w * h > bg.width * bg.height * 0.75) continue;
      const tile = document.createElement('canvas');
      tile.width = w;
      tile.height = h;
      tile.getContext('2d').drawImage(bg, -left, -top);
      parts.push({
        kind,
        opts: {
          data: tile.toDataURL('image/png'),
          x: box.x + (left * inch) / scale,
          y: box.y + (top * inch) / scale,
          w: (w * inch) / scale,
          h: (h * inch) / scale,
        },
      });
      tile.width = tile.height = 0;
    }
    ctx.fillStyle = '#fff';
    ctx.fillRect(left, top, w, h);
  }
  return { parts, text: text.filter((_, i) => !consumed.has(i)) };
}
