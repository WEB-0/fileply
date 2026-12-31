import { isolate } from './_ppt-objects.js';
import { pageItems } from './_cv-text.js';
import { renderPage } from '../core/pdf.js';

/** Text that is hidden, blended with what lies below it, or in a layer that can be switched off. */
export function hasUnsafeText({ fnArray, argsArray }, OPS) {
  const stack = [];
  let groups = 0,
    masked = false;
  return fnArray.some((op, i) => {
    const args = argsArray[i];
    if (op === OPS.beginGroup) groups++;
    else if (op === OPS.endGroup) groups--;
    else if (op === OPS.save) stack.push(masked);
    else if (op === OPS.restore) masked = stack.pop() ?? false;
    else if (op === OPS.setGState) for (const [key, value] of args[0]) if (key === 'SMask') masked = !!value;
    return (
      (op === OPS.showText && (groups > 0 || masked)) ||
      // Mode 2 also draws the outline of the letters. Hangul makes them bold that way.
      (op === OPS.setTextRenderingMode && args[0] !== 0 && args[0] !== 2) ||
      (op === OPS.beginMarkedContentProps && args?.[0] === 'OC')
    );
  });
}

// Keep the entire page as an image when the canvas and text layer disagree.
// Suppression applies only to this private second render, never to other canvases.
export async function editableLayer(doc, n, original, box, objects = true) {
  if (original.width * original.height > 14000000) return null;
  const page = await doc.getPage(n);
  const { items, width } = await pageItems(page);
  if (
    (!items.length && !objects) ||
    items.length > 900 ||
    items.some((i) => i.unsupported || i.advance <= 0)
  )
    return null;
  const ops = await page.getOperatorList();
  if (hasUnsafeText(ops, window.pdfjsLib.OPS)) return null;

  const scale = original._pt.scale;
  const bg = await renderPage(doc, n, { scale, omitText: true });
  try {
    // Fields and boxes on top of the page keep what was typed into them.
    for (const { subtype, hidden, noView, rect } of await page.getAnnotations()) {
      if (hidden || noView || !['Widget', 'FreeText', 'Stamp'].includes(subtype)) continue;
      const [ax, ay, bx, by] = page.getViewport({ scale }).convertToViewportRectangle(rect).map(Math.round);
      const area = [Math.min(ax, bx), Math.min(ay, by), Math.abs(ax - bx), Math.abs(ay - by)];
      if (area[2] && area[3]) bg.getContext('2d').drawImage(original, ...area, ...area);
    }
    const inch = box.w / width,
      written = [],
      text = [];
    let budget = 24000000,
      drawn = 0;
    for (const item of items) {
      const { str, origin, angle, size, advance } = item;
      const cos = Math.cos(angle),
        sin = Math.sin(angle);
      const position = (u, v) => [origin[0] + u * cos - v * sin, origin[1] + u * sin + v * cos];
      const corners = [
        position(0, -size),
        position(advance, -size),
        position(0, size * 0.2),
        position(advance, size * 0.2),
      ];
      const xx = corners.map(([x]) => x * scale),
        yy = corners.map(([, y]) => y * scale);
      const left = Math.max(0, Math.floor(Math.min(...xx))),
        right = Math.min(bg.width, Math.ceil(Math.max(...xx)));
      const top = Math.max(0, Math.floor(Math.min(...yy))),
        bottom = Math.min(bg.height, Math.ceil(Math.max(...yy)));
      const w = right - left,
        h = bottom - top;
      if (w <= 0 || h <= 0 || (budget -= w * h) < 0) return null;
      // Letters across the edge of the page would reach out of the slide, and a sign without a code of its own means
      // nothing in another font. Both stay pictures.
      const room = size * scale * 0.25;
      if (
        Math.min(...xx, ...yy) < -room ||
        Math.max(...xx) > bg.width + room ||
        Math.max(...yy) > bg.height + room ||
        /[\uFFFD\uE000-\uF8FF]/.test(str)
      ) {
        bg.getContext('2d').drawImage(original, left, top, w, h, left, top, w, h);
        drawn += str.length;
        continue;
      }
      const pixels = (c) => c.getContext('2d').getImageData(left, top, w, h).data;
      const a = pixels(original),
        b = pixels(bg);
      let peak = 0,
        color,
        count = 0;
      for (let i = 0; i < a.length; i += 4) {
        const diff = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
        if (diff > 30) count++;
        if (diff > peak) {
          peak = diff;
          color = Array.from(a.subarray(i, i + 3), (v) => v.toString(16).padStart(2, '0')).join('');
        }
      }
      // A letter that is drawn as a picture, such as a coloured check mark, stays in the background.
      if (!count) {
        drawn += str.length;
        continue;
      }
      // Hardly any trace of the letters: most of them are hidden. A full stop or a dot has no more to show.
      if (/[\p{L}\p{N}]/u.test(str) && count < advance * size * scale * scale * 0.014) return null;
      written.push(item);
      // PPT rotates about the shape centre, PDF about the first baseline point.
      const [cx, cy] = position(advance / 2, -0.34 * size);
      text.push([
        str,
        {
          x: box.x + (cx - advance / 2) * inch,
          y: box.y + (cy - size * 0.62) * inch,
          w: advance * inch,
          h: size * inch * 1.24,
          rotate: ((angle * 180) / Math.PI + 360) % 360,
          fontSize: size * inch * 72,
          fontFace: /[가-힣]/.test(str) ? 'Malgun Gothic' : 'Arial',
          color,
          margin: 0,
          wrap: false,
          valign: 'top',
          align: 'left',
          fit: 'shrink',
        },
      ]);
    }
    if (drawn > written.reduce((sum, { str }) => sum + str.length, 0) / 4) return null;
    const result = objects ? await isolate(page, ops, written, text, bg, box, inch) : { text };
    if (!text.length && !result.parts?.length) return null;
    return { ...result, data: bg.toDataURL('image/jpeg', 0.92) };
  } finally {
    bg.width = bg.height = 0;
  }
}

