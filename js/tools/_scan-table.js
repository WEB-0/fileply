import { renderPage } from '../core/pdf.js';

// Detect long horizontal/vertical dark runs on white paper in viewport units.
// Clear the rules on the temporary OCR canvas only, keeping the PDF untouched.
function rasterRules(canvas) {
  const ctx = canvas.getContext('2d'),
    { width, height } = canvas;
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const scale = canvas._pt.scale;
  const output = [];
  for (const axis of [0, 1]) {
    const across = axis === 0 ? width : height,
      along = axis === 0 ? height : width;
    const threshold = Math.max(24, Math.ceil(scale * (axis === 0 ? 18 : 32)));
    const runs = [];
    for (let p = 0; p < across; p++) {
      let start = -1;
      for (let k = 0; k <= along; k++) {
        const i = (axis === 0 ? k * width + p : p * width + k) * 4;
        if (k < along && pixels[i] + pixels[i + 1] + pixels[i + 2] < 505) {
          if (start < 0) start = k;
        } else if (start >= 0) {
          if (k - start >= threshold) {
            const last = runs.at(-1);
            if (last && last.end === p - 1 && Math.abs(last.min - start) < 4 && Math.abs(last.max - k) < 4)
              last.end = p;
            else runs.push({ first: p, end: p, min: start, max: k });
            if (runs.length > 2400) return [];
          }
          start = -1;
        }
      }
    }
    for (const { first, end, min, max } of runs) {
      const thickness = end - first + 1;
      if (thickness > 4 * scale) continue;
      output.push({ axis, pos: (first + end) / 2 / scale, min: min / scale, max: max / scale });
    }
  }
  ctx.fillStyle = 'white';
  for (const { axis, pos, min, max } of output) {
    const delta = (max - min) * scale;
    if (axis === 0) ctx.fillRect(pos * scale - 2 * scale, min * scale, 4 * scale, delta);
    else ctx.fillRect(min * scale, pos * scale - 2 * scale, delta, 4 * scale);
  }
  return output;
}

export async function scanTable(doc, n, reader, detect) {
  const canvas = await renderPage(doc, n, { dpi: 200, maxPixels: 6500000 });
  try {
    const segments = detect ? rasterRules(canvas) : [];
    const scale = canvas._pt.scale;
    const lines = await reader.read(canvas);
    const items = lines
      .flat()
      .filter((w) => w.confidence >= 25)
      .map((w) => ({
        str: w.str,
        x: w.x0 / scale,
        x1: w.x1 / scale,
        y: w.y1 / scale,
        size: (w.y1 - w.y0) / scale,
      }));
    return { segments, items };
  } finally {
    canvas.width = canvas.height = 0;
  }
}
