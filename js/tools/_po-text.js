// Match PDF.js text runs to complete show-text operands in the page's own
// content stream. Only edit when both independent views agree on every glyph.
// Standalone export copies patched pages. Inline edits retain the existing catalog.
import { newPdf, loadPdf, openDoc, savePdf, koreanFont, color, readOutline, setOutline } from '../core/pdf.js';
import { UserError, tick } from '../core/files.js';
import { english, localize } from '../lang.js';

const t = (ko, en) => english ? localize(en) : ko;
const unsupported = () => new UserError(t('복잡한 글자 배치로 이 쪽을 안전하게 수정할 수 없습니다.',
  'The text layout on this page cannot be safely edited.'));
// Chromium marks some printed spaces with /ActualText ( ) and glyph 01.
// PDF.js exposes that placeholder as U+0001.
const compact = s => s.normalize('NFKC').replace(/[\s\u0001]+/gu, '');
const limit = 12 * 1024 * 1024;

function pageContent(page) {
  const L = window.PDFLib;
  const obj = page.node.Contents();
  if (!obj) return new Uint8Array();
  const all = obj instanceof L.PDFArray ? obj.asArray() : [obj];
  const parts = [];
  let length = 0;
  for (const entry of all) {
    const stream = page.doc.context.lookup(entry);
    if (!(stream instanceof L.PDFRawStream) || stream.contents.length > limit) throw unsupported();
    const decoder = L.decodePDFRawStream(stream);
    // Read a bounded part, even when the stream expands far beyond its raw size.
    const bytes = decoder.getBytes(limit + 1 - length);
    length += bytes.length + 1;
    if (length > limit) throw unsupported();
    parts.push(bytes);
  }
  const data = new Uint8Array(length);
  let index = 0;
  for (const bytes of parts) { data.set(bytes, index); index += bytes.length; data[index++] = 10; }
  return data;
}

// The separator bytes in PDF are ASCII. Read only these and never transcode
// the document. Handle nested strings, escaped delimiters, arrays and comments.
const sep = c => c === '\0' || c === '\t' || c === '\n' || c === '\f' || c === '\r' || c === ' ';
const delim = c => '()<>[]{}/%'.includes(c);
export function textOps(data) {
  const text = new TextDecoder('latin1').decode(data);
  const spans = [];
  let inText = false, i = 0, prev = null, group = 0;
  const stack = [];
  while (i < text.length) {
    const start = i, c = text[i++];
    if (sep(c)) continue;
    if (c === '%') {
      while (i < text.length && text[i] !== '\r' && text[i] !== '\n') i++;
      continue;
    }
    let type;
    if (c === '(') {
      let depth = 1;
      while (i < text.length && depth) {
        const b = text[i++];
        if (b === '\\') i++;
        else if (b === '(') depth++;
        else if (b === ')') depth--;
      }
      if (depth) throw unsupported();
      type = 'str';
    } else if (c === '<' && text[i] !== '<') {
      i = text.indexOf('>', i);
      if (i < 0) throw unsupported();
      i++;
      type = 'str';
    } else if (c === '[' || c === '<') {
      if (c === '<') i++;
      if (stack.length >= 64) throw unsupported();
      stack.push({ type: c === '[' ? 'array' : 'dict', start });
      continue;
    } else if (c === ']' || (c === '>' && text[i] === '>')) {
      if (c === '>') i++;
      const frame = stack.pop();
      if (frame?.type !== (c === ']' ? 'array' : 'dict')) throw unsupported();
      if (!stack.length) prev = frame;
      continue;
    } else {
      if ('>){}'.includes(c)) throw unsupported();
      while (i < text.length && !sep(text[i]) && !delim(text[i])) i++;
      type = text.slice(start, i);
      if (type === 'BI') throw unsupported();
      if (type === '/ActualText' && !/^\s*\( +\)/.test(text.slice(i, i + 32))) throw unsupported();
    }
    if (stack.length) continue;
    if (type === 'BT') {
      if (inText) throw unsupported();
      inText = true;
      group++;
    } else if (type === 'ET') inText = false;
    else if (type === 'Tm' || type === 'Td' || type === 'TD' || type === 'T*') group++;
    else if (type === '"' || type === "'") throw unsupported();
    else if (type === 'TJ' || type === 'Tj') {
      if (!inText || prev?.type !== (type === 'TJ' ? 'array' : 'str') || spans.length >= 50000) throw unsupported();
      spans.push({ start: prev.start, end: i, group });
    }
    prev = { start, type };
  }
  if (inText || stack.length) throw unsupported();
  return spans;
}