// For scans, replace only high-confidence words surrounded by flat, light
// paper. Keep low-confidence regions, pictures and complex backgrounds intact.
export async function scannedLayer(canvas, box, reader, n) {
  const key = n + '/' + canvas.width;
  if (!reader.pages.has(key)) reader.pages.set(key, await reader.read(canvas));
  const lines = reader.pages.get(key);
  const inch = box.w / canvas.width;
  const ctx = canvas.getContext('2d');
  const text = [],
    masks = [];
  let remaining = 10000000;
  for (const line of lines) {
    for (const { str, x0, y0, x1, y1, confidence } of line) {
      const w = x1 - x0,
        h = y1 - y0;
      if (
        !(confidence >= 75) ||
        h < 6 ||
        w < 3 ||
        x0 < 2 ||
        y0 < 2 ||
        x1 + 2 > canvas.width ||
        y1 + 2 > canvas.height ||
        text.length >= 850
      )
        continue;
      remaining -= (w + 4) * (h + 4);
      if (remaining < 0) break;
      const { data } = ctx.getImageData(x0 - 2, y0 - 2, w + 4, h + 4);
      let dark = 255,
        light = 0,
        samples = 0,
        min = 255,
        max = 0,
        ink = 0;
      for (let y = 0; y < h + 4; y++)
        for (let x = 0; x < w + 4; x++) {
          const i = (y * (w + 4) + x) * 4;
          const v = (data[i] + data[i + 1] + data[i + 2]) / 3;
          if (x === 0 || x === w + 3 || y === 0 || y === h + 3) {
            min = Math.min(min, v);
            max = Math.max(max, v);
            light += v;
            samples++;
          } else {
            if (v < 150) ink++;
            dark = Math.min(dark, v);
          }
        }
      if (min < 207 || max - min > 28 || dark > 145 || ink < w * h * 0.025 || ink > w * h * 0.72) continue;
      masks.push([x0 - 1, y0 - 1, w + 2, h + 2, Math.round(light / samples)]);
      text.push([
        str,
        {
          x: box.x + x0 * inch,
          y: box.y + (y0 - 0.17 * h) * inch,
          w: w * inch,
          h: h * 1.45 * inch,
          fontSize: 72 * h * inch * (/[가-힣]/.test(str) ? 1.06 : 1.21),
          fontFace: /[가-힣]/.test(str) ? 'Malgun Gothic' : 'Arial',
          color: Math.round(dark).toString(16).padStart(2, '0').repeat(3),
          align: 'left',
          margin: 0,
          wrap: false,
          fit: 'shrink',
          valign: 'top',
        },
      ]);
    }
  }
  if (!text.length) return null;
  for (const [x, y, w, h, v] of masks) {
    ctx.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
    ctx.fillRect(x, y, w, h);
  }
  return { text, data: canvas.toDataURL('image/jpeg', 0.93), recognized: true };
}
