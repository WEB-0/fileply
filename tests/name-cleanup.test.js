import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nameParts, inferRule, planNames, officialParts } from '../js/core/name-cleanup.js';
import { officialPlan } from '../js/core/official-names.js';
import { zipCopies } from '../js/core/disk-zip.js';
import { searchCatalog } from '../js/catalog.js';
import { TOOLS } from '../js/registry.js';
import { acceptsSelection, actionsFor, kindOf, pickAccept } from '../js/core/file-actions.js';
import { rankChoices } from '../js/core/recommendations.js';

const plan = (names, rule) => planNames(names.map(name => ({ name })), rule);
const rename = (...args) => plan(...args).map(row => row.name);
const clean = (names, options = { labels: 'attachments' }) => officialPlan(names.map(name => ({ name })), options).map(row => row.name);
const names = [
  '교육지원청 행정지원과_2026년 학교 안내 (여의도중-123 (본문)).HWP',
  '교육청_운영_자료(수정안) (가상학교-42 (붙임 2)).hwpx',
  '기관_회의 (안) (기관명-12).pdf',
  '기관_연수(기관명-24 (첨부1)).xlsx',
  '기관_제목 (예시학교-123 (본문))',
];
test('preserve subject punctuation, attachment labels, extension case and extensionless files', () => {
  assert.deepEqual(clean(names), ['2026년 학교 안내.HWP','운영_자료(수정안) (붙임 2).hwpx','회의 (안).pdf','연수 (첨부1).xlsx','제목']);
  assert.deepEqual(clean(['기관_제목 （학교-1 （본문））.hwp'.normalize('NFD')]), ['제목.hwp']);
  assert.equal(clean([names[1]], {})[0], '운영_자료(수정안).hwpx');
  assert.equal(clean([names[0]], { front: false, labels: 'all' })[0], '교육지원청 행정지원과_2026년 학교 안내 (본문).HWP');
  assert.deepEqual(clean(names, { labels: 'number' }), ['2026년 학교 안내 (여의도중-123).HWP',
    '운영_자료(수정안) (가상학교-42 (붙임 2)).hwpx','회의 (안) (기관명-12).pdf','연수 (기관명-24 (첨부1)).xlsx','제목 (예시학교-123)']);
});
test('leave ambiguous, empty or unrelated names alone', () => {
  const input = ['비용_정산(안).pdf', '수업 (학교-42).hwp', 'a_ (학교-1).hwp','a_자료 (2025-2026).pdf',
    '가_나 (학교-12 (본문).hwp','IMG_2026.jpg', '과제.pdf','자료_표 (학교-1 (미완성)).png', '.gitignore'];
  assert.deepEqual(clean(input), input);
  assert.equal(officialParts('안내 (시안)'), null);
});
test('a representative subject generalizes across sender lengths, nested groups and suffix numbers', () => {
  const stem = nameParts(names[0]).stem;
  const start = stem.indexOf('_') + 1, end = stem.indexOf(' (');
  const selected = inferRule(stem, start, end);
  assert.deepEqual(rename([...names, '사진_아침 (시안).png'], selected),
    ['2026년 학교 안내.HWP','운영_자료(수정안).hwpx','회의 (안).pdf','연수.xlsx','제목','사진_아침 (시안).png']);
  assert.deepEqual(rename([names[1]], inferRule(stem, 0, start, { remove: true })), ['운영_자료(수정안) (가상학교-42 (붙임 2)).hwpx']);
  assert.deepEqual(rename([names[1]], inferRule(stem, end, stem.length, { remove: true })), ['교육청_운영_자료(수정안).hwpx']);
  assert.equal(inferRule(stem, 3, 3), null);
  assert.equal(inferRule(stem, 0, stem.length, { remove: true }), null);
});
test('infer delimiter occurrences from outside and ignore nonmatching names', () => {
  const rule = inferRule('제출_1_내용_가', 5, 7);
  assert.deepEqual(rename(['다른기관_22_최종_계획_을.pdf','다른기관_22_제목.png','문서.xlsx'],rule),
    ['최종_계획.pdf','다른기관_22_제목.png','문서.xlsx']);
  assert.deepEqual(rename(['ABC월별(첫째 (봄)).pdf','ABC겨울(연말).pptx'], inferRule('ABC월별(첫째 (봄))',3,5)),
    ['월별.pdf','겨울.pptx']);
  assert.deepEqual(rename(['A임시안.txt','B임시본.csv','C임시임시.hwp'],inferRule('A임시안',1,3,{remove:true})),['A안.txt','B본.csv','C임시임시.hwp']);
});
test('custom literal and counted cuts treat graphemes as characters and reject empty stems', () => {
  const rule = { mode:'manual', left:{type:'count',value:1}, right:{type:'literal',value:'-old'}, find:'[1]',replace:'생각',prefix:'새 ',suffix:'!' };
  assert.deepEqual(rename(['👩‍🏫[1]-old.tar.gz','a-old.pdf','[1]new.xlsx'],rule),['새 생각!.tar.gz','a-old.pdf','[1]new.xlsx']);
  assert.deepEqual(rename(['ab제목xyz.txt','ab새 제목xyz.csv'], inferRule('ab제목xyz',2,4,{count:true})),['제목.txt','새 제목.csv']);
  const trim = { mode:'manual', left:{type:'marker',value:'_'}, right:{type:'marker',value:'('} };
  assert.equal(rename([names[1]],trim)[0],'운영_자료(수정안).hwpx');
  assert.ok(plan(['file.pdf'],{mode:'manual',prefix:'한'.repeat(90)})[0].long);
});
test('resolve collisions after protecting original names, independent of case', () => {
  const rows = plan(['부서_제목.pdf','제목.PDF','기관_제목.pdf','제목 (2).pdf'], { mode: 'manual', left: { type: 'marker', value: '_' } });
  assert.deepEqual(rows.map(r=>r.name), ['제목 (3).pdf','제목.PDF','제목 (4).pdf','제목 (2).pdf']);
  assert.deepEqual(rows.map(r=>r.numbered), [true,false,true,false]);
});
test('search by title or keyword and accept mixed selections', () => {
  for (const q of ['파일 이름 일괄 변경','batch rename']) {
    assert.equal(searchCatalog(TOOLS,q)[0].id,'batch-rename');
  }
  for (const q of ['공문', '공문 파일명 정리', '업무관리', '문서번호', '붙임']) assert.equal(searchCatalog(TOOLS,q)[0].id, 'official-rename');
  // Words for both kinds of names lead to the tool that has a tab for each of them.
  assert.equal(searchCatalog(TOOLS,'파일명')[0].title, '파일 이름 바꾸기');
  assert.ok(searchCatalog(TOOLS,'파일명',true).some(x => x.id === 'batch-rename'));
  assert.ok(acceptsSelection('batch-rename',[{name:'a.hwp'},{name:'b.unknown'}]));
});
test('ZIP copies preserve original bytes and cancellation', async () => {
  const outputs = [{name:'제목.hwp',blob:new Blob([new Uint8Array([0,255,3])])}];
  const zip = await zipCopies(outputs);
  const data = new Uint8Array(await zip.arrayBuffer());
  const offset = 30 + new TextEncoder().encode('제목.hwp').length;
  assert.deepEqual([...data.slice(offset,offset+3)], [0,255,3]);
  await assert.rejects(zipCopies(outputs, { signal: AbortSignal.abort() }), { name:'AbortError' });
});

