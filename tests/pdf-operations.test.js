import test from 'node:test';
import assert from 'node:assert/strict';
import { contentLabel, splitRows, contentGroups, paperOnly, nearlyBlankScan } from '../js/tools/_po-analysis.js';
import { textOps, stripRuns } from '../js/tools/_po-text.js';

test('blank-page candidates exclude single dark pixels', () => {
  assert.equal(paperOnly(new Uint8Array(100).fill(255)), true);
  const image = new Uint8Array(100).fill(255);
  image[98] = 180;
  assert.equal(paperOnly(image), false);
  const scan = new Uint8Array(40000).fill(255);
  scan[30000] = 30;
  assert.equal(nearlyBlankScan(scan), true);
  scan.fill(55, 0, 64);
  assert.equal(nearlyBlankScan(scan), false);
});

test('content split reads Korean and English labels and respects literal custom labels', () => {
  const school = '여의도중학교\n학 번 ： 01234 성 명 : 김민준\n제목: 성적표';
  assert.equal(contentLabel(school, 'student'), '01234_김민준');
  assert.equal(contentLabel(school, 'title'), '성적표');
  assert.equal(contentLabel('学籍番号: 1001 氏名: 田中', 'student'), '1001_田中');
  assert.equal(contentLabel('学号 1234 姓名 李华', 'student'), '1234_李华');
  assert.equal(contentLabel('學號 2345 姓名 王明', 'student'), '2345_王明');
  assert.equal(contentLabel(school, 'line'), '여의도중학교');
  assert.equal(contentLabel('Student ID: A-20\nName: Emily Smith\nClass: 2', 'student'), 'A-20_Emily Smith');
  assert.equal(contentLabel('Ref. [#]: abc-20\nName: J', 'label', 'Ref. [#]'), 'abc-20');
  assert.equal(contentLabel('Ref. [#]: abc-20\nName: J', 'label', '.*'), '');
});

test('manual corrections preserve all pages, leading covers and repeated keys without ZIP traversal', () => {
  const keys = ['', '홍길동', '', '홍길동', '박민준', '', '홍길동'];
  const rows = splitRows(keys, false, '학교');
  const groups = contentGroups(rows);
  assert.deepEqual(groups.map(g => g.pages), [[0],[1,2,3],[4,5],[6]]);
  assert.equal(new Set(groups.map(g => g.name)).size, groups.length);
  assert.deepEqual(contentGroups(splitRows(keys, true, '학교')).map(g => g.pages), [[0],[1,2],[3],[4,5],[6]]);
  rows[1].start = false; rows[2].start = true;
  rows[2].name = '../../CON.pdf';
  const changed = contentGroups(rows);
  assert.deepEqual(changed.flatMap(g => g.pages), keys.map((_, i) => i));
  assert.ok(changed.every(g => !/[\\/]/.test(g.name) && !g.name.startsWith('.')));
  assert.ok(!changed[1].name.endsWith('.pdf.pdf'));
});

test('PDF operand removal handles nested and escaped strings, comments, arrays, dictionaries and binary bytes', () => {
  const bytes = new TextEncoder().encode('q % BT (fake) Tj\nBT /ABC 12 Tf (foo\\(bar(baz)) Tj 5 3 Td [<ABCD> 12 (foo Tj)] TJ ET Q');
  const spans = textOps(bytes);
  assert.equal(spans.length, 2);
  const clean = new TextDecoder().decode(stripRuns(bytes, [{ spans: [spans[0]] }]));
  assert.ok(!clean.includes('baz'));
  assert.ok(clean.includes('[<ABCD> 12 (foo Tj)] TJ'));
  assert.ok(clean.includes('% BT (fake) Tj'));
  for (const invalid of ['BT (abc', 'BI ID xyz EI', 'BT [(test) Tj', '/Span << /ActualText (source) >> BDC', 'BT (a) TJ ET']) {
    assert.throws(() => textOps(new TextEncoder().encode(invalid)));
  }
});
