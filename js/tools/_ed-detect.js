// Form proposals for the rendered page only. Pixel coordinates are local to this
// analysis; the editor receives the same top-left PDF point system as its tools.
const maxPixels = 8000000, maxCandidates = 250;

// Estimate paper brightness separately in each tile so faded rules survive a
// scan with uneven lighting. Transparent pixels are white paper.
function inkMask(canvas) {
  const { width, height } = canvas;
  const data = canvas.getContext('2d').getImageData(0, 0, width, height).data;
  const stride = width + 2, mask = new Uint8Array(stride * (height + 2));
  const histogram = new Uint32Array(256);
  let count = 0;
  for (let y0 = 0; y0 < height; y0 += 64) {
    for (let x0 = 0; x0 < width; x0 += 64) {
      histogram.fill(0);
      const endX = Math.min(x0 + 64, width), endY = Math.min(y0 + 64, height);
      for (let y = y0; y < endY; y++) {
        let p = (y + 1) * stride + x0 + 1, i = 4 * (y * width + x0);
        for (let x = x0; x < endX; x++, i += 4, p++) {
          const gray = (data[i] * 3 + data[i + 1] * 6 + data[i + 2]) / 10;
          const shade = 255 - Math.round((255 - gray) * data[i + 3] / 255);
          mask[p] = shade;
          histogram[shade]++;
        }
      }
      let samples = (endX - x0) * (endY - y0) * 0.8, paper = 0;
      while (samples > histogram[paper]) samples -= histogram[paper++];
      const limit = Math.max(70, Math.min(232, paper - 22));
      for (let y = y0; y < endY; y++) {
        const row = (y + 1) * stride + 1;
        for (let i = row + x0; i < row + endX; i++) {
          mask[i] = mask[i] < limit ? 1 : 0;
          count += mask[i];
        }
      }
    }
  }
  return { mask, stride, count };
}

// Keep a one-pixel margin of white around the page. Using the whole connected
// outline avoids proposing a field per cell of a ruled table. A one-pixel gap
// is bridged only when the stroke continues straight on both sides.
function outlines(mask, stride, count, inspect) {
  const stack = new Uint32Array(count);
  const near = [-1, 1, -stride, stride, -stride - 1, -stride + 1, stride - 1, stride + 1];
  for (let i = stride; i < mask.length - stride; i++) {
    if (mask[i] !== 1) continue;
    let n = 0, left = stride, top = Infinity, right = 0, bottom = 0;
    stack[n++] = i;
    mask[i] = 2;
    while (n) {
      const p = stack[--n], x = p % stride - 1, y = Math.floor(p / stride) - 1;
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
      for (let j = 0; j < near.length; j++) {
        const step = near[j];
        let k = p + step;
        if (!mask[k] && j < 4 && mask[p - step] && mask[k + 2 * step]) k += step;
        if (mask[k] !== 1) continue;
        mask[k] = 2;
        stack[n++] = k;
      }
    }
    if (right - left >= 4 && inspect(left, top, right + 1, bottom + 1)) break;
  }
}

// Ignore a few isolated specks but reject handwriting, printed values, strokes
// through a box, and text sitting on a line.
function blank(mask, stride, left, top, right, bottom) {
  let marks = 0;
  for (let y = top; y < bottom; y++) {
    const row = (y + 1) * stride + 1;
    for (let i = row + left; i < row + right; i++) {
      if (!mask[i]) continue;
      if ((mask[i + 1] || mask[i + stride] || mask[i + stride + 1] || mask[i + stride - 1]) && ++marks >= 4) return false;
    }
  }
  return true;
}

function solidEdge(mask, start, along, depth, length, thickness) {
  let hits = 0;
  for (let n = 0; n < length; n++, start += along) {
    for (let j = 0; j < thickness; j++) {
      if (mask[start + j * depth]) { hits++; break; }
    }
  }
  return hits >= 0.87 * length;
}