test('numbering preserves compound extensions and rechecks final UTF-8 length', () => {
  assert.deepEqual(rename(['작업.custom_ext'], { mode:'manual', suffix:'_1' }), ['작업_1.custom_ext']);
  const rule = { mode:'manual', left:{ type:'marker', value:'_' } };
  const rows = plan(['가_자료.tar.gz', '나_자료.TAR.GZ', '자료 (2).tar.gz'], rule);
  assert.deepEqual(rows.map(r => r.name), ['자료.tar.gz', '자료 (3).TAR.GZ', '자료 (2).tar.gz']);
  const stem = '한'.repeat(83);
  const names = plan([stem + '.pdf', '가_' + stem + '.PDF'], rule);
  assert.deepEqual(names.map(row => row.long), [false, true]);
});

test('ZIP validation rejects unsafe counts, oversized final names and truncated reads', async () => {
  const empty = { name: 'empty.txt', blob: new Blob([]) };
  assert.ok((await zipCopies([empty])).size > 0);
  const long = { ...empty, name: '한'.repeat(83) + '.pdf' };
  const stub = size => ({ name:'short.hox', blob:{ size, slice:() => new Blob(['x']) } });
  for (const outputs of [[], Array(10001).fill(empty), [long, long], [stub(5)], [stub(-1)], [stub(Infinity)]]) {
    await assert.rejects(zipCopies(outputs), { name:'UserError' });
  }
  const controller = new AbortController();
  await assert.rejects(zipCopies([stub(1)], {
    signal: controller.signal, progress: () => controller.abort(),
  }), { name:'AbortError' });
});

test('prefer official cleanup only for matching selections and keep HOX and ODT out of conversion tools', () => {
  const ranked = files => rankChoices(actionsFor(files).map(id => ({ id })), files).map(tool => tool.id);
  const document = { name:'가상부서_연수 안내 (예시기관-1 (본문)).pdf' };
  assert.equal(ranked([document])[0], 'official-rename');
  const mixed = [document, {name:'일반.pdf'}];
  assert.equal(ranked(mixed)[0], 'merge');
  assert.ok(acceptsSelection('official-rename', mixed));
  for (const ext of ['.hox', '.odt']) {
    const file = { name:'연수 안내 [예시기관-1 (정보)]' + ext };
    assert.ok(pickAccept.split(',').includes(ext));
    assert.equal(kindOf(file), '');
    assert.equal(ranked([file])[0], 'official-rename');
    assert.ok(!acceptsSelection('hwp-to-pdf', [file]));
  }
});
