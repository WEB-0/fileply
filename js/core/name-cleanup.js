import { archiveSuffix, outputNames, safeName } from './files.js';

// Selection offsets are UTF-16 indices. Character counts refer to visible
// graphemes, so multi-code-point emoji and decomposed Hangul stay intact.
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : null;
export const letters = s => segmenter ? Array.from(segmenter.segment(s), p => p.segment) : Array.from(s);
const bytes = new TextEncoder();

export function nameParts(name) {
  const ext = name.match(archiveSuffix) || name.match(/\.[\p{L}\p{N}_+-]+$/u);
  const end = ext?.index || name.length;
  return { stem: name.slice(0, end).normalize('NFC'), extension: name.slice(end) };
}

// Only the last balanced group can be the routing stamp. Parentheses and
// extra underscores inside the subject belong to the subject.
function lastGroup(s) {
  if (!s.endsWith(')')) return -1;
  let depth = 0;
  for (let i = s.length - 1; i >= 0; --i) {
    if (s[i] === ')') depth++;
    if (s[i] === '(' && --depth === 0) return i;
  }
  return -1;
}

export function officialParts(stem) {
  const source = stem.replaceAll('（', '(').replaceAll('）', ')').trimEnd();
  const split = source.indexOf('_');
  const end = lastGroup(source);
  if (split < 1 || end <= split || !source.slice(0, split).trim()) return null;
  const stamp = source.slice(end + 1, -1).trim();
  const match = /^([^()]+?[-–－]\s*\d+)\s*(?:\(\s*(본문|(?:붙임|첨부|별첨)[^()]*)\s*\))?$/u.exec(stamp);
  if (!match || !/\p{L}/u.test(match[1])) return null;
  const subject = stem.slice(split + 1, end);
  if (!subject.trim()) return null;
  return { sender: stem.slice(0, split + 1), subject, route: match[1], label: match[2]?.trim() || '', end };
}

function official(stem, rule) {
  const doc = officialParts(stem);
  if (!doc) return null;
  const { sender, subject, route, label } = doc;
  const keep = label === '본문' ? rule.body : rule.attachments !== false;
  const tag = label && keep ? '(' + label + ')' : '';
  const tail = rule.route ? '(' + route + (tag ? ' ' + tag : '') + ')' : tag;
  return (rule.sender ? sender : '') + subject.trim() + (tail ? ' ' + tail : '');
}

// A repeated delimiter is counted from the corresponding outside edge.
// Literal boundaries are anchored. Never silently fall back to cutting the
// same number of characters when a delimiter is missing on another file.
function boundary(cut, left, count) {
  if (!cut) return null;
  if (count) return { type: 'count', value: letters(cut).length };
  const edge = left ? cut.trimEnd().slice(-1) : cut.trimStart()[0];
  if (!left && edge === '(' && lastGroup(cut.trim()) === 0) return { type: 'group' };
  const marker = edge && '_-–—.·()[]【】{}+#~'.includes(edge) ? edge
    : (left ? cut.endsWith(' ') : cut.startsWith(' ')) ? ' ' : '';
  if (marker) return { type: 'marker', value: marker, nth: cut.split(marker).length - 1 };
  return { type: 'literal', value: cut };
}

export function inferRule(stem, start, end, { remove = false, count = false } = {}) {
  if (!(start >= 0 && end <= stem.length && start < end)) return null;
  if (remove) {
    if (start === 0 && end === stem.length) return null;
    if (start === 0) [start, end] = [end, stem.length];
    else if (end === stem.length) [start, end] = [0, start];
    else return { mode: 'range', find: stem.slice(start, end) };
  }
  const left = boundary(stem.slice(0, start), true, count);
  let right = boundary(stem.slice(end), false, count);
  const doc = !count && officialParts(stem);
  if (doc && end <= doc.end && !stem.slice(end, doc.end).trim()) right = { type: 'route' };
  return { mode: 'range', left, right };
}

function distance(stem, side, left) {
  if (!side) return 0;
  const { type, value, nth = 1 } = side;
  if (type === 'count') {
    const chars = letters(stem);
    if (!Number.isInteger(value) || value < 0 || value >= chars.length) return -1;
    return left ? chars.slice(0, value).join('').length : chars.slice(chars.length - value).join('').length;
  }
  if (type === 'route') {
    const doc = officialParts(stem);
    return doc ? stem.length - doc.end : -1;
  }
  if (type === 'group') {
    const i = lastGroup(stem);
    return i < 0 ? -1 : stem.length - i;
  }
  if (!value) return 0;
  if (type === 'literal') return (left ? stem.startsWith(value) : stem.endsWith(value)) ? value.length : -1;
  if (!left && value.trimStart() === '(' && stem.endsWith(')') && nth === 1) {
    const i = lastGroup(stem);
    return i < 0 || !stem.slice(0, i + 1).endsWith(value) ? -1 : stem.length - i + value.length - 1;
  }
  const parts = stem.split(value);
  if (parts.length <= nth) return -1;
  return (left ? parts.slice(0, nth) : parts.slice(-nth)).join(value).length + value.length;
}

function editedStem(stem, rule) {
  if (rule.mode === 'official') return official(stem, rule);
  if (rule.mode === 'range' && rule.find) {
    const i = stem.indexOf(rule.find);
    if (i < 0 || i !== stem.lastIndexOf(rule.find)) return null;
    return stem.slice(0, i) + stem.slice(i + rule.find.length);
  }
  const a = distance(stem, rule.left, true);
  const b = distance(stem, rule.right, false);
  if (a < 0 || b < 0 || a + b >= stem.length) return null;
  let body = stem.slice(a, stem.length - b).trim();
  if (rule.find) body = body.split(rule.find).join(rule.replace || '');
  return (rule.prefix || '') + body + (rule.suffix || '');
}

export function planNames(files, rule) {
  const rows = files.map(file => {
    const { stem, extension } = nameParts(file.name);
    const edited = rule ? editedStem(stem, rule)?.trim() : undefined;
    const valid = edited && !/^[. ]+$/.test(edited);
    const name = valid && edited !== stem ? safeName(edited + extension) : file.name;
    return { file, name, skipped: !!rule && !valid };
  });
  return finalizeNames(rows);
}

export function finalizeNames(rows) {
  // Give untouched names priority, then restore the input order for the ZIP.
  const ordered = rows.filter(r => r.name === r.file.name).concat(rows.filter(r => r.name !== r.file.name));
  const unique = outputNames(ordered);
  ordered.forEach((row, i) => {
    row.numbered = unique[i] !== safeName(row.name);
    row.name = unique[i];
    row.changed = row.name !== row.file.name;
    row.long = bytes.encode(row.name).length > 255;
  });
  return rows;
}
