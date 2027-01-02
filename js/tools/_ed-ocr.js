// OCR returns suggestions only. The editor owns the original PDF and decides
// which regions to replace after the user has checked them.
import { english, localize } from '../lang.js';
import { rotateCanvas } from '../core/image.js';
import { renderPage } from '../core/pdf.js';
import { lib } from '../core/libs.js';
import { UserError, tick } from '../core/files.js';
import { detectFields } from './_ed-detect.js';
import { defaultModel, languagesFor } from './_ocr-languages.js';
import { readCells } from './_ocr-page.js';
import { linesIn } from './_pdf-text.js';
import { withoutFills, withoutRules } from './_scan-table.js';
import { readUpright } from './_upright.js';

const t = (ko, en) => english ? localize(en) : ko;
const clamp = (v, low, high) => Math.max(low, Math.min(v, high));
const clean = text => String(text || '').normalize('NFC').replace(/[\s\u0000-\u001f\u007f]+/gu, ' ').trim();
const hex = rgb => '#' + rgb.map(n => Math.round(n).toString(16).padStart(2, '0')).join('');
const release = c => { c.width = c.height = 0; };
const terminate = async worker => {
  try { await worker.terminate(); } catch { /* already stopped */ }
};
const stopped = () => new DOMException('Stopped', 'AbortError');
const check = signal => { if (signal?.aborted) throw stopped(); };

// Worker creation can finish after the dialog was closed. Release that worker
// as well. Terminating an active recognition job need not resolve its promise.
function abortable(work, signal, discard) {
  if (!signal) return work;
  return new Promise((resolve, reject) => {
    const abort = () => reject(stopped());
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
    Promise.resolve(work).then(value => {
      signal.removeEventListener('abort', abort);
      if (signal.aborted) discard?.(value);
      else resolve(value);
    }, error => {
      signal.removeEventListener('abort', abort);
      reject(error);
    });
  });
}

// Korean OCR often reports several word boxes for one word. Prefer the line's
// spacing when its characters match. Split large horizontal gaps independently
// so an edit never puts one solid rectangle over adjacent form columns.
function lineRegions(line) {
  const valid = [];
  const source = clean(line.text);
  for (const word of line.words?.length ? line.words : [line]) {
    const text = clean(word.text), box = word.bbox;
    if (!text || !box || ![box.x0, box.y0, box.x1, box.y1].every(Number.isFinite)
        || box.x1 <= box.x0 || box.y1 <= box.y0) continue;
    valid.push({ ...box, text, confidence: clamp(Number(word.confidence ?? line.confidence) || 0, 0, 100) });
  }
  if (!valid.length) return [];
  const heights = valid.map(w => w.y1 - w.y0).sort((a, b) => a - b);
  const unit = heights[Math.floor((heights.length - 1) / 2)];
  const spaces = new Set();
  let compact = '';
  for (const c of source) {
    if (c === ' ') spaces.add(compact.length);
    else compact += c;
  }
  const exact = compact === valid.map(w => w.text.replaceAll(' ', '')).join('');
  const regions = [];
  let group, offset = 0;
  for (const word of valid) {
    const gap = group ? word.x0 - group.x1 : Infinity;
    if (!group || gap > unit * 1.35 || word.y0 > group.y1 || word.y1 < group.y0) {
      group = { x0: word.x0, x1: word.x1, y0: word.y0, y1: word.y1, text: '', score: 0, count: 0 };
      regions.push(group);
    } else {
      const cjk = /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
      const spaced = exact ? spaces.has(offset) :
        gap > unit * (cjk.test(group.text.at(-1) + word.text[0]) ? 0.24 : 0.11);
      if (spaced) group.text += ' ';
    }
    group.text += word.text;
    group.x0 = Math.min(group.x0, word.x0);
    group.x1 = Math.max(group.x1, word.x1);
    group.y0 = Math.min(group.y0, word.y0);
    group.y1 = Math.max(group.y1, word.y1);
    const weight = word.text.replaceAll(' ', '').length;
    group.score += word.confidence * weight;
    group.count += weight;
    offset += weight;
  }
  return regions;
}

