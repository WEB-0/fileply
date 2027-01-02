import test from 'node:test';
import assert from 'node:assert/strict';
import { pageBlocks, readPages } from '../js/tools/_hwp-text.js';
import { blockLines, exportText } from '../js/tools/_text-export.js';

// The pause between pages uses a message channel, which would keep Node running.
globalThis.MessageChannel = class {
  port1 = {};
  port2 = { postMessage:() => setImmediate(() => this.port1.onmessage()) };
};

// A page as rhwp describes it: boxes in a tree, and a list of the same runs with their place in the paragraph.
const box = (x, y, w=100, h=10) => ({ x, y, w, h });
const run = (text, x, y, place, w=text.length * 10) => ({ type:'TextRun', text, bbox:box(x, y, w), pi:place?.pi ?? 0, place });
const line = (y, ...children) => ({ type:'TextLine', bbox:box(10, y), pi:0, children });
const cell = (x, y, w, h, ...children) => ({ type:'Cell', bbox:box(x, y, w, h), children });
const text = (value, y, pi, start=0) => line(y, run(value, 10, y, { pi, start }));

function open(children, { stored={}, forms={} }={}) {
  const tree = { type:'Page', bbox:box(0, 0, 800, 1000), children }, runs = [];
  (function collect(node) {
    if (node.type === 'TextRun') runs.push({ text:node.text, ...(node.place && { charStart:node.place.start ?? 0, secIdx:0, paraIdx:node.pi }), ...node.style });
    node.children?.forEach(collect);
  })(tree);
  return {
    getPageRenderTree:() => JSON.stringify(tree),
    getPageTextLayout:() => JSON.stringify({ runs }),
    getTextRange:(section, paragraph) => stored[paragraph] ?? '',
    getFormObjectAt:(page, x) => JSON.stringify(forms[Math.round(x)] ?? { found:false }),
  };
}
const read = (children, options) => pageBlocks(open(children, options), 0);

test('a wrapped line goes on and a line break ends it', () => {
  assert.deepEqual(read([text('첫 줄', 10, 1), text('둘째', 20, 1, 4), text(' 줄', 30, 1, 6), text('다음 문단', 40, 2)]),
    ['첫 줄', '둘째 줄', '다음 문단']);
  // A note shifts every later place by one, so the stored paragraph decides.
  const lines = [text('각주 뒤 긴 ', 10, 3), text('문단', 20, 3, 8), text('새 줄', 30, 3, 12)];
  assert.deepEqual(read(lines, { stored:{ 3:'각주 뒤 긴 문단\n새 줄' } }), ['각주 뒤 긴 문단', '새 줄']);
});

test('list numbers get a space and repeated or unprinted text is left out', () => {
  const hint = { ...run('여기에 입력', 60, 20), style:{ italic:true, textColor:'#ff0000' } };
  assert.deepEqual(read([
    { type:'Header', bbox:box(0, 0), children:[text('머리말', 1, 9)] },
    line(10, run('1.', 10, 10), run('사업명', 35, 10, { pi:1 })),
    line(20, run('이름: ', 10, 20, { pi:2 }), hint),
    { type:'Footer', bbox:box(0, 900), children:[text('- 1 -', 900, 9)] },
  ]), ['1. 사업명', '이름: ']);
});

const table = { type:'Table', bbox:box(10, 100, 300, 60), children:[
  cell(10, 100, 200, 20, text('구분', 102, 0)), cell(210, 100, 100, 20, text('금액', 102, 0)),
  cell(10, 120, 100, 40, text('인건비', 122, 0)), cell(110, 120.4, 100, 20, text('책임', 122, 0)), cell(210, 120, 100, 20, text('100', 122, 0)),
  cell(110, 140, 100, 20, text('보|조', 142, 0)), cell(210, 140, 100, 20, text('50', 142, 0), text('(예정)', 152, 1)),
] };

test('tables keep their cells and merged cells', () => {
  const [before, block, after] = read([text('앞', 90, 1), table, text('뒤', 170, 3)]);
  assert.equal(before, '앞');
  assert.equal(after, '뒤');
  assert.deepEqual(block.rows.map(row => row.map(c => [c.blocks.join('/'), c.col, c.colSpan, c.rowSpan])), [
    [['구분', 0, 2, 1], ['금액', 2, 1, 1]],
    [['인건비', 0, 1, 2], ['책임', 1, 1, 1], ['100', 2, 1, 1]],
    [['보|조', 1, 1, 1], ['50/(예정)', 2, 1, 1]],
  ]);
  assert.deepEqual(blockLines([block]), ['구분\t\t금액', '인건비\t책임\t100', '\t보|조\t50', '\t\t(예정)']);
});

