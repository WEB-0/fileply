// Letters and table lines of scanned pages.
import { renderPage } from '../core/pdf.js';
import { uiText } from '../lang.js';

const LONG = 60;       // points. A shorter line can be the stroke of a large letter.

/** Dark runs across or down the page. A light line counts if the paper on both sides is lighter. */
function darkRuns(canvas, shortest) {
  const { width, height } = canvas, { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
  const thickest = 4 * canvas._pt.scale, tone = new Uint16Array(width * height), runs = [];
  for (let i = 0, k = 0; k < tone.length; i += 4, k++) tone[k] = data[i] + data[i + 1] + data[i + 2];
  for (const axis of [0, 1]) {
    const [across, along] = axis === 0 ? [width, height] : [height, width];
    const side = axis === 0 ? 1 : width, next = axis === 0 ? width : 1, off = 4 * side;
    const found = [];
    for (let p = 0; p < across; p++) {
      let start = -1;
      for (let k = 0, i = p * side; k <= along; k++, i += next) {
        const value = k < along ? tone[i] : 765;
        if (value < 505 || value < 660 && p >= 4 && p < across - 4 && tone[i - off] - value > 90 && tone[i + off] - value > 90) {
          if (start < 0) start = k;
        } else if (start >= 0) {
          if (k - start >= shortest) {
            const last = found.at(-1);
            if (last && last.end === p - 1 && Math.abs(last.min - start) < 4 && Math.abs(last.max - k) < 4) last.end = p;
            else found.push({ axis, first: p, end: p, min: start, max: k });
            if (found.length > 12000) return [];
          }
          start = -1;
        }
      }
    }
    runs.push(...found.filter((run) => run.end - run.first < thickest));
  }
  return runs;
}

/**
 * A page is seldom scanned quite straight, and its lines then come in steps. Find the turn at which
 * most of them fall onto one another → how far a line drops per pixel.
 */
function tiltOf(runs, width) {
  const score = (tilt) => {
    const lines = new Map();
    for (const { axis, first, end, min, max } of runs) {
      const pos = (first + end) / 2 + (min + max) / 2 * (axis === 0 ? tilt : -tilt), key = Math.round(pos) * 2 + axis;
      lines.set(key, (lines.get(key) ?? 0) + max - min);
    }
    return { tilt, sum: [...lines.values()].reduce((sum, length) => sum + length ** 2, 0), longest: Math.max(...lines.values()) };
  };
  if (!runs.length) return 0;
  const straight = score(0);
  let best = straight;
  for (let step = 1; step <= 60; step++) for (const tilt of [step / 2000, -step / 2000]) {
    const found = score(tilt);
    if (found.sum > best.sum) best = found;
  }
  return best.sum > straight.sum * 1.2 && best.longest > width / 4 ? best.tilt : 0;
}

function straighten(canvas, tilt) {
  const { width, height } = canvas, copy = document.createElement('canvas'), ctx = copy.getContext('2d');
  copy.width = width;
  copy.height = height;
  copy._pt = canvas._pt;
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, width, height);
  ctx.rotate(-tilt);
  ctx.drawImage(canvas, 0, 0);
  ctx.resetTransform();
  canvas.width = canvas.height = 0;
  return copy;
}

/** Put the pieces of each line together. */
function wholeLines(runs) {
  const lines = [];
  for (const { axis, first, end, min, max } of runs.sort((a, b) => a.axis - b.axis || a.first - b.first)) {
    const last = lines.at(-1), part = { first, end, min, max };
    if (last && last.axis === axis && first - last.end <= 2) {
      last.end = Math.max(last.end, end);
      last.parts.push(part);
    } else lines.push({ axis, end, parts: [part] });
  }
  return lines.flatMap(({ axis, parts }) => {
    const joined = [];
    for (const part of parts.sort((a, b) => a.min - b.min)) {
      const last = joined.at(-1);
      if (last && part.min - last.max <= 5) {
        last.max = Math.max(last.max, part.max);
        last.first = Math.min(last.first, part.first);
        last.end = Math.max(last.end, part.end);
      } else joined.push({ axis, ...part });
    }
    return joined.map((line) => ({ ...line, pos: (line.first + line.end) / 2 }));
  });
}

/** Lines of a table or form. A short one has to reach from one of them to another. */
function rulesAmong(lines, long) {
  const rules = lines.filter(({ min, max }) => max - min >= long);
  let rest = lines.filter((line) => !rules.includes(line));
  const ends = (line, at) => rules.some((other) => other.axis !== line.axis && Math.abs(other.pos - at) < 6 && other.min < line.pos + 6 && other.max > line.pos - 6);
  for (let found = [0]; found.length;) {
    found = rest.filter((line) => ends(line, line.min) && ends(line, line.max));
    rules.push(...found);
    rest = rest.filter((line) => !found.includes(line));
  }
  return rules;
}

/** Take the lines off the drawn page, because the engine reads them as letters. The PDF stays as it is. */
function takeRules(canvas) {
  const { scale } = canvas._pt;
  const tilt = tiltOf(darkRuns(canvas, 18 * scale), canvas.width);
  const page = tilt ? straighten(canvas, tilt) : canvas, ctx = page.getContext('2d');
  const lines = rulesAmong(wholeLines(darkRuns(page, 12 * scale)), LONG * scale);
  ctx.fillStyle = 'white';
  for (const { axis, first, end, min, max } of lines) {
    const wide = end - first + 5, length = max - min + 4;
    if (axis === 0) ctx.fillRect(first - 2, min - 2, wide, length);
    else ctx.fillRect(min - 2, first - 2, length, wide);
  }
  return { page, segments: lines.map(({ axis, pos, min, max }) => ({ axis, pos: pos / scale, min: min / scale, max: max / scale })) };
}

async function scanTable(doc, n, reader, detect) {
  const key = n + (detect ? '+' : '');
  if (!reader.pages.has(key)) {
    const canvas = await renderPage(doc, n, { dpi: 200, maxPixels: 6500000 }), { scale } = canvas._pt;
    const { page, segments } = detect ? takeRules(canvas) : { page: canvas, segments: [] };
    try {
      // What is left of a line looks like one of these.
      const items = (await reader.read(page)).flat().filter((w) => !detect || !/^[_|ㅣ]+$/.test(w.str)).map((w) => ({
        str: w.str,
        x: w.x0 / scale,
        x1: w.x1 / scale,
        y: w.base / scale,
        size: w.height / scale,
      }));
      reader.pages.set(key, { segments, items });
    } finally {
      page.width = page.height = 0;
    }
  }
  return reader.pages.get(key);
}

/**
 * Read the scanned pages of an export → Map of page number → { items, segments }.
 * Two at a time on a computer that has the room for it.
 */
export async function scanTables(doc, numbers, reader, detect, progress) {
  const compact = matchMedia('(max-width: 800px), (pointer: coarse)').matches || navigator.deviceMemory <= 4;
  const pair = !compact && numbers.length >= 3 && navigator.hardwareConcurrency >= 4;
  const found = new Map();
  let next = 0, failure;
  const work = async () => {
    try {
      while (!failure && next < numbers.length) {
        progress(found.size / numbers.length, uiText`${found.size + 1} / ${numbers.length}쪽 글자 읽는 중`);
        const n = numbers[next++];
        found.set(n, await scanTable(doc, n, reader, detect));
      }
    } catch (error) { failure ??= error; }
  };
  // Pages already begun have to end before the engine is closed.
  await Promise.all(pair ? [work(), work()] : [work()]);
  if (failure) throw failure;
  return found;
}
