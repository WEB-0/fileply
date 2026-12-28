import test from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS, getTool } from '../js/registry.js';
import { goalResults } from '../js/goals.js';
import { searchCatalog } from '../js/catalog.js';
import { selectionActions } from '../js/core/file-actions.js';

const pdf = {name:'sample.pdf'};
const photo = {name:'a.jpg'};
const search = (q,files) => searchCatalog([...selectionActions(files)].map(getTool),q,false,files);

test('combine and per-file choices use only compatible tools', () => {
  for (const query of ['두 파일 합치기','하나로 합치기','전부 PDF로 합치기','merge two files']) {
    assert.equal(search(query,[pdf,photo])[0].id,'merge');
  }
  for (const query of ['5MB 이하','５ ＭＢ 이하','PDF under 5 MB','PDF 5메가 이하']) {
    const mixed=search(query,[pdf,photo]);
    assert.deepEqual(mixed.map(t=>t.id),['workflow']);
    assert.deepEqual(mixed[0].settings,{product:'bounded',limitMB:5});
  }
  assert.deepEqual(search('5 MB',[pdf,pdf]).map(t=>t.id),['workflow','compress']);
  assert.deepEqual(search('각각 500KB',[pdf,pdf]).map(t=>t.id),['compress']);
  assert.deepEqual(search('합쳐서 5MB',[pdf,pdf]).map(t=>t.id),['workflow']);
  assert.deepEqual(search('사진 500KB',[photo])[0].settings,{mode:'target',target:500});
  assert.equal(search('photo 0.5 MB',[photo])[0].settings.target,500);
  assert.equal(search('용량 줄이기',[pdf,photo])[0].id,'workflow');
  assert.deepEqual(search('사진 500KB',[pdf,photo]),[]);
  assert.deepEqual(search('5MB',[pdf,{name:'a.mp4'}]),[]);
  assert.equal(searchCatalog(TOOLS,'PDF under 1.001 MB')[0].settings.limitMB,1.001);
  assert.ok(!getTool('compress').settings);
});
test('Hangul goals prefer editable copies unless the user requests PDF',()=>{
  const docs = [{name:'A.hwp'},{name:'B.HWPX'}];
  assert.equal(search('두 파일 합치기',docs)[0].id,'hwp-merge');
  assert.equal(search('전부 PDF로 합치기',docs)[0].id,'merge');
  for (const query of ['한글 5MB 이하','HWPX under 5 MB','5MB','각각 5메가']) {
    const [match] = search(query,docs);
    assert.equal(match.id,'hwp-manage');
    assert.deepEqual(match.settings,{level:'target', limitMB:5});
  }
  assert.equal(search('5MB PDF',docs)[0].id,'workflow');
  assert.equal(searchCatalog(TOOLS,'한글 500KB')[0].settings.limitMB,.5);
  assert.deepEqual(search('한글 5MB',[pdf]),[]);
});
test('no size guess for invalid, unrelated or ambiguous requests',()=>{
  for (const q of ['-5MB','0 MB','0.0001MB','10MB 5MB','5-10MB','10MB subtitles','1.5KB','5MB 이상','5 GB']) {
    assert.equal(goalResults(TOOLS,q),null,q);
  }
  assert.deepEqual(search('사진 21MB',[photo]),[]);
});
