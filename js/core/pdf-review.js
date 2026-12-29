// Use identical text boundaries and patterns in review and box placement.
// Create fresh global expressions so a previous exec/test cannot skip a match.
const dash = '[-~\\u2010-\\u2015\\u2212\\uff0d\\u3161]';
const birth = '\\d\\d(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\\d|3[01])';
export function reviewPatterns() {
  return [
    // Match explicit separators first. A date and seven unrelated digits
    // can overlap a dashed number, including when only its back is requested.
    { id: 'rrn', label: '주민등록번호',
      re: new RegExp(`(\\d{6})([\\p{Zs}\\t]*${dash}[\\p{Zs}\\t]*)([\\d*]{7})(?!\\d)`, 'gu'),
      plain: new RegExp(`(?<!\\d)(${birth})([\\p{Zs}\\t]*)([1-8*][\\d*]{6})(?!\\d)`, 'gu') },
    { id: 'phone', label: '전화번호', whole: true,
      re: /01[016789][-\p{Zs}\t.]?\d{3,4}[-\p{Zs}\t.]?\d{4}(?!\d)|0\d{1,2}[-\p{Zs}\t.)][\p{Zs}\t]?\d{3,4}[-\p{Zs}\t.]\d{4}(?!\d)/gu },
    { id: 'email', label: '이메일', group: 2, whole: true, re: /(^|[^A-Za-z0-9._%+-])([A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g },
  ];
}

// This checks the text layer only. The user still needs to compare the pixels.
export async function verifyRasterPages(doc, expected, numbers, progress) {
  if (doc.numPages !== expected) return false;
  for (const [i, n] of numbers.entries()) {
    await progress(i, numbers.length);
    const page = await doc.getPage(n);
    try {
      if ((await page.getTextContent()).items.some(it => it.str?.trim())) return false;
    } finally { page.cleanup(); }
  }
  return true;
}

// Inspect references, not payloads. Do not enumerate names, decode streams,
// open links or read field values, comments or annotation authors.
export function structureFlags(doc, lib) {
  const { PDFName, PDFDict, PDFArray } = lib;
  const key = name => PDFName.of(name);
  const names = doc.catalog.lookupMaybe(key('Names'), PDFDict);
  const form = doc.catalog.lookupMaybe(key('AcroForm'), PDFDict);
  const fields = form?.lookupMaybe(key('Fields'), PDFArray);
  let attachments = !!names?.has(key('EmbeddedFiles')) || doc.catalog.has(key('AF'));
  let forms = !!fields?.size() || !!form?.has(key('XFA'));
  const comments = [], widgets = [], links = [], attached = [];
  for (const [i, page] of doc.getPages().entries()) {
    const list = page.node.lookupMaybe(key('Annots'), PDFArray);
    const types = new Set();
    if (page.node.has(key('AF'))) types.add('attached');
    for (let j = 0; j < (list?.size() || 0); j++) {
      const annot = list.lookup(j, PDFDict);
      const subtype = annot.lookup(key('Subtype'), PDFName);
      if (annot.has(key('AF')) || annot.has(key('FS')) || subtype === key('FileAttachment'))
        types.add('attached');
      if (subtype === key('Widget')) types.add('widgets');
      else if (subtype === key('Link')) types.add('links');
      else if (subtype !== key('FileAttachment')) types.add('comments');
    }
    for (const [type, target] of Object.entries({ comments, widgets, links, attached }))
      if (types.has(type)) target.push(i + 1);
  }
  attachments ||= !!attached.length;
  forms ||= !!widgets.length;
  return { attachments, forms, attached, widgets, comments, links };
}

// Compare positions in the first line's coordinate system. A paragraph
// may return to the left margin, whereas a wrapped table cell stays below.
function lineBreak(a, b) {
  if (!a.transform || !b.transform || Math.abs(a.height - b.height) > a.height / 10) return null;
  const [p, q, , , x, y] = a.transform, len = Math.hypot(p, q) || 1;
  const [u, v] = b.transform;
  if (p * u + q * v < 0.98 * len * Math.hypot(u, v)) return null;
  const dx = b.transform[4] - x, dy = b.transform[5] - y;
  const right = (dx * p + dy * q) / len, down = (dx * q - dy * p) / len;
  if (!(down > a.height * 0.8 && down < a.height * 2.2)) return null;
  const cell = right + b.width > 0 && right + b.width < a.width + a.height;
  return { cell, wrap: cell || right <= a.height / 2 };
}

const dashed = new RegExp(dash + '$'), startsDash = new RegExp('^' + dash);
const rows = () => false;
const narrow = a => a.line?.cell;
const loose = a => a.loose || dashed.test(a.run.str);
const splitNumber = (a, b) => a.line?.wrap && (loose(a) || startsDash.test(b.run.str));
const phoneWrap = (a, b) => a.line?.wrap && /[\d.)-]$/.test(a.run.str) && /^[-.\d]/.test(b.run.str);
// A line break can also stand for a separator, e.g. "02" above "1234-5678".
const phoneSpace = (a, b) => phoneWrap(a, b) && /\d$/.test(a.run.str) && /^\d/.test(b.run.str);
// A connector or a split domain can extend an otherwise complete address.
// Avoid appending prose or taking the last word of the preceding sentence.
function mailWrap(a, b) {
  if (!a.line?.wrap) return false;
  const left = a.run.str, right = b.run.str;
  if (/(?:^|[:：]\s*)[A-Za-z0-9._%+-]+[.@_%+-]$/.test(left) || /^[@._%+-]/.test(right)) return true;
  return a.line.cell && /@[^\s@]+\.[a-z]{1,2}$/i.test(left) && /^[a-z]{1,2}$/i.test(right);
}

