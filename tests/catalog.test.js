import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchCatalog, compactChoices, sectionsFor } from '../js/catalog.js';
import { directory, groupFor, modeOf, partsOf, placeOf } from '../js/groups.js';
import { CATEGORIES, getTool, MENU, TOOLS } from '../js/registry.js';
import { acceptsSelection, actionsFor, commonActions, fileGroups } from '../js/core/file-actions.js';

// A mode with a name of its own in the lists stands for itself there.
const entryOf = ({ id }) => modeOf(id)?.own ? id : groupFor(id)?.id ?? id;

test('every menu has its home in one section, and only merged tools stand in another one as well', () => {
  const entries = directory();
  const sections = sectionsFor(entries);
  for (const entry of entries) {
    const places = sections.filter(section => section.tools.some(tool => entryOf(tool) === entry.id));
    assert.ok(places.some(section => section.id === placeOf(entry.cat).group.id && section.tools.includes(entry)), entry.id);
    assert.ok(places.length === 1 || groupFor(entry.id).merged, entry.id);
  }
  for (const { tools } of sections) assert.equal(new Set(tools.map(entryOf)).size, tools.length);
  // For photos, such an entry opens at the tab for photos.
  const photos = sections.find(section => section.id === 'image').tools.map(tool => tool.id);
  for (const id of ['image-mosaic', 'image-watermark', 'image-exif', 'image-ocr', 'photo-report']) assert.ok(photos.includes(id), id);
  assert.deepEqual(sections.map(section => section.id), MENU.map(group => group.id));
  for (const { tools, parts, hint } of sections) {
    assert.deepEqual(parts.flatMap(part => part.tools), tools);
    assert.ok(hint);
  }
});

test('the creation tools share their first cards in every list, and 3D tools have their own group', () => {
  const category = CATEGORIES.find(c => c.id === 'make');
  const other = MENU.find(group => group.id === 'other');
  assert.equal(category.title, '제작·편의 도구');
  const first = ['qr', 'stamp', 'network-check'];
  const parts = [partsOf(other, directory('other')), sectionsFor(directory()).find(s => s.id === 'other').parts]
    .map(list => list.find(part => part.title === category.title));
  for (const { tools } of [{ tools: directory('make') }, ...parts]) {
    assert.deepEqual(tools.slice(0, first.length).map(t => t.id), first);
    assert.equal(tools.some(t => t.id === 'qr-read'), false);
  }
  assert.deepEqual(directory('cad').map(t => t.id), ['model-viewer', 'model-convert', 'dwg-convert']);
  assert.deepEqual(searchCatalog(TOOLS, '3D').map(t => t.id), ['model-viewer', 'model-convert']);
});

test('each original tool name and URL id is searchable, with one result per group', () => {
  for (const tool of TOOLS) {
    for (const query of [tool.title, tool.id]) {
      const hits = searchCatalog(TOOLS, query);
      assert.equal(hits[0].id, tool.id, query);
      assert.equal(new Set(hits.map(entryOf)).size, hits.length);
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

test('group photos and Hangul files, preserving input order and archive limits', () => {
  const files = ['a.jpg','b.hwp','c.png','d.hwpx','e.docx','f.xlsx'].map(name => ({name}));
  const groups = fileGroups(files);
  assert.deepEqual(groups.get('image'), [files[0],files[2]]);
  assert.deepEqual(groups.get('hangul'), [files[1],files[3]]);
  assert.equal(groups.size,4);
  assert.deepEqual(commonActions([]),[]);
  assert.deepEqual(commonActions([{size:96*1024**2}, {size:1}]),['share-check']);
  assert.deepEqual(commonActions(Array(1001).fill({})),['share-check']);
  assert.deepEqual(commonActions(files),['archive-create','share-check']);
});

test('Latin terms match tools at word boundaries while keeping prefixes and Korean initials', () => {
  for (const query of ['Word','ＷＯＲＤ','word PDF']) {
    const hits = searchCatalog(TOOLS,query);
    assert.ok(hits.some(tool => tool.id === 'pdf-to-docx'));
    assert.ok(!hits.some(tool => tool.id === 'password'));
  }
  assert.ok(searchCatalog(TOOLS,'password').some(tool => tool.id === 'password'));
  assert.ok(searchCatalog(TOOLS,'HWP').some(tool => tool.id === 'hwp-to-pdf'));
  assert.ok(searchCatalog(TOOLS,'ㅎㅊㄱ').some(tool => tool.id === 'merge'));
});

test('editable Hangul, PDF text and AI modes have direct search results', () => {
  for (const [query,id] of [['한글 합치기','hwp-merge'],['한글 문서 합치기','hwp-merge'],
    ['한글 표 추출','hwp-extract'],['한글 메일머지','hwp-mailmerge'],['AI 화질 개선','ai-enhance'],
    ['AI 배경 제거','ai-cutout'],['PDF 원문 수정','pdf-text-edit'],['사진대지','photo-report'],
    ['내용 기준 자동 분할','split'],['중복 페이지','organize']]) {
    assert.equal(searchCatalog(TOOLS,query)[0]?.id,id,query);
  }
});