test('captions, boxes, form fields and notes are read where they appear', () => {
  const caption = { ...text('표 1. 예산', 92, 0), captionOwner:{ paraIdx:2, controlIdx:0, controlKind:'table' } };
  const form = (x, y) => ({ type:'Form', bbox:box(x, y, 60) });
  const blocks = read([
    text('본문', 50, 1), table, caption, line(100, run('', 10, 100, { pi:2 })),
    line(200, form(10, 200), form(110, 200)),
    { type:'FootnoteArea', bbox:box(10, 900), children:[line(900, run('1)', 10, 900), run('각주', 35, 900, { pi:7 }))] },
    { type:'Rect', bbox:box(10, 20), children:[{ type:'TextBox', bbox:box(12, 22), children:[text('제목', 24, 0)] }] },
  ], { forms:{ 40:{ formType:'CheckBox', value:1, caption:'R&&D' }, 140:{ formType:'CheckBox', value:0, caption:'없음' } } });
  assert.deepEqual(blocks.map(block => typeof block === 'string' ? block : '[표]'),
    ['제목', '본문', '표 1. 예산', '[표]', '', '☑ R&D ☐ 없음', '1) 각주']);
});

test('text beside an inline table is kept on both sides of it', () => {
  assert.deepEqual(blockLines(read([
    run('앞 ', 10, 100, { pi:1, start:0 }), table, run('뒤', 320, 100, { pi:1, start:3 }),
  ])).filter(value => /앞|뒤/.test(value)), ['앞 ', '뒤']);
});

test('text files, web pages and Markdown carry the table', async () => {
  const pages = [read([text('앞', 90, 1), table]), '일반 글\n둘째 줄'];
  const save = async format => (await exportText('문서', pages, format)).text;
  assert.equal(await save('txt'), '앞\n구분\t\t금액\n인건비\t책임\t100\n\t보|조\t50\n\t\t(예정)\n\n일반 글\n둘째 줄\n');
  const html = await save('html');
  assert.match(html, /<td colspan="2">구분<\/td><td>금액<\/td>/);
  assert.match(html, /<td rowspan="2">인건비<\/td>/);
  assert.match(html, /<section>일반 글\n둘째 줄<\/section>/);
  assert.equal(await save('md'), ['앞', '| 구분 |  | 금액 |\n| --- | --- | --- |\n| 인건비 | 책임 | 100 |\n|  | 보\\|조 | 50<br>\\(예정\\) |',
    '---', '일반 글  \n둘째 줄\n'].join('\n\n'));
});

const one = (value, col, colSpan, rowSpan=1) => ({ col, colSpan, rowSpan, blocks:[value].flat() });

test('what follows a merged cell stays in its own column', async () => {
  const block = { widths:[1, 1, 1, 1], rows:[
    [one('부서', 0, 1, 2), one('참가 인원', 1, 2), one('비고', 3, 1, 2)], [one('학생', 1, 1), one('교직원', 2, 1)],
    [one('1팀', 0, 1), one('120', 1, 1), one('60', 2, 1), one('버스', 3, 1)], [one('합계', 0, 1), one('180', 1, 2), one('확인', 3, 1)],
  ] };
  assert.deepEqual(blockLines([block]), ['부서\t참가 인원\t\t비고', '\t학생\t교직원', '1팀\t120\t60\t버스', '합계\t180\t\t확인']);
  // None of these rows shows all columns. The third number belongs to both.
  const uneven = { widths:[1, 1, 1, 1], rows:[[one('가', 0, 2), one('1', 2, 1), one('2', 3, 1)], [one('나', 0, 1), one('3', 1, 1), one('4', 2, 2)]] };
  assert.deepEqual(blockLines([uneven]), ['가\t\t1\t2', '나\t3\t4']);
  assert.equal((await exportText('표', [[uneven]], 'md')).text, '| 가 |  | 1 | 2 |\n| --- | --- | --- | --- |\n| 나 | 3 | 4 |  |\n');
});

test('the cells of an uneven form stand next to each other', () => {
  const form = { widths:new Array(9).fill(1), rows:[
    [one('이름', 0, 2), one('김가상', 2, 3), one('생일', 5, 2), one('3월 1일', 7, 2)], [one('주소', 0, 1), one('서울', 1, 8)],
    [one('학교', 0, 3), one('가상초', 3, 1), one('학년', 4, 2), one('3', 6, 3)], [one('위와 같이 신청합니다.', 0, 9)], [one('서명', 0, 8), one('(인)', 8, 1)],
  ] };
  assert.deepEqual(blockLines([form]), ['이름\t김가상\t생일\t3월 1일', '주소\t서울', '학교\t가상초\t학년\t3', '위와 같이 신청합니다.', '서명\t(인)']);
});

test('Markdown lists the cells of an uneven form and takes framed text out of it', async () => {
  const form = { widths:[1, 1, 1, 1], rows:[
    [one('형태', 0, 1), one('가', 1, 3)], [one('유형', 0, 1), one('나', 1, 1), one('다', 2, 2)], [one(['본문', '둘째 줄'], 0, 4)],
  ] };
  assert.equal((await exportText('양식', [[form]], 'md')).text,
    '| 형태 | 가 |  |\n| --- | --- | --- |\n| 유형 | 나 | 다 |\n\n본문  \n둘째 줄\n');
});

test('a document without any text says so', async () => {
  const hw = { doc:open([{ type:'Image', bbox:box(0, 0) }]) };
  await assert.rejects(readPages(hw, [0]), /글자를 찾지 못했습니다/);
});