// The dominant color in a thin border estimates the paper, even when a rule
// crosses the region. A quantized histogram tolerates JPEG noise and shading.
function paper(data, w, h, pad) {
  const bins = new Map();
  let best;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (pad && x === pad && y >= pad && y < h - pad) x = w - pad;
      const i = (y * w + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      if (!bins.has(key)) bins.set(key, [0, 0, 0, 0]);
      const bin = bins.get(key);
      bin[0] += r; bin[1] += g; bin[2] += b; bin[3]++;
      if (!best || bin[3] > best[3]) best = bin;
    }
  }
  return best.slice(0, 3).map(sum => Math.round(sum / best[3]));
}

function describe(region, canvas, ctx, scratch, scale) {
  const { text, count, score } = region;
  const pad = clamp(Math.round((region.y1 - region.y0) * 0.12), 2, 12);
  const left = Math.max(0, Math.floor(region.x0) - pad), top = Math.max(0, Math.floor(region.y0) - pad);
  const width = Math.min(canvas.width, Math.ceil(region.x1) + pad) - left;
  const height = Math.min(canvas.height, Math.ceil(region.y1) + pad) - top;
  if (width < 2 || height < 2) return null;
  // Keep pixel reads small even for oversized headings or bad OCR bounds.
  const factor = Math.min(1, 1800 / width, 360 / height);
  const w = Math.max(1, Math.round(width * factor)), h = Math.max(1, Math.round(height * factor));
  let reader = ctx;
  if (factor < 1) {
    scratch.width = w; scratch.height = h;
    reader = scratch.getContext('2d', { willReadFrequently: true });
    reader.drawImage(canvas, left, top, width, height, 0, 0, w, h);
  }
  const pixels = reader.getImageData(factor < 1 ? 0 : left, factor < 1 ? 0 : top, w, h).data;
  const margin = Math.max(1, Math.round(pad * factor));
  const bg = paper(pixels, w, h, Math.min(margin, Math.floor(Math.min(w, h) / 2)));
  const distance = i => Math.max(Math.abs(pixels[i] - bg[0]), Math.abs(pixels[i + 1] - bg[1]), Math.abs(pixels[i + 2] - bg[2]));
  const histogram = new Uint32Array(256);
  for (let i = 0; i < pixels.length; i += 4) histogram[distance(i)]++;
  // Estimate saturated ink from the strongest 3% of the region.
  let threshold = 255, total = 0;
  while (threshold > 24 && total + histogram[threshold] < w * h * 0.03) total += histogram[threshold--];
  let x0 = w, y0 = h, x1 = -1, y1 = -1, inkCount = 0;
  const ink = [0, 0, 0];
  const startX = Math.max(0, Math.floor((region.x0 - left) * w / width));
  const startY = Math.max(0, Math.floor((region.y0 - top) * h / height));
  const endX = Math.min(w, Math.ceil((region.x1 - left) * w / width));
  const endY = Math.min(h, Math.ceil((region.y1 - top) * h / height));
  for (let y = startY; y < endY; y++) {
    for (let x = startX; x < endX; x++) {
      const i = (y * w + x) * 4, d = distance(i);
      if (d < Math.max(22, threshold * 0.4)) continue;
      x0 = Math.min(x0, x); y0 = Math.min(y0, y);
      x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      if (d < threshold * 0.92) continue;
      inkCount++;
      for (let k = 0; k < 3; k++) ink[k] += pixels[i + k];
    }
  }
  if (!inkCount) return null;
  const extra = Math.max(1, Math.round(0.42 * scale));
  const x = Math.max(0, left + x0 * width / w - extra);
  const y = Math.max(0, top + y0 * height / h - extra);
  const right = Math.min(canvas.width, left + (x1 + 1) * width / w + extra);
  const bottom = Math.min(canvas.height, top + (y1 + 1) * height / h + extra);
  const metrics = ctx.measureText(text);
  const glyphHeight = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent;
  const size = Math.min((y1 - y0 + 1) * height / h / (glyphHeight || 85),
    (right - x) / Math.max(1, metrics.width)) * 100 / scale;
  return { x: x / scale, y: y / scale, w: (right - x) / scale, h: (bottom - y) / scale,
    text, confidence: Math.round(score / count), fill: hex(bg),
    color: hex(ink.map(sum => sum / inkCount)), size: clamp(size, 4, 200) };
}