export function stripRuns(data, runs) {
  const cuts = runs.flatMap(run => run.spans).sort((a, b) => a.start - b.start);
  const out = new Uint8Array(data.length);
  let offset = 0, pos = 0;
  for (const { start, end } of cuts) {
    if (start < pos || end > data.length || end <= start) throw unsupported();
    out.set(data.subarray(pos, start), offset);
    offset += start - pos;
    out[offset++] = 32;
    pos = end;
  }
  out.set(data.subarray(pos), offset);
  return out.subarray(0, offset + data.length - pos);
}

function glyphOps({ fnArray, argsArray }) {
  const O = window.pdfjsLib.OPS;
  const ops = [], stack = [];
  let ink = '#000000';
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i], arg = argsArray[i];
    if (fn === O.save) stack.push(ink);
    else if (fn === O.restore) ink = stack.pop() || '#000000';
    else if (fn === O.setFillRGBColor) ink = '#' + Array.from(arg, n => n.toString(16).padStart(2, '0')).join('');
    else if (fn === O.showText) {
      const value = arg[0].map(g => typeof g === 'object' && g ? g.unicode || '' : '').join('');
      ops.push({ value, ink });
    } else if ((fn === O.setTextRenderingMode && arg[0] !== 0) || fn === O.beginGroup ||
      fn === O.beginAnnotation || (fn === O.beginMarkedContentProps && arg?.[0] === 'OC')) throw unsupported();
  }
  return ops;
}

function mergeSpans(spans, ops) {
  if (ops.length !== spans.length) throw unsupported();
  const groups = [];
  spans.forEach((s, i) => {
    const op = ops[i];
    if (groups.at(-1)?.id !== s.group) groups.push({ id: s.group, value: '', ink: op.ink, spans: [] });
    const group = groups.at(-1);
    group.spans.push(s);
    if (group.ink !== op.ink) group.mixed = true;
    group.value += op.value;
  });
  return groups.filter(g => compact(g.value));
}

// A single text run may be composed of several TJ/Tj operators. An operator
// may also yield multiple selectable fragments. Match common boundaries.
function runsFor(page, text, groups) {
  const items = text.items.filter(i => i.str && compact(i.str));
  const runs = [];
  let g = 0, j = 0;
  while (g < groups.length && j < items.length) {
    const first = items[j], firstGroup = groups[g];
    let source = '', displayed = '', right = first.transform[4], ok = true;
    const spans = [];
    const [a, b, c, d, x, y] = first.transform;
    let value = '';
    do {
      if (source.length <= displayed.length) {
        if (!groups[g]) throw unsupported();
        const group = groups[g++];
        if (group.ink !== firstGroup.ink || group.mixed) ok = false;
        source += compact(group.value);
        for (const span of group.spans) spans.push(span);
      }
      if (displayed.length < source.length) {
        if (!items[j]) throw unsupported();
        const item = items[j++];
        const [h, v, k, size, left, bottom] = item.transform;
        if (text.styles[item.fontName]?.vertical || item.dir !== 'ltr' || Math.abs(v) > 0.01 || Math.abs(k) > 0.01 ||
          h <= 0 || Math.abs(size - d) > 0.2 || Math.abs(bottom - y) > 0.5 || left < x - 1 || left - right > 3 * d) ok = false;
        if (value && left > right + 0.2 * d) value += ' ';
        value += item.str;
        displayed += compact(item.str);
        right = left + item.width;
      }
    } while (source.length !== displayed.length);
    if (source !== displayed) throw unsupported();
    const style = text.styles[first.fontName];
    const ref = page.commonObjs.has(first.fontName) ? page.commonObjs.get(first.fontName) : null;
    const fontName = ref?.name || style?.fontFamily || '';
    const editable = ok && d >= 1 && d <= 1200 && a > 0 && b === 0 && c === 0 && right > x && !style?.vertical &&
      !/[\u0000-\u001f\ufffd\ue000-\uf8ff]/u.test(value) && value.length <= 1000;
    runs.push({ id: runs.length, editable, spans, value, x, y, width: right - x, size: d, ink: firstGroup.ink,
      bold: /bold|black|heavy/i.test(fontName), italic: /italic|oblique/i.test(fontName), fontName, ascent: style?.ascent || 0.8 });
  }
  if (g !== groups.length || j !== items.length) throw unsupported();
  // Some print drivers use separate font subsets even for adjacent Korean
  // syllables. Join contiguous pieces on one baseline, but never cross a cell
  // gap, a change in emphasis, or an uneditable segment.
  const joined = [];
  for (const run of runs) {
    const prev = joined.at(-1);
    const gap = prev ? run.x - (prev.x + prev.width) : Infinity;
    if (run.editable && prev?.editable && run.bold === prev.bold && run.italic === prev.italic &&
        run.ink === prev.ink && Math.abs(run.size - prev.size) < 0.05 && Math.abs(run.y - prev.y) < 0.05 &&
        gap > -0.05 * run.size && gap < 0.5 * run.size && prev.value.length + run.value.length < 1000) {
      const space = gap > 0.16 * run.size && !prev.value.endsWith(' ') && !run.value.startsWith(' ');
      prev.value += (space ? ' ' : '') + run.value;
      prev.width = run.x + run.width - prev.x;
      for (const span of run.spans) prev.spans.push(span);
    } else joined.push({ ...run, id: joined.length });
  }
  return joined;
}

