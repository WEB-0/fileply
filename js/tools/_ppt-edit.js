import { pageItems } from './_cv-text.js';
import { renderPage } from '../core/pdf.js';

// Keep the entire page as an image when the canvas and text layer disagree.
// Suppression applies only to this private second render, never to other canvases.
export async function editableLayer(doc, n, original, box) {
  if (original.width * original.height > 8500000) return null;
  const page = await doc.getPage(n);
  const { items, width } = await pageItems(page);
  if (
    !items.length ||
    items.length > 900 ||
    items.some((i) => i.angled || i.x1 <= i.x || /[\uFFFD\uE000-\uF8FF]/.test(i.str))
  )
    return null;
  const { fnArray, argsArray } = await page.getOperatorList();
  const { OPS } = window.pdfjsLib;
  if (
    fnArray.some(
      (op, i) =>
        (op === OPS.setTextRenderingMode && argsArray[i][0] !== 0) ||
        op === OPS.beginGroup ||
        op === OPS.beginMarkedContentProps,
    )
  )
    return null;

  const scale = original._pt.scale;
  const bg = await renderPage(doc, n, { scale, omitText: true });
  try {
    const pixels = (c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    const a = pixels(original),
      b = pixels(bg);
    const inch = box.w / width,
      text = [];
    let budget = 16000000;
    for (const { x, x1, y, size, str } of items) {
      const left = Math.floor(x * scale),
        right = Math.ceil(x1 * scale);
      const top = Math.max(0, Math.floor((y - size) * scale));
      const bottom = Math.min(bg.height, Math.ceil((y + size * 0.2) * scale));
      budget -= (right - left) * (bottom - top);
      if (budget < 0 || left < 0 || right > bg.width + 1 || y * scale > bg.height) return null;
      let peak = 0,
        color,
        count = 0;
      for (let row = top; row < bottom; row++)
        for (let col = left; col < Math.min(right, bg.width); col++) {
          const i = (row * bg.width + col) * 4;
          const diff = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
          if (diff > 30) count++;
          if (diff > peak) {
            peak = diff;
            color = Array.from(a.subarray(i, i + 3), (v) => v.toString(16).padStart(2, '0')).join('');
          }
        }
      if (count < Math.max(1, (right - left) * (bottom - top) * 0.012)) return null;
      text.push([
        str,
        {
          x: box.x + x * inch,
          y: box.y + Math.max(0, y - size * 0.96) * inch,
          w: (x1 - x) * inch,
          h: size * inch * 1.24,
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
    return { text, data: bg.toDataURL('image/jpeg', 0.92) };
  } finally {
    bg.width = bg.height = 0;
  }
}
