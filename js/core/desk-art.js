// Drawings for the page of an opened file. Colours come from that page's tone
// (--a1 light, --a2 body, --a3 mark), so one set can serve every kind of file.
import { h, icon } from './dom.js';

// Clip paths need their own name on a page that shows several copies.
let count = 0;

/** Paints shared by the drawings below. Keep them inside the element that sets the tone. */
export function paints() {
  const stops = list => list.map(([at, colour, alpha = 1]) =>
    `<stop offset="${at}" style="stop-color:${colour};stop-opacity:${alpha}"/>`).join('');
  const paint = (id, list, way = 'x1="0" y1="0" x2=".6" y2="1"') =>
    `<linearGradient id="${id}" ${way}>${stops(list)}</linearGradient>`;
  return h('span', { class: 'desk-paints', 'aria-hidden': 'true', html: `<svg width="0" height="0"><defs>${
    paint('desk-paper', [[0, '#fff'], [1, '#edf2f9']])}${
    paint('desk-corner', [[0, '#fff'], [1, '#d3deec']])}${
    paint('desk-tone', [[0, 'var(--a1)'], [1, 'var(--a2)']], 'x1=".1" y1="0" x2=".8" y2="1"')}${
    paint('desk-frost', [[0, '#fff', .82], [1, '#fff', .34]], 'x1="0" y1="0" x2=".8" y2="1"')}${
    paint('desk-lens', [[0, '#fff', .94], [.55, '#eef5ff', .74], [1, '#fff', .9]], 'x1="0" y1="0" x2="0" y2="1"')}${
    paint('desk-rim', [[0, '#fff'], [.5, '#fff', .35], [1, '#fff']])
  }<filter id="desk-soft" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="6"/></filter></defs></svg>` });
}

// ── Format sheets, 54 × 68 ────────────────────────────────────────────
const SHEET = 'M8 .5h29L53.5 17v43a7.5 7.5 0 0 1-7.5 7.5H8A7.5 7.5 0 0 1 .5 60V8A7.5 7.5 0 0 1 8 .5Z';
const WAVE = 'q13.5-7 27 0t27 0 27 0 27 0V84H0z';
const line = 'fill="none" stroke="#aab4c2" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"';
const marks = {
  text: `<path d="M11 17h15M11 24h20M11 31h20" ${line}/>`,
  photo: `<path d="M10 14.5h21v16h-21zM10.5 28l6-6 4.5 4.5 3-3 6.5 6" ${line}/><circle cx="25.5" cy="19.5" r="1.9" fill="#aab4c2"/>`,
  code: `<path d="M16 17l-6 6 6 6M27 17l6 6-6 6M23.5 15l-4 16" ${line}/>`,
  grid: `<path d="M10 15h22v16H10zM10 20.5h22M10 25.8h22M17.5 15v16" ${line}/>`,
  slide: `<path d="M10 14.5h22v14H10zM21 28.5v4M15 24.5v-3M21 24.5v-6M27 24.5v-4.5" ${line}/>`,
  dots: '<g fill="#aab4c2"><circle cx="14" cy="24" r="2.3"/><circle cx="22" cy="24" r="2.3"/><circle cx="30" cy="24" r="2.3"/></g>',
  fold: '<path d="M18.5 42l8.5-8.5 8.5 8.5" fill="none" stroke="#66738a" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
};

/** A sheet of paper with a format's name. The colour rises in it while the file is made. */
export function sheetArt(mark, name, colour) {
  const id = 'desk-sheet-' + ++count;
  return h('span', { class: 'desk-sheet', style: `--c:${colour};--cs:${colour}42`, html:
    `<svg viewBox="0 0 54 68" aria-hidden="true"><clipPath id="${id}"><path d="${SHEET}"/></clipPath>` +
    `<path d="${SHEET}" fill="url(#desk-paper)" stroke="#8fa6c659" stroke-width="1.6"/>` +
    `<g clip-path="url(#${id})"><g class="desk-level"><path class="w2" d="M0 3${WAVE}"/><path class="w1" d="M0 6${WAVE}"/></g></g>` +
    `<path d="M37 .8V12a5 5 0 0 0 5 5h11.2Z" fill="url(#desk-corner)" stroke="#fff" stroke-linejoin="round"/>${marks[mark]}` +
    `<text x="27" y="51" text-anchor="middle" font-size="${name.length > 3 ? 13.5 : 15}" fill="${colour}">${name}</text>` +
    `<path d="${SHEET}" fill="none" stroke="#fff" stroke-width="1.4"/></svg>` },
  h('span', { class: 'desk-ok' }, icon('check')));
}