function labels(items) {
  const out = [];
  for (const item of items.slice(0, 5000)) {
    const { x, y, w, h } = item;
    if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) continue;
    const text = String(item.text ?? '').slice(0, 128).normalize('NFC')
      .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
      .replace(/^[\s☐□▢*]+|[\s:：….·_＿*]+$/gu, '').replace(/\s+/g, ' ');
    if (!text) continue;
    // A PDF can position each letter separately. Join only neighbouring
    // fragments on the same baseline, without merging adjacent form columns.
    const prev = out[out.length - 1];
    const gap = prev && x - prev.x - prev.w;
    if (prev && gap >= -0.5 && gap <= Math.min(h * 0.35, 4) &&
        Math.abs(prev.y - y) < 1.5 && Math.abs(prev.h - h) < 2 && prev.text.length < 40) {
      prev.text += (gap > h * 0.16 ? ' ' : '') + text;
      prev.w = x + w - prev.x;
    } else out.push({ x, y, w, h, text });
  }
  return out;
}

function nameField(field, items) {
  let best = Infinity;
  const { x, y, w, h, kind } = field;
  for (const item of items) {
    const gapLeft = x - item.x - item.w, gapRight = item.x - x - w, gapTop = y - item.y - item.h;
    const dy = Math.abs(item.y + item.h / 2 - y - h / 2);
    if (gapLeft < -2 && gapRight < -2 && gapTop < -2 && item.y < y + h - 2) return false;
    if (item.text.length > 40) continue;
    let score = Infinity;
    if (dy <= Math.max(h, item.h) * 0.6) {
      if (gapLeft >= -2 && gapLeft < 64) score = gapLeft + dy + (kind === 'checkbox' ? 12 : 0);
      if (kind === 'checkbox' && gapRight >= -2 && gapRight < 24) score = gapRight + dy;
    }
    if (gapTop >= -1 && gapTop <= 14 && Math.abs(item.x - x) < 20)
      score = Math.min(score, 24 + gapTop + Math.abs(item.x - x));
    if (score < best) { best = score; field.name = item.text; }
  }
  return true;
}

export function detectFields(canvas, { W, H, textItems = [] }) {
  const { width, height } = canvas;
  if (![W, H, width, height].every(n => Number.isFinite(n) && n > 0)
      || width * height > maxPixels || width > 16384 || height > 16384) return [];
  const { mask, stride, count } = inkMask(canvas);
  if (!count || count > width * height * 0.4) return [];
  const sx = width / W, sy = height / H, fields = [], items = labels(textItems);
  outlines(mask, stride, count, (left, top, right, bottom) => {
    const dx = right - left, dy = bottom - top;
    const x = left / sx, y = top / sy, w = dx / sx, h = dy / sy;
    if (x < 1 || y < 1 || right >= width - 1 || bottom >= height - 1 || w < 7 || h > 60) return;
    let field;
    if (h <= Math.min(4.5, 2.5 + w * 0.012) && w >= 30 && w <= Math.min(W * 0.74, 380)) {
      const head = top - Math.round(15 * sy);
      if (head < 0 || !blank(mask, stride, left, head, right, top)) return;
      field = { x, y: head / sy, w, h: (top - head) / sy, kind: 'text' };
    } else {
      const check = w <= 26 && h <= 26 && w / h >= 0.86 && w / h <= 1.16;
      if (h < 7 || (!check && (w < 23 || w / h < 1.35))) return;
      const mx = Math.min(Math.floor(dx / 4), Math.ceil(2.5 * sx));
      // A slightly skewed scan can shift a long rule by a few pixels.
      const my = Math.min(Math.floor(dy / (check ? 4 : 3)), Math.ceil(Math.min(4.5, 2.5 + w * 0.012) * sy));
      const p = (top + 1) * stride + left + 1;
      if (!solidEdge(mask, p, 1, stride, dx, my) ||
          !solidEdge(mask, p + (dy - 1) * stride, 1, -stride, dx, my) ||
          !solidEdge(mask, p, stride, 1, dy, mx) ||
          !solidEdge(mask, p + dx - 1, stride, -1, dy, mx) ||
          !blank(mask, stride, left + mx, top + my, right - mx, bottom - my)) return;
      field = { x: x + 0.5, y: y + 0.5, w: w - 1, h: h - 1, kind: check ? 'checkbox' : 'text' };
    }
    if (nameField(field, items)) fields.push(field);
    return fields.length >= maxCandidates;
  });
  return fields.sort((a, b) => a.y - b.y || a.x - b.x);
}
