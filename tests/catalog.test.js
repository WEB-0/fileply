import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchCatalog, compactChoices, sectionsFor } from '../js/catalog.js';
import { directory, groupFor } from '../js/groups.js';
import { getTool, TOOLS } from '../js/registry.js';
import { acceptsSelection, actionsFor } from '../js/core/file-actions.js';

test('all menus appear in one section each', () => {
  const entries = directory();
  const listed = sectionsFor(entries).flatMap(section => section.tools);
  assert.deepEqual(listed.map(t => t.id).sort(), entries.map(t => t.id).sort());
});

test('each original tool name and URL id is searchable, with one result per group', () => {
  for (const tool of TOOLS) {
    for (const query of [tool.title, tool.id]) {
      const hits = searchCatalog(TOOLS, query);
      assert.equal(hits[0].id, tool.id, query);
      assert.equal(new Set(hits.map(t => groupFor(t.id)?.id ?? t.id)).size, hits.length);
    }
  }
  assert.equal(searchCatalog(TOOLS, '서명')[0].id, 'sign');
  assert.equal(searchCatalog(TOOLS, '회전 쪽')[0].id, 'rotate-pages');
  const saved = ['pdf-to-docx','pdf-to-image'].map(getTool);
  assert.deepEqual(searchCatalog(saved, 'PDF', true), saved);
  assert.equal(searchCatalog(saved, 'PDF').length,1);
});

test('primary actions stay compatible and single-file actions never take a subset', () => {
  const pdf = { name: 'book.pdf', type:'application/pdf' };
  const image = { name: 'photo.jpg', type:'image/jpeg' };
  for (const files of [[pdf], [pdf,pdf], [image], [image,image], [pdf,image], [{name:'a.hwpx'}]]) {
    const ids = actionsFor(files);
    const choices = compactChoices(ids.map(getTool));
    assert.ok(choices.every(choice => ids.includes(choice.id)));
  }
  assert.ok(acceptsSelection('pdf-to-text',[pdf]));
  assert.ok(!acceptsSelection('pdf-to-text',[pdf,pdf]));
  assert.ok(!acceptsSelection('pdf-to-text',[pdf,image]));
  assert.ok(acceptsSelection('rotate-pages',[pdf,pdf]));
  assert.ok(!acceptsSelection('sign',[pdf,pdf]));
  assert.ok(!acceptsSelection('image-split',[pdf]));
  assert.ok(acceptsSelection('image-adjust',[image,image]));
});
