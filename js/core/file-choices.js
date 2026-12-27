import { compactChoices } from '../catalog.js';
import { english, uiText } from '../lang.js';
import { h, icon } from './dom.js';
import { comparable, compareFiles } from './visual-compare.js';
import { sheetHints } from './photo-specs.js';
import { shelf } from './shelf.js';
import { toolArt } from './tool-art.js';

// Prioritise the same actions on the home screen, in Work files and after export.
// The caller already checked format compatibility and supplies the current file(s).
export function fileChoices(tools, run, { home = false, files = [], limit = 4, sheet } = {}) {
  const priority = tools.some(tool => tool.id === 'image-compress' || tool.id === 'image-resize')
    ? ['image-to-pdf', 'image-compress', 'photo-form', 'share-check', 'image-resize', 'batch-convert', 'image-convert']
    : ['edit', 'merge', 'batch-convert', 'compress', 'share-check', 'split', 'organize'];
  if (sheet || (files.length === 1 && sheetHints.has(files[0]))) priority.unshift('id-photo');
  const rank = id => priority.includes(id) ? priority.indexOf(id) : priority.length;
  const buttons = compactChoices(tools).sort((a,b) => rank(a.id) - rank(b.id)).map(tool =>
    h('button', { type: 'button', class: home ? '' : 'chip', dataset: { tool: tool.id },
      title: tool.desc, onclick: () => run(tool.id) },
      home ? toolArt(tool.icon) : null, tool.title, home ? icon('arrowR', 'start-arrow') : null));
  const source = files.length === 1 && shelf.sourceOf(files[0]);
  const pair = source ? [source, files[0]] : files;
  if (comparable(pair)) {
    buttons.splice(source ? 0 : 1, 0, h('button', { type: 'button', class: home ? 'start-compare' : 'chip tray-compare',
      onclick: () => compareFiles(pair, !!source) }, home ? toolArt('compare') : null,
      source ? uiText('원본 비교') : english ? 'Compare pair' : '두 파일 비교'));
  }
  if (buttons.length <= limit) return buttons;
  const rest = buttons.slice(limit);
  const more = h('button', { type: 'button', class: home ? 'choices-more' : 'chip choices-more',
    onclick() { toggle(more.getAttribute('aria-expanded') !== 'true'); } });
  function toggle(open) {
    more.setAttribute('aria-expanded', String(open));
    more.textContent = open ? (english ? 'Show less' : '접기')
      : (english ? 'More tools (' : '도구 더 보기 (') + rest.length + ')';
    for (const button of rest) button.hidden = !open;
    if (open) rest[0].focus({ preventScroll: true });
  }
  toggle(false);
  return [...buttons, more];
}
