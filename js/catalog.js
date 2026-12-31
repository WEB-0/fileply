import { goalResults } from './goals.js';
import { CATEGORIES, MENU, TOOLS } from './registry.js';
import { groupFor, partsOf, placeOf } from './groups.js';
import { catalogMatcher, searchWords } from './search.js';

// All tools has the same sections as the side menu, and each entry has one home there.
export function sectionsFor(entries) {
  return MENU.map(group => {
    const own = entries.filter(tool => placeOf(tool.cat).group === group);
    const parts = partsOf(group, own);
    return { ...group, parts, tools: parts.flatMap(part => part.tools) };
  }).filter(section => section.tools.length);
}

const normalize = value => searchWords(value).join('');
// Keep the original punctuation and word boundaries for Latin format names.
// A query for Word should not also find "password".
const vocabulary = new Set();
const index = new Map(TOOLS.map(tool => {
  const family = groupFor(tool.id);
  const label = family?.items.find(item => item.id === tool.id)?.label;
  const category = CATEGORIES.find(c => c.id === tool.cat);
  const categoryTerms = category.searchTitle ?? category.title;
  const raw = [tool.id, tool.title, label, tool.kw, tool.desc, categoryTerms,
    family?.id === tool.id ? family.title : ''].join(' ');
  const words = raw.normalize('NFKC').toLowerCase().match(/[a-z0-9]+/g) || [];
  for (const word of words) vocabulary.add(word);
  const name = normalize(tool.title);
  const id = normalize(tool.id);
  const terms = normalize([id, name, label, tool.kw].join(' '));
  return [tool.id, { id, name, terms, words, full: normalize([terms, tool.desc, categoryTerms].join(' ')) }];
}));

// Broad searches return one result per family. A specific operation still opens
// directly. Saved and recent items retain every individual shortcut.
export function searchCatalog(tools, query, individual = false, files = []) {
  if (!query) return tools;
  const goals = goalResults(tools, query, files);
  if (goals) return goals;
  const matches = catalogMatcher(query);
  const needle = normalize(query);
  const tokens = searchWords(query).filter(word => /^[a-z][a-z0-9]{2,}$/.test(word) && vocabulary.has(word));
  const found = new Map();
  for (const tool of tools) {
    const family = groupFor(tool.id);
    const { id, name, terms, full, words } = index.get(tool.id);
    const key = !individual && family ? family.id : tool.id;
    const primary = family?.id === tool.id;
    const exact = needle === name || needle === id;
    if (!exact && !tokens.every(token => words.some(word => word.startsWith(token)))) continue;
    const score = exact ? 6 : matches(name) ? 4 : matches(terms) ? 3 : matches(full) ? 1 : 0;
    const grouped = primary && matches(normalize(family.title));
    if (!score && !grouped) continue;
    const previous = found.get(key);
    const rank = Math.max(score, grouped ? 2 : 0);
    if (previous && previous.rank > rank) continue;
    const tied = previous?.rank === rank;
    const best = tied && !primary ? previous.tool : tool;
    const showGroup = !individual && family && !exact && (tied || (grouped && score <= 2));
    found.set(key, { rank, tool: showGroup ? { ...best, title: family.title, desc: family.desc } : best });
  }
  return [...found.values()].sort((a, b) => b.rank - a.rank).map(entry => entry.tool);
}

// Only combine suggestions when the current selection can be used in every
// suggested mode. Never introduce a default action the caller filtered out.
export function compactChoices(tools) {
  const ids = new Set(tools.map(tool => tool.id));
  return tools.flatMap(tool => {
    const family = groupFor(tool.id);
    if (!family?.shared || !ids.has(family.id)) return [tool];
    if (family.id !== tool.id) return [];
    if (!family.items.slice(1).some(item => ids.has(item.id))) return [tool];
    return [{ ...tool, title: family.title, desc: family.desc }];
  });
}
