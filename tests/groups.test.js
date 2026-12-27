import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS, CATEGORIES, getTool } from '../js/registry.js';
import { directory, groups, groupFor } from '../js/groups.js';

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
    const key = tool => groupFor(tool.id)?.id ?? tool.id;
    assert.deepEqual(entries.map(key).sort(), [...new Set(TOOLS.filter(visible).map(key))].sort());
  }
});
