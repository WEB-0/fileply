import { rankChoices } from './recommendations.js';
import { compactChoices } from '../catalog.js';
import { english, uiText } from '../lang.js';
import { h, icon } from './dom.js';
import { comparable, compareFiles } from './visual-compare.js';
import { sheetHints } from './photo-specs.js';
import { shelf } from './shelf.js';
import { toolArt } from './tool-art.js';

// Prioritise the same actions on the home screen, in Work files and after export.
// The caller already checked format compatibility and supplies the current file(s).
export function fileChoices(tools, run, { home = false, files = [], limit = 4, sheet, after } = {}) {
  const printSheet = sheet || (files.length === 1 && sheetHints.has(files[0]));
  const choices = rankChoices(compactChoices(tools), files, { sheet: printSheet, after });
  // Keep the combined PDF shortcut on the first screen beside individual tasks.
  if (home && files.length > 1) {
    const index = choices.findIndex(tool => tool.id === 'workflow');
    if (index > 1) choices.splice(1, 0, choices.splice(index, 1)[0]);
  }
  const buttons = choices.map(tool =>
    h('button', { type: 'button', class: home ? '' : 'chip', dataset: { tool: tool.id },
      title: tool.desc, onclick: () => run(tool.id) },
      home ? toolArt(tool.icon) : null, tool.title, home ? icon('arrowR', 'start-arrow') : null));
  // Result rows already have their own comparison button.
  const source = !after && files.length === 1 && shelf.sourceOf(files[0]);
  const pair = source ? [source, files[0]] : files;
  if (!after && comparable(pair)) {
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