// A widget appearance is not part of the page's editable content stream.
// Ignore it in both comparisons when the editor keeps the form intact.
const operators = (page, pageOnly) => pageOnly
  ? page.getOperatorList({ annotationMode: window.pdfjsLib.AnnotationMode.DISABLE })
  : page.getOperatorList();

export async function pageRuns(src, doc, n, { pageOnly = false } = {}) {
  const page = await doc.getPage(n);
  try {
    const text = await page.getTextContent();
    const viewport = page.getViewport({ scale: 1 });
    if (!text.items.some(it => it.str?.trim())) return { n, viewport, runs: [], empty: true };
    const spans = textOps(pageContent(src.getPage(n - 1)));
    const groups = mergeSpans(spans, glyphOps(await operators(page, pageOnly)));
    return { n, viewport, runs: runsFor(page, text, groups) };
  } finally { page.cleanup(); }
}

function standardFace(run, bold) {
  const L = window.PDFLib.StandardFonts;
  const family = /courier|mono/i.test(run.fontName) ? 'Courier' : /times|^serif$/i.test(run.fontName) ? 'TimesRoman' : 'Helvetica';
  return L[family + (bold ? 'Bold' : '') + (run.italic ? family === 'TimesRoman' ? 'Italic' : 'Oblique' : '')];
}

async function replacementFont(out, memo, run, edit, byWeight) {
  const face = standardFace(run, edit.bold);
  if (!memo.has(face)) memo.set(face, await out.embedFont(face));
  const basic = memo.get(face);
  try { basic.encodeText(edit.text); return basic; }
  catch {
    const weight = edit.bold ? 'bold' : 'regular';
    const font = await koreanFont(out, byWeight[weight], weight);
    const chars = new Set(font.getCharacterSet());
    if (Array.from(edit.text).some(c => !chars.has(c.codePointAt(0)))) {
      throw new UserError(t('대체 글꼴에 없는 글자가 있어요. 입력한 문구를 확인하세요.', 'The replacement font does not support some characters.'));
    }
    return font;
  }
}

// pdf-lib writes even unreferenced objects. Sweep after embedding fonts, starting
// at the trailer so shared streams, form fields and embedded files stay reachable.
export function dropUnusedObjects(context) {
  const { PDFRef, PDFDict, PDFArray, PDFStream } = window.PDFLib;
  const live = new Set(), pending = Object.values(context.trailerInfo);
  while (pending.length) {
    const obj = pending.pop();
    if (!obj || live.has(obj)) continue;
    live.add(obj);
    if (obj instanceof PDFRef) pending.push(context.lookup(obj));
    else if (obj instanceof PDFStream) pending.push(obj.dict);
    else if (obj instanceof PDFDict) for (const value of obj.values()) pending.push(value);
    else if (obj instanceof PDFArray) for (const value of obj.asArray()) pending.push(value);
  }
  for (const [ref] of context.enumerateIndirectObjects()) if (!live.has(ref)) context.delete(ref);
}

