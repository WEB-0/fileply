import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS, CATEGORIES, MENU, getTool } from '../js/registry.js';
import { directory, groups, groupFor, headingOf, modeOf, partsOf, placeOf, quickTools } from '../js/groups.js';

test('every operation has exactly one entry in the directory', () => {
  const grouped = groups.flatMap(group => group.items.map(item => item.id));
  assert.equal(new Set(grouped).size, grouped.length);
  for (const id of grouped) assert.ok(getTool(id) && !getTool(id).href, id);
  const represented = directory().flatMap(tool =>
    groupFor(tool.id)?.items.map(item => item.id) ?? [tool.id]);
  assert.deepEqual(represented.sort(), TOOLS.map(t => t.id).sort());
});
test('category cards point to operations that belong to that category', () => {
  for (const { id } of CATEGORIES) {
    const entries = directory(id);
    const visible = tool => tool.cat === id || tool.also?.includes(id);
    assert.ok(entries.every(tool => visible(getTool(tool.id))), id);
    const key = tool => modeOf(tool.id)?.own ? tool.id : groupFor(tool.id)?.id ?? tool.id;
    assert.deepEqual(entries.map(key).sort(), [...new Set(TOOLS.filter(visible).map(key))].sort());
  }
});
test('the menu has six groups, and every category has one place in them', () => {
  assert.deepEqual(MENU.map(group => group.title), ['PDF', '한글', '이미지', '영상·소리', '3D·CAD', '기타 도구']);
  const placed = MENU.flatMap(group => group.parts.flatMap(part => part.categories));
  assert.deepEqual([...placed].sort(), CATEGORIES.map(category => category.id).sort());
  for (const { id } of CATEGORIES) {
    const { group, part } = placeOf(id);
    assert.ok(group.id === id || part.categories.includes(id), id);
  }
  for (const group of MENU) assert.equal(placeOf(group.id).group, group);
  assert.equal(placeOf('school'), undefined);
});
test('a group shows each of its tools once under its headings, its own ones first', () => {
  for (const group of MENU) {
    const entries = directory(group.id), parts = partsOf(group, entries);
    assert.deepEqual(parts.map(part => part.title), group.parts.map(part => part.title));
    assert.deepEqual(parts.flatMap(part => part.tools.map(tool => tool.id)).sort(), entries.map(tool => tool.id).sort());
    for (const { tools, categories } of parts) {
      const own = tools.map(tool => categories.includes(tool.cat));
      assert.deepEqual(own, [...own].sort((a, b) => b - a), group.id);
    }
  }
  // The tasks that people look for most open each list.
  for (const [id, first] of [['organize', 'organize'], ['edit', 'edit'], ['optimize', 'compress'], ['view', 'viewer'],
    ['image', 'image-compress'], ['hangul', 'hwp-edit'], ['cad', 'model-viewer']]) assert.equal(directory(id)[0].id, first);
  // Editing and signing leads the PDF tools, then the tool for pages.
  assert.deepEqual(partsOf(MENU[0], directory('pdf')).slice(0, 2).map(part => part.tools[0].id), ['edit', 'organize']);
  // The same two open the first page, which has two full rows of four.
  const quick = quickTools();
  assert.deepEqual(quick.slice(0, 2).map(tool => tool.title), ['PDF 편집·서명', 'PDF 페이지 선택 편집']);
  assert.equal(quick.length, 8);
  assert.equal(quick.at(-1).title, '개인정보 가리기');
});
