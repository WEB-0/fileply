// Use identical text boundaries and patterns in review and box placement.
// Create fresh global expressions so a previous exec/test cannot skip a match.
const dash = '[-~\\u2010-\\u2015\\u2212\\uff0d\\u3161]';
// Without a dash, digits of unrelated runs could pass for one number.
const bare = (text, loose) => loose && /^[\d*\s]+$/.test(text);
const birth = '\\d\\d(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\\d|3[01])';
export function reviewPatterns() {
  return [
    // A dash of any kind is enough. Without one, also require a real month and
    // day and a 1–8 after them, so other 13-digit numbers are left alone.
    { id: 'rrn', label: '주민등록번호', re: new RegExp(
      `(?=\\d{6}\\s*${dash}|(?<!\\d)${birth}\\s*[1-8*])(\\d{6})(\\s*(?:${dash}\\s*)?)([\\d*]{7})(?!\\d)`, 'g'), skip: bare },
    { id: 'phone', label: '전화번호', skip: bare, re: /01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}(?!\d)|0\d{1,2}[-\s.)]\s?\d{3,4}[-\s.]\d{4}(?!\d)/g },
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

// Does run b go on right below run a, like the next line of a narrow cell?
// Only a full line wraps, so b does not reach further than a.
function under(a, b) {
  if (!a.transform || !b.transform || Math.abs(a.height - b.height) > a.height / 10) return false;
  const [p, q, , , x, y] = a.transform, len = Math.hypot(p, q) || 1;
  const dx = b.transform[4] - x, dy = b.transform[5] - y;
  const right = (dx * p + dy * q) / len, down = (dx * q - dy * p) / len;
  return down > a.height * 0.8 && down < a.height * 2.2 &&
    right + b.width > 0 && right + b.width < a.width + a.height;
}

// A line break can end a number or run through it, so each page is read three
// times: as shown, so the next row of a table is never mixed in; with the lines
// of a narrow cell joined; and with a line joined to the next one if it ends in
// a dash or PDF.js reports its break as an empty run, after a change of font.
const dashed = new RegExp(dash + '$');
const joins = [() => false, (a, b) => under(a.run, b.run), a => a.loose || dashed.test(a.run.str)];
function readings(items) {
  const runs = [];
  for (const run of items) {
    if (run.str) runs.push({ run, end: run.hasEOL, cells: run.str.split('').map((_, at) => ({ run, at })) });
    else if (run.hasEOL && runs.length && !runs.at(-1).end) Object.assign(runs.at(-1), { end: true, loose: true });
  }
  return joins.map(join => {
    let text = '';
    const map = [];
    runs.forEach((a, i) => {
      const next = runs[i + 1], stop = a.end && !(next && join(a, next));
      text += a.run.str + (stop ? '\n' : '');
      for (const cell of a.cells) map.push(cell);
      if (stop) map.push(null);
    });
    return { text, map };
  });
}

/**
 * Finds patterns in the items of a page → one list of matches per pattern.
 * A match is a Map of text run → [first, last] character. What several readings
 * find in the same place counts once. group: only this part, whole: a match on
 * one line is complete, skip(text, loose): ignore a match, loose tells that
 * unrelated runs may have been joined.
 */
export function findMatches(items, patterns) {
  const texts = readings(items);
  return patterns.map(({ re, group = 0, whole, skip }) => {
    const found = [], owner = new Map();
    texts.forEach(({ text, map }, reading) => {
      re.lastIndex = 0;
      for (let m; (m = re.exec(text));) {
        if (!m[0]) { re.lastIndex++; continue; }
        const start = m.index + (group ? m.slice(1, group).join('').length : 0);
        const cells = map.slice(start, start + m[group].length).filter(Boolean);
        const known = new Set(cells.map(cell => owner.get(cell)).filter(Boolean));
        const ignore = skip?.(m[0], reading === 2);
        if (known.size > (whole || ignore ? 0 : 1)) continue;
        let [match] = known;
        // An ignored match still takes its place, so no other reading extends it.
        if (!match) { match = new Map(); if (!ignore) found.push(match); }
        for (const cell of cells) {
          const [first, last] = match.get(cell.run) || [cell.at, cell.at];
          match.set(cell.run, [Math.min(first, cell.at), Math.max(last, cell.at)]);
          owner.set(cell, match);
        }
      }
    });
    return found;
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
