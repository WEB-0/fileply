// Use identical text boundaries and patterns in review and box placement.
// Create fresh global expressions so a previous exec/test cannot skip a match.
export function reviewPatterns() {
  return [
    { id: 'rrn', label: '주민등록번호', re: /(\d{6})(\s*[-–~]\s*)([\d*]{7})(?!\d)/g },
    { id: 'phone', label: '전화번호', re: /01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}(?!\d)|0\d{1,2}[-\s.)]\s?\d{3,4}[-\s.]\d{4}(?!\d)/g },
    { id: 'email', label: '이메일', group: 2, re: /(^|[^A-Za-z0-9._%+-])([A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g },
  ];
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