export async function editedPdf({ src, doc, edits, preview, sourceFile, progress = () => {}, check = () => {} }) {
  // Only the integrated editor passes sourceFile. Work on a separate parse so
  // a failed save or a later undo never observes modified source bytes.
  const preserve = !!sourceFile && !preview;
  const out = preserve ? await loadPdf(sourceFile) : await newPdf();
  const working = preserve ? out : src;
  const L = window.PDFLib;
  const pages = preview ? [preview] : Array.from({ length: src.getPageCount() }, (_, i) => i + 1);
  const byWeight = { bold: '', regular: '' };
  const byPage = new Map(), memo = new Map(), originals = [];
  const contents = L.PDFName.of('Contents');
  let copies;
  try {
    for (const n of pages) {
      check();
      const entry = edits.get(n);
      if (!entry?.changes.size) continue;
      const { runs, changes } = entry;
      const selected = runs.filter(r => changes.has(r.id));
      if (!selected.length || selected.some(r => !r.editable)) throw unsupported();
      const p = working.getPage(n - 1);
      const bytes = stripRuns(pageContent(p), selected);
      // Replace the reference, never a potentially shared content stream.
      const ref = working.context.register(working.context.flateStream(bytes));
      if (!preserve) originals.push([p, p.node.get(contents), ref]);
      p.node.set(contents, ref);
      for (const { text, bold } of changes.values()) byWeight[bold ? 'bold' : 'regular'] += text;
      byPage.set(n, { selected, changes, expected: runs.filter(r => !changes.has(r.id)).map(r => r.value).join('') });
    }
    check();
    if (!preserve) copies = await out.copyPages(src, pages.map(n => n - 1));
  } finally {
    for (const [page, old, ref] of originals) {
      page.node.set(contents, old);
      src.context.delete(ref);
    }
  }
  for (let index = 0; index < pages.length; index++) {
    check();
    const n = pages[index], entry = byPage.get(n);
    const p = preserve ? out.getPage(n - 1) : out.addPage(copies[index]);
    if (!entry) continue;
    progress(index / pages.length, t('쪽 수정 중 ', 'Updating page ') + n);
    for (const run of entry.selected) {
      const edit = entry.changes.get(run.id);
      if (!edit.text) continue;
      const font = await replacementFont(out, memo, run, edit, byWeight);
      const width = font.widthOfTextAtSize(edit.text, run.size);
      const size = run.size * Math.min(1, run.width / width);
      if (!(size >= Math.min(3, run.size))) throw new UserError(t('입력한 글이 원래 칸보다 길어요. 문구를 줄여 주세요.',
        'The text is too long for the original space. Shorten it and try again.'));
      p.drawText(edit.text, { x: run.x, y: run.y, size, font, color: color(edit.ink) });
      entry.expected += edit.text;
    }
    await tick();
  }
  if (preserve) {
    await out.flush();
    dropUnusedObjects(out.context);
  } else if (!preview) setOutline(out, await readOutline(doc));
  const bytes = await savePdf(out, preserve ? { updateFieldAppearances: false } : {});
  const result = await openDoc(bytes);
  try {
    if (result.numPages !== pages.length) throw unsupported();
    for (const [n, { expected }] of byPage) {
      check();
      const page = await result.getPage(preview ? 1 : n);
      try {
        const actual = glyphOps(await operators(page, !!sourceFile)).map(o => o.value).join('');
        if (compact(actual) !== compact(expected)) throw new UserError(t('저장본의 글자를 확인하지 못했어요. 수정 내용을 다시 확인하세요.',
          'The saved text could not be verified. Review your changes.'));
      } finally { page.cleanup(); }
    }
  } finally { await result.destroy(); }
  return bytes;
}