// ── Task icons, 32 × 32: a coloured shape, a frosted one before it, a mark on top ──
const box = (x, y, w, height, r = 4.5) => `<rect x="${x}" y="${y}" width="${w}" height="${height}" rx="${r}"/>`;
const tasks = {
  merge: [box(3, 3, 17, 19), box(11, 9, 18, 20), '<path d="M20 14.5v9M15.5 19h9"/>'],
  split: [box(3, 9, 18, 20), box(12, 3, 17, 20), '<path d="M17.5 16.5l6-6M18.7 9.8h5.5v5.5"/>'],
  compress: ['<rect x="2.5" y="11" width="27" height="10" rx="5"/>', box(7, 2.5, 18, 27),
    '<path d="M16 6.5v6M13.2 10l2.8 2.8 2.8-2.8M16 25.5v-6M13.2 22l2.8-2.8 2.8 2.8"/>'],
  form: ['<circle cx="21.5" cy="21" r="8.5"/>', box(4, 3, 19, 25),
    '<path d="M8.3 10.3l1.7 1.7 3-3.4M16 10.5h3M8.3 18.3l1.7 1.7 3-3.4M16 18.5h3"/>'],
  replace: [box(12, 11, 17, 18), '<circle cx="13" cy="13" r="10"/>',
    '<path d="M8.8 11.2h8l-2.2-2.2M17.2 15h-8l2.2 2.2"/><path class="w" d="M21.3 21.3l4.2 4.2"/>'],
  picture: [box(11, 3, 18, 17), box(3, 11, 20, 18),
    '<path d="M6.5 24.5l4.5-4.5 3.2 3.2 2-1.9 3.3 3.2"/><circle class="d" cx="16.8" cy="16.3" r="1.5"/><path class="w t" d="M16 7.5h9M25 7.5v7"/>'],
  compare: [box(3, 3, 16, 22), box(13, 7, 16, 22), '<path d="M17.5 13.5h7M17.5 18h7M17.5 22.5h3.5"/>'],
  rename: [box(3, 4, 19, 17), box(7, 12, 22, 14), '<path d="M13 16v6M11.6 16h2.8M11.6 22h2.8M18.5 19h6"/>'],
  pages: [box(3, 3, 13, 13, 4) + box(16, 16, 13, 13, 4), box(7.5, 7.5, 17, 17, 5),
    '<path d="M20.3 16.8a4.5 4.5 0 1 1-1.3-3.9M20.3 10.9l-.3 3.1-3.1-.3"/>'],
  ocr: ['<circle cx="21" cy="20.5" r="8.5"/>', box(3.5, 3.5, 21, 21, 5), '<path d="M9 9.5h10M14 9.5v9.5"/>'],
  lock: ['<path d="M8.7 16v-5.2a7.3 7.3 0 0 1 14.6 0V16h-4.3v-5.2a3 3 0 0 0-6 0V16z"/>' + box(11, 12, 10, 8, 3), box(4.5, 13, 23, 16, 5),
    '<path d="M16 19.5v3.5"/>'],
  shrink: [box(3, 3, 17, 19), box(11, 9, 18, 20), '<path d="M20 13.8v10M15.8 19.6l4.2 4.2 4.2-4.2"/>'],
  repair: ['<circle cx="20.5" cy="20.5" r="9"/>', box(3, 3, 19, 23), '<path d="M6.5 15.5h3.2l2-4.5 2.6 8 1.9-3.5h2.6"/>'],
  crop: [box(11, 3, 18, 18), box(3, 11, 18, 18), '<path d="M8.5 14.5v6.5a2.5 2.5 0 0 0 2.5 2.5h6.5M6.2 16.8h6a3 3 0 0 1 3 3v6"/>'],
  resize: [box(15, 3, 14, 14, 4), box(3, 8, 21, 21, 5), '<path d="M9 23l9-9M12.5 14H18v5.5M14.5 23H9v-5.5"/>'],
  cutout: ['<circle cx="16" cy="10" r="5.8"/><path d="M4 28.5c0-7 5-10.5 12-10.5s12 3.5 12 10.5z"/>',
    '<path d="M16 3h9a4.5 4.5 0 0 1 4.5 4.5v17A4.5 4.5 0 0 1 25 29h-9z"/>', '<path class="t" d="M16 3.5v25" stroke-dasharray="2.2 3"/>'],
  stitch: [box(3, 6, 15, 20), box(13, 6, 16, 20), '<path d="M16 21.5l3.8-4.3 2.4 2.4 1.5-1.4 2.6 2.8"/><circle class="d" cx="24" cy="12.3" r="1.5"/>'],
  report: [box(13, 3, 16, 20), box(4, 7, 19, 22), '<path d="M8.4 11.2h10.2v7H8.4zM8.4 22h10.2M8.4 25.2h6"/>'],
  motion: [box(3, 3, 19, 16), box(9, 10, 20, 18, 5), '<path d="M17 15.2v7.6l6-3.8z"/>'],
  check: [box(12, 12, 17, 17, 6), '<path d="M14.5 3l10 3.6v7.9c0 6.3-4.1 10.4-10 12.5-5.9-2.1-10-6.2-10-12.5V6.6z"/>',
    '<path d="M10.3 14.6l3 3 5.6-6"/>'],
};
export function taskArt(name) {
  const [back, front, mark] = tasks[name];
  const id = 'desk-task-' + ++count;
  return h('span', { class: 'desk-chip', html: `<svg viewBox="0 0 32 32" aria-hidden="true"><clipPath id="${id}">${front}</clipPath>` +
    `<g fill="url(#desk-tone)">${back}</g><g class="solid" fill="#fff">${front}</g>` +
    `<g clip-path="url(#${id})"><g class="seen" fill="url(#desk-tone)">${back}</g></g>` +
    `<g fill="url(#desk-frost)" stroke="#fff" stroke-width=".9">${front}</g><g class="m">${mark}</g></svg>` });
}

