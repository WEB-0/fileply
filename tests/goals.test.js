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
test('no size guess for invalid, unrelated or ambiguous requests',()=>{
  for (const q of ['-5MB','0 MB','0.0001MB','10MB 5MB','5-10MB','10MB subtitles','1.5KB','5MB 이상','5 GB']) {
    assert.equal(goalResults(TOOLS,q),null,q);
  }
  assert.deepEqual(search('사진 21MB',[photo]),[]);
});