// A blank outline can be read as a character or cause the adjacent label to
// disappear. Suppress it only on the temporary bitmap sent to the recognizer.
function clearBlanks(canvas, scratch) {
  const {width:W,height:H,scale} = canvas._pt;
  const s = Math.min(2,scale,Math.sqrt(4e6/(W*H)));
  scratch.width = Math.max(1,Math.round(W*s));
  scratch.height = Math.max(1,Math.round(H*s));
  scratch.getContext('2d',{willReadFrequently:true}).drawImage(canvas,0,0,scratch.width,scratch.height);
  const blanks = detectFields(scratch,{W,H});
  release(scratch);
  if (!blanks.length) return;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  for (const b of blanks) {
    ctx.fillRect((b.x-2)*scale,(b.y-2)*scale,(b.w+4)*scale,(b.h+4)*scale);
  }
}

// Large headings sometimes come back as two competing, nearly identical
// rectangles. Read those regions as single lines, never display both copies.
async function resolveOverlaps(lines, canvas, worker, signal) {
  const kept = [];
  let retries = 0;
  for (const line of lines) {
    const box = line.bbox, prev = kept.at(-1), before = prev?.bbox;
    if (!box || !before) { kept.push(line); continue; }
    const dy = Math.min(box.y1,before.y1)-Math.max(box.y0,before.y0);
    const dx = Math.min(box.x1,before.x1)-Math.max(box.x0,before.x0);
    if (dy < .65*Math.min(box.y1-box.y0,before.y1-before.y0) ||
        dx < .65*Math.min(box.x1-box.x0,before.x1-before.x0)) { kept.push(line); continue; }
    if (line.confidence>prev.confidence) kept[kept.length-1] = line;
    if (retries>=4 || !worker.setParameters) continue;
    check(signal);
    if (!retries++) await abortable(worker.setParameters({tessedit_pageseg_mode:'7'}),signal);
    const pad = Math.max(4,Math.ceil(dy*.18));
    const left = Math.max(0,Math.min(box.x0,before.x0)-pad);
    const top = Math.max(0,Math.min(box.y0,before.y0)-pad);
    const width = Math.min(canvas.width,Math.max(box.x1,before.x1)+pad)-left;
    const height = Math.min(canvas.height,Math.max(box.y1,before.y1)+pad)-top;
    const retry = await abortable(worker.recognize(canvas,{rectangle:{left,top,width,height}},
      { blocks:true,text:true,hocr:false,tsv:false }),signal);
    const better = retry.data.lines?.[0];
    if (better?.text.trim() && better.confidence>kept.at(-1).confidence) kept[kept.length-1] = better;
  }
  return kept;
}

// Between the lines of a table, the recognizer sees no letters at all. Read such a
// page without them, and cell by cell. Its lines come back as those of any other.
async function readTables(flat, look) {
  const { turn, blocks, place } = await readCells(flat, look);
  const wordOf = ({ str, confidence, x, x1, top, bottom }) => {
    const [middle, line] = place((x + x1) / 2, (top + bottom) / 2), w = (x1 - x) * flat.dense / 2, h = (bottom - top) * flat.dense / 2;
    return { text: str, confidence, bbox: { x0: middle - w, x1: middle + w, y0: line - h, y1: line + h } };
  };
  return { turn, lines: linesIn(blocks).map(({ text, items }) => ({ text, words: items.map(wordOf) })) };
}

