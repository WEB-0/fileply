import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sectionsFor } from '../js/catalog.js';
import { drawingOf } from '../js/core/tool-icons.js';
import { directory, groups } from '../js/groups.js';
import { getTool, MENU, TOOLS } from '../js/registry.js';

test('every tool and every group of tools has an icon', () => {
  for (const tool of [...TOOLS, ...groups]) {
    const [back, front, mark] = drawingOf(tool) ?? [];
    assert.ok(back && front && mark, tool.id);
    assert.doesNotMatch(drawingOf(tool).join(''), /undefined|NaN/, tool.id);
  }
});

// A PDF and a photo can have the same icon for the same work, in the colour of their group.
test('no two tools of a list have the same icon', () => {
  const lists = [...sectionsFor(directory()).map(section => section.tools), ...MENU.map(({ id }) => directory(id))];
  for (const list of lists) {
    const seen = new Map();
    for (const tool of list) {
      const shape = drawingOf(tool).join('');
      assert.ok(!seen.has(shape), `${tool.id} = ${seen.get(shape)}`);
      seen.set(shape, tool.id);
    }
  }
});