// Cache only the readings used on this page. Keep the same cell identities in
// all of them so independent searches can recognise overlapping matches.
function readings(items) {
  const runs = [], cache = new Map();
  for (const run of items) {
    if (run.str) runs.push({ run, end: run.hasEOL, cells: run.str.split('').map((_, at) => ({ run, at })) });
    else if (run.hasEOL && runs.length && !runs.at(-1).end) Object.assign(runs.at(-1), { end: true, loose: true });
  }
  for (let i = 0; i + 1 < runs.length; i++) {
    const a = runs[i];
    if (a.end) a.line = lineBreak(a.run, runs[i + 1].run);
  }
  return join => {
    if (cache.has(join)) return cache.get(join);
    const joins = (a, i) => a.end && runs[i + 1] && join(a, runs[i + 1]);
    if (join !== rows && !runs.some(joins)) {
      cache.set(join, null);
      return null;
    }
    let text = '';
    const map = [];
    runs.forEach((a, i) => {
      let gap = a.end ? '\n' : '';
      if (joins(a, i)) gap = join === phoneSpace ? ' ' : '';
      text += a.run.str + gap;
      for (const cell of a.cells) map.push(cell);
      if (gap) map.push(null);
    });
    const view = { text, map };
    cache.set(join, view);
    return view;
  };
}

/**
 * One list of matches per pattern. A match maps each text run to its
 * [first, last] character. group selects the part to cover, whole prevents
 * a complete match from absorbing neighbouring text in a later reading.
 */
export function findMatches(items, patterns) {
  const read = readings(items);
  return patterns.map(({ id, re, plain, group = 0, whole, skip }) => {
    const owner = new Map(), ignored = Symbol();
    const reserved = plain && new Set();
    function search(pattern, join) {
      const view = read(join);
      if (!view) return;
      const { text, map } = view;
      pattern.lastIndex = 0;
      for (let m; (m = pattern.exec(text));) {
        if (!m[0]) { pattern.lastIndex++; continue; }
        // Even in back-only mode, a conflicting undashed candidate must
        // not consume the first six digits of an explicit dashed number.
        if (reserved) {
          const span = map.slice(m.index, m.index + m[0].length).filter(Boolean);
          if (pattern === plain) {
            if (span.some(cell => reserved.has(cell))) continue;
          } else for (const cell of span) reserved.add(cell);
        }
        const start = m.index + (group ? m.slice(1, group).join('').length : 0);
        const cells = map.slice(start, start + m[group].length).filter(Boolean);
        const known = new Set(cells.map(cell => owner.get(cell)).filter(Boolean));
        const ignore = skip?.(m[0], join === loose);
        const extend = !ignore && (!whole || join === mailWrap);
        if (known.size > (extend ? 1 : 0)) continue;
        // Reserve skipped dates so a later reading cannot turn them into accounts.
        const [previous] = known;
        const match = previous || (ignore ? ignored : new Map());
        for (const cell of cells) owner.set(cell, match);
      }
    }
    search(re, rows);
    if (id === 'phone') {
      search(re, phoneWrap);
      search(re, phoneSpace);
    } else {
      if (id === 'email') search(re, mailWrap);
      search(re, narrow);
      search(re, plain ? splitNumber : loose);
    }
    if (plain) {
      search(plain, rows);
      search(plain, narrow);
    }
    // Collect in page order, including a prefix recovered in a later reading.
    if (!owner.size) return [];
    const found = new Set();
    for (const cell of read(rows).map) {
      const match = owner.get(cell);
      if (!match || match === ignored) continue;
      found.add(match);
      const range = match.get(cell.run);
      if (range) range[1] = cell.at;
      else match.set(cell.run, [cell.at, cell.at]);
    }
    return [...found];
  });
}

export const hasText = items => items.some(it => /\S/.test(it.str || ''));

// Keep page numbers only. Missing text and a failed extraction are different.
export async function scanText(doc, active, progress) {
  const patterns = reviewPatterns();
  const pages = Object.fromEntries(patterns.map(p => [p.id, []]));
  const hits = [], empty = [], failed = [];
  for (let n = 1; n <= doc.numPages; n++) {
    if (!active()) return null;
    await progress(n, doc.numPages);
    if (!active()) return null;
    let page;
    try {
      page = await doc.getPage(n);
      if (!active()) return null;
      const { items } = await page.getTextContent();
      if (!hasText(items)) empty.push(n);
      const found = findMatches(items, patterns).map(list => list.length > 0);
      patterns.forEach(({ id }, i) => { if (found[i]) pages[id].push(n); });
      if (found.includes(true)) hits.push(n);
    } catch { failed.push(n); }
    finally { page?.cleanup(); }
  }
  return active() ? { pages, hits, empty, failed, total: doc.numPages } : null;
}