export async function recognizePage(doc, pageNo, { lang = defaultModel, signal, progress = () => {} } = {}) {
  check(signal);
  const reading = t('글자와 위치를 인식하는 중…', 'Recognizing text and positions…');
  const preparing = t('글자 인식 자료를 준비하는 중…', 'Preparing OCR language data…');
  const compact = matchMedia('(max-width: 800px), (pointer: coarse)').matches || navigator.deviceMemory <= 4;
  let canvas, plain, worker, flat;
  const scratch = document.createElement('canvas');
  try {
    progress(0, t('인식할 쪽을 준비하는 중…', 'Preparing page…'));
    check(signal);
    const page = await abortable(doc.getPage(pageNo), signal);
    const viewport = page.getViewport({ scale: 1 });
    const scale = Math.min(300 / 72, (compact ? 6000 : 9000) / Math.max(viewport.width, viewport.height));
    check(signal);
    canvas = await abortable(renderPage(doc, pageNo, { scale, maxPixels: compact ? 8e6 : 12e6,
      annotationMode: window.pdfjsLib.AnnotationMode.DISABLE }), signal, release);
    check(signal);
    clearBlanks(canvas,scratch);
    flat = withoutRules(canvas,canvas._pt.scale);
    plain = flat ? canvas : withoutFills(canvas,canvas._pt.scale);
    let refining = false;
    progress(null, preparing);
    check(signal);
    const T = await abortable(lib.tesseract(), signal);
    check(signal);
    try {
      worker = await abortable(T.createWorker(languagesFor(lang), 1, {
        logger: message => {
          if (signal?.aborted || refining) return;
          if (message.status === 'recognizing text') progress(0.1 + 0.8 * (message.progress || 0), reading);
        },
      }), signal, terminate);
    } catch {
      check(signal);
      throw new UserError(t('글자 인식 자료를 불러오지 못했습니다. 인터넷 연결을 확인하세요.',
        'Could not load OCR language data. Check your connection.'));
    }
    check(signal);
    if (worker.setParameters) await abortable(worker.setParameters({ tessedit_pageseg_mode: '6',
      user_defined_dpi: String(Math.max(70, Math.round(canvas._pt.scale * 72))) }), signal);
    check(signal);
    progress(0.1, reading);
    check(signal);
    const look = async page => (await abortable(worker.recognize(page, {},
      { blocks: true, text: true, hocr: false, tsv: false }), signal)).data;
    const upright = async () => {
      const { data, page, turn } = await readUpright(async (turn, page) => ({ page: page ? rotateCanvas(page, turn) : plain }), look);
      if (turn) release(page);
      return { turn, lines: data.lines || [] };
    };
    const { turn, lines: read } = await (flat ? readTables(flat, look) : upright());
    // What is edited runs across the page, so a page has to stand upright first.
    if (turn) {
      throw new UserError(t('이 쪽은 옆으로 눕거나 거꾸로 놓여 있습니다. ‘페이지 회전’ 도구로 바로 세워 저장한 뒤, 그 파일을 열어 주세요.',
        'This page lies on its side or upside down. Turn it with the Rotate pages tool, then open the saved file.'));
    }
    check(signal);
    refining = true;
    const lines = flat ? read : await resolveOverlaps(read,plain,worker,signal);
    await terminate(worker);
    worker = null;
    const regions = lines.flatMap(lineRegions);
    const results = [], ctx = canvas.getContext('2d');
    ctx.font = '100px "Pretendard Variable", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
    const fitting = t('글자색과 크기를 맞추는 중…', 'Matching ink and text size…');
    for (let i = 0; i < regions.length; i++) {
      if (i % 15 === 0) { progress(0.9 + i / regions.length * 0.1, fitting); await tick(); }
      check(signal);
      const value = describe(regions[i], canvas, ctx, scratch, canvas._pt.scale);
      if (value) results.push(value);
    }
    check(signal);
    progress(1, t('글자 인식 완료', 'OCR complete'));
    return results;
  } catch (e) {
    check(signal);
    throw e;
  } finally {
    if (worker) await terminate(worker);
    if (flat) release(flat.page);
    if (plain) release(plain);
    if (canvas) release(canvas);
    release(scratch);
  }
}
