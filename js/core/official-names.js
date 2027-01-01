import { nameParts, finalizeNames, officialParts } from './name-cleanup.js';

// Match just the group touching the edge. The document type and even the
// sender can contain their own parentheses. Do not scan inside the title.
function edgeGroup(text, front) {
  const pairs = front ? { '(': ')', '[': ']' } : { ')': '(', ']': '[' };
  const step = front ? 1 : -1;
  const start = front ? 0 : text.length - 1;
  if (!pairs[text[start]]) return null;
  const stack = [];
  for (let i = start; i >= 0 && i < text.length; i += step) {
    const c = text[i];
    if (pairs[c]) stack.push(pairs[c]);
    else if ('()[]'.includes(c) && stack.pop() !== c) return null;
    if (!stack.length) return front ? [0, i + 1] : [i, text.length];
  }
  return null;
}

function readStamp(text, front) {
  const bounds = edgeGroup(text, front);
  if (!bounds) return null;
  const [start, end] = bounds;
  const inner = text.slice(start + 1, end - 1).trim();
  const match = /^([^()[\]]+?[-‐‑–—－]\s*\d+)\s*\(\s*(본문|시행문|(?:문서\s*)?정보|(?:첨부|붙임|별첨)[^()]*)\s*\)(.*)$/u.exec(inner);
  if (!match || !/\p{L}/u.test(match[1])) return null;
  const sender = match[3].trim();
  if (!front && sender) return null;
  return { start, end, number: match[1].trim(), label: match[2].trim() };
}

export function parseOfficial(stem) {
  // Normalize bracket width only for recognition, not for the saved name.
  const s = stem.replaceAll('（', '(').replaceAll('）', ')').replaceAll('［', '[').replaceAll('］', ']').trimEnd();
  const leading = readStamp(s, true);
  const trailing = leading ? null : readStamp(s, false);
  if (!leading && !trailing) return unlabelled(stem);
  let start = leading?.end ?? 0;
  const end = trailing?.start ?? stem.length;
  if (trailing) {
    // A sender is optional. Only the first underscore can delimit it.
    const sep = stem.indexOf('_');
    if (sep > 0 && sep < end) start = sep + 1;
  }
  const title = stem.slice(start, end).trim();
  if (!title || /^[. ]+$/.test(title)) return null;
  start = stem.indexOf(title, start);
  return {
    prefix: stem.slice(0, start),
    title,
    suffix: stem.slice(start + title.length),
    number: (leading || trailing).number,
    label: (leading || trailing).label,
  };
}

// A stamp can lack the document type, as in “기관_회의 (학교-12)”. It needs a sender then.
function unlabelled(stem) {
  const parts = officialParts(stem);
  if (!parts) return null;
  const title = parts.subject.trim(), start = stem.indexOf(title, parts.sender.length);
  return { prefix: stem.slice(0, start), title, suffix: stem.slice(start + title.length),
    number: parts.number, label: '' };
}

const attached = /^(?:첨부|붙임|별첨)/;
// What stays of a stamp that is removed, in parentheses
const remains = {
  '': () => '',
  attachments: ({ label }) => attached.test(label) ? label : '',
  all: ({ label }) => label,
  number: ({ number, label }) => number + (attached.test(label) ? ' (' + label + ')' : ''),
};

/** labels: '' for none, 'attachments', 'all' of them, or 'number' for all but the label of the body */
export function officialPlan(files, { front = true, back = true, labels = '' } = {}) {
  const rows = files.map(file => {
    const { stem, extension } = nameParts(file.name);
    const parts = parseOfficial(stem);
    if (!parts) return { file, name: file.name, matched: false };
    const { prefix, title, suffix } = parts;
    const kept = remains[labels](parts);
    const tag = kept && '(' + kept + ')';
    const before = !front ? prefix : !suffix && tag ? tag + ' ' : '';
    const after = !back ? suffix : suffix && tag ? ' ' + tag : '';
    const output = before + title + after;
    return { file, matched: true, parts, extension, name: output === stem ? file.name : output + extension };
  });
  return finalizeNames(rows);
}
