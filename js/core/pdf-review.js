// Use identical text boundaries and patterns in review and box placement.
// Create fresh global expressions so a previous exec/test cannot skip a match.
export function reviewPatterns() {
  return [
    { id: 'rrn', label: '주민등록번호', re: /(\d{6})(\s*[-–~]\s*)([\d*]{7})(?!\d)/g },
    { id: 'phone', label: '전화번호', re: /01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}(?!\d)|0\d{1,2}[-\s.)]\s?\d{3,4}[-\s.]\d{4}(?!\d)/g },
    { id: 'email', label: '이메일', group: 2, re: /(^|[^A-Za-z0-9._%+-])([A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g },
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

export function textRuns(items) {
  return items.filter(it => typeof it.str === 'string' && it.str.length);
}

export function runText(runs) {
  return runs.map(it => it.str + (it.hasEOL ? '\n' : '')).join('');
}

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
      const text = runText(textRuns((await page.getTextContent()).items));
      if (!/\S/.test(text)) empty.push(n);
      let found = false;
      for (const { id, re } of patterns) {
        re.lastIndex = 0;
        if (re.test(text)) { pages[id].push(n); found = true; }
      }
      if (found) hits.push(n);
    } catch { failed.push(n); }
    finally { page?.cleanup(); }
  }
  return active() ? { pages, hits, empty, failed, total: doc.numPages } : null;
}
