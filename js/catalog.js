import { goalResults } from './goals.js';
import { CATEGORIES, MENU, TOOLS, getTool } from './registry.js';
import { byOrder, formerText, groupFor, groups, modeOf, pageOf, partsOf, placeOf } from './groups.js';
import { catalogMatcher, searchWords, withoutParticles } from './search.js';

// All tools has the same sections as the side menu, and each entry has one home there. A merged tool
// for two kinds of files, such as PDFs and photos, also stands in the other section, and opens at that tab.
export function sectionsFor(entries) {
  const merged = groups.filter(family => family.merged && entries.some(tool => tool.id === family.id));
  return MENU.map(group => {
    const own = entries.filter(tool => placeOf(tool.cat).group === group);
    for (const { id, items } of merged) {
      const mode = items.find(item => placeOf(getTool(item.id).cat).group === group);
      if (mode && !own.some(tool => tool.id === id)) own.push(getTool(pageOf(mode.id)));
    }
    const parts = partsOf(group, own.sort(byOrder));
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
  const former = formerText(tool.id);
  const raw = [tool.id, tool.title, label, former, tool.kw, tool.desc, categoryTerms,
    family?.id === tool.id ? family.title : ''].join(' ');
  const words = raw.normalize('NFKC').toLowerCase().match(/[a-z0-9]+/g) || [];
  for (const word of words) vocabulary.add(word);
  const name = normalize(tool.title);
  const id = normalize(tool.id);
  const terms = normalize([id, name, label, tool.kw].join(' '));
  return [tool.id, { id, name, terms, words, full: normalize([terms, tool.desc, former, categoryTerms].join(' ')) }];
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
  for (const [place, tool] of tools.entries()) {
    const family = individual || modeOf(tool.id)?.own ? null : groupFor(tool.id);
    const { id, name, terms, full, words } = index.get(tool.id);
    const exact = needle === name || needle === id;
    if (!exact && !tokens.every(token => words.some(word => word.startsWith(token)))) continue;
    // The name of a group counts for the first of its tools.
    const title = family?.id === tool.id ? normalize(family.title) : '';
    const named = !!title && matches(title);
    const score = exact || needle === title ? 6 : matches(name) ? 4 : matches(terms) ? 3 : named ? 2 : matches(full) ? 1 : 0;
    if (!score) continue;
    const key = family?.id ?? tool.id;
    found.set(key, [...found.get(key) ?? [], { tool, family, score, named, whole: !exact && (score === 6 || score === 2), place }]);
  }
  const plain = found.size ? query : withoutParticles(query);
  if (plain !== query) {
    // “PDF를 한글로” asks for a tool that starts from a PDF, as in the names of the converters.
    const starts = tool => normalize(tool.title).startsWith(searchWords(plain)[0]);
    return [...searchCatalog(tools, plain, individual, files)].sort((a, b) => starts(b) - starts(a));
  }
  return [...found.values()].map(hits => hits[0].family ? oneEntry(hits) : hits[0])
    .sort((a, b) => b.score - a.score || a.place - b.place).map(entry => entry.tool);
}

// The entry for a group opens the best of its tools, and has the name of that one or of the group.
function oneEntry(hits) {
  const { family } = hits[0], named = hits.some(hit => hit.named);
  // A page without a tab has no name of its own here, when the name of its tool says it as well.
  if (named) for (const hit of hits) if (hit.score === 4 && modeOf(hit.tool.id).inside) hit.score = 3;
  const top = Math.max(...hits.map(hit => hit.score));
  const equal = hits.filter(hit => hit.score === top);
  const best = equal.find(hit => hit.tool.id === family.id) ?? equal[0];
  let whole = best.whole || equal.length > 1, score = top, { place } = hits[0];
  // The title of a merged tool is the one on its page, so it counts as much as that of a tab.
  if (family.merged && named) {
    score = Math.max(top, 4);
    whole ||= top < 4;
  } else if (family.merged) {
    place = best.place;
    whole ||= top < 6 && hits.filter(hit => hit.score > 2).length > 1;
  }
  return { tool: whole ? { ...best.tool, title: family.title, desc: family.desc } : best.tool, score, place };
}

// Only combine suggestions when the current selection can be used in every
// suggested mode. Never introduce a default action the caller filtered out.
export function compactChoices(tools) {
  const ids = new Set(tools.map(tool => tool.id));
  return tools.flatMap(tool => {
    const family = groupFor(tool.id);
    if (!family?.shared || !ids.has(family.id) || modeOf(tool.id).own) return [tool];
    if (family.id !== tool.id) return [];
    if (!family.items.slice(1).some(item => ids.has(item.id) && !item.own)) return [tool];
    return [{ ...tool, title: family.title, desc: family.desc }];
  });
}