// ── The first task carries a small scene instead of an icon ─────────────
const grey = 'fill="none" stroke="#c3cedd" stroke-width="4.5" stroke-linecap="round"';
const paper = (x, y, turn, body, alpha = 1) => `<g transform="translate(${x} ${y}) rotate(${turn} 43 56)" opacity="${alpha}">` +
  `<rect width="86" height="116" rx="9" fill="url(#desk-paper)"/>${body}</g>`;
const lens = (x, y, w, height, body) => `<g transform="translate(${x} ${y})">` +
  `<rect width="${w}" height="${height}" rx="${height / 2}" fill="#0a1c3c" opacity=".28" filter="url(#desk-soft)" transform="translate(0 7)"/>` +
  `<rect width="${w}" height="${height}" rx="${height / 2}" fill="url(#desk-lens)"/>${body}` +
  `<rect x=".9" y=".9" width="${w - 1.8}" height="${height - 1.8}" rx="${height / 2 - .9}" fill="none" stroke="url(#desk-rim)" stroke-width="1.8"/>` +
  `<path d="M${height * .42} 6.5C${height * .6} 4.2 ${w * .4} 4 ${w * .52} 4.2" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" opacity=".9"/></g>`;
const scenes = {
  sign: paper(62, 10, 7, `<path d="M14 20h46M14 33h30" ${grey}/><path class="ink" d="M13 72c7-17 15-23 16-16s-9 18-3 18 11-18 16-18-3 15 3 15 9-12 16-13"/>`) +
    '<g transform="translate(124 69) rotate(36)"><path d="M-5-11V-50a5 5 0 0 1 10 0V-11L0 0z" fill="url(#desk-tone)" stroke="#fff" stroke-width="1.2"/>' +
    '<path class="nib" d="M0 0l3.2-7h-6.4z"/><path d="M-2-46v28" stroke="#fff" stroke-width="2" stroke-linecap="round"/></g>',
  edit: paper(70, 12, 7, `<path d="M14 20h40M14 33h56M14 76h50" ${grey}/>`) +
    lens(46, 30, 92, 46, '<text x="25" y="33.5" font-size="29" font-weight="800" fill="#13233d" letter-spacing="-1">가</text><rect class="caret" x="56" y="10.5" width="3.2" height="26" rx="1.6"/>'),
  merge: paper(26, 20, -10, `<path d="M14 22h50M14 36h34" ${grey}/>`, .62) +
    paper(70, 14, 8, `<path d="M20 24h46M26 38h34M26 52h40" ${grey}/>`) +
    lens(46, 34, 42, 42, '<path class="plus" d="M21 13v16M13 21h16"/>'),
};
export const taskScene = name => h('span', { class: 'desk-scene',
  html: `<svg viewBox="0 0 168 96" aria-hidden="true">${scenes[name]}</svg>` });
