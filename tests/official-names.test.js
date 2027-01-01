import { test } from 'node:test';
import assert from 'node:assert/strict';
import { officialPlan, parseOfficial } from '../js/core/official-names.js';

const sender = '예시교육청 창의미래교육과';
const subject = '융합교육(STEAM) 동아리 연수 신청 안내';
const attachment = '(예시재단) STEAM 동아리 연수 프로그램 및 신청 안내';
const stamp = '여의도중-123 (본문)';
const plan = (names, options) => officialPlan(names.map(name => ({ name })), options);
const rename = (names, options) => plan(names, options).map(row => row.name);

test('공문 저장 형식별로 발신부서와 문서번호를 구분하고 제목의 괄호는 보존한다', () => {
  const examples = [
    [sender + '_' + subject + ' (' + stamp + ')', subject, '본문'],
    [sender + '_' + subject + ' [' + stamp + ']', subject, '본문'],
    [sender + '_' + attachment + ' (여의도중-123 (첨부))', attachment, '첨부'],
    ['(여의도중-123 (첨부) ' + sender + ') ' + attachment, attachment, '첨부'],
    ['(' + stamp + ' ' + sender + ') ' + subject, subject, '본문'],
    ['가상구 미래교육과_부서 안내(변경 사항) (여의도중-456 (본문))',
      '부서 안내(변경 사항)', '본문'],
  ];
  for (const [stem, title, label] of examples) {
    const parsed = parseOfficial(stem);
    assert.ok(parsed, stem);
    assert.equal(parsed.title, title);
    assert.equal(parsed.label, label);
    assert.deepEqual(rename([stem]), [title]);
  }
});

test('앞에 문서번호와 발신부서가 함께 있는 엑셀 첨부 파일은 제목과 확장자를 남긴다', () => {
  const source = '(여의도중-456 (첨부) 가상교육연구원 기획평가부) 교육연수 신청서(서식).xlsx';
  const [row] = plan([source]);
  assert.equal(row.name, '교육연수 신청서(서식).xlsx');
  assert.ok(row.matched && row.changed && !row.numbered && !row.long);
  assert.equal(row.file.name, source);
});

test('발신부서가 없는 세 가지 저장 형식과 제목 안의 밑줄을 처리한다', () => {
  const title = '운영 계획(수정안)';
  assert.deepEqual(rename([
    '(' + stamp + ') ' + title + '.ODT',
    title + ' [' + stamp + '].pdf',
    title + ' (' + stamp + ').HWPX',
  ]), [title + '.ODT', title + '.pdf', title + '.HWPX']);
  assert.deepEqual(rename([sender + '_운영_계획(수정안) (' + stamp + ').hwp']), ['운영_계획(수정안).hwp']);
});

test('앞과 뒤를 독립적으로 지우고 선택하지 않은 쪽은 원래 형식을 유지한다', () => {
  const left = '(' + stamp + ' ' + sender + ') ' + subject + '.pdf';
  const right = subject + ' [' + stamp + '].odt';
  const both = sender + '_' + right;
  const sources = [left, right, both];
  assert.deepEqual(rename(sources, { front: false, back: true }),
    [left, subject + '.odt', sender + '_' + subject + '.odt']);
  assert.deepEqual(rename([left, both], { front: true, back: false }),
    [subject + '.pdf', right]);
  assert.deepEqual(rename(sources, { front: false, back: false }), sources);
});

test('표시 유지 옵션은 지운 문서 정보 중 본문과 첨부 또는 붙임 번호만 남긴다', () => {
  const sources = [
    '(여의도중-123 (첨부) 교육청) 자료.xlsx',
    '교육청_안내 [여의도중-123 (본문)].pdf',
    '교육청_신청서 (여의도중-123 (붙임 2)).hwp',
  ];
  assert.deepEqual(rename(sources), ['자료.xlsx', '안내.pdf', '신청서.hwp']);
  const kept = rename(sources, { labels: 'all' });
  for (const [i, label] of ['첨부', '본문', '붙임 2'].entries()) {
    assert.ok(kept[i].includes(label));
    assert.doesNotMatch(kept[i], /여의도중|교육청|123/);
    assert.ok(kept[i].includes(['자료', '안내', '신청서'][i]));
  }
  assert.deepEqual(rename(sources, { labels: 'attachments' }), ['(첨부) 자료.xlsx', '안내.pdf', '신청서 (붙임 2).hwp']);
  assert.deepEqual(rename(sources, { labels: 'number' }),
    ['(여의도중-123 (첨부)) 자료.xlsx', '안내 (여의도중-123).pdf', '신청서 (여의도중-123 (붙임 2)).hwp']);
});

test('문서 종류가 적히지 않은 문서번호는 발신부서가 있을 때만 지운다', () => {
  assert.deepEqual(rename(['기관_회의 (안) (학교-12).pdf', '회의 (학교-12).pdf', '수학_문제 (3-1).pdf']),
    ['회의 (안).pdf', '회의 (학교-12).pdf', '수학_문제 (3-1).pdf']);
  const [row] = plan(['기관_회의 (안) (학교-12).pdf'], { labels: 'all' });
  assert.equal(row.name, '회의 (안).pdf');
  assert.deepEqual([row.parts.number, row.parts.label], ['학교-12', '']);
});

test('HOX 공문의 정보·문서정보 표시는 양쪽에서 인식하고 일반 제목의 괄호는 유지한다', () => {
  const sources = [
    '(여의도중-123 (정보) 교육청) 연수 안내.hox',
    '교육청_운영 계획 (여의도중-124 (정보)).hox',
    '신청서 [여의도중-125 (정보)].hox',
    '접수 안내 (여의도중-126 (문서정보)).hox',
    '제목(정보).hox',
  ];
  assert.deepEqual(rename(sources), ['연수 안내.hox', '운영 계획.hox', '신청서.hox', '접수 안내.hox', '제목(정보).hox']);
  assert.deepEqual(rename(sources, { labels: 'all' }), [
    '(정보) 연수 안내.hox', '운영 계획 (정보).hox', '신청서 (정보).hox', '접수 안내 (문서정보).hox', '제목(정보).hox',
  ]);
});

test('문서번호가 없거나 괄호가 불완전하거나 남길 제목이 없으면 그대로 둔다', () => {
  const stems = [
    '일반_공문 발송시 유의(수정안)', '안내 [2026-2027]', '사진(본문)',
    '(예시재단) STEAM 안내', '연수 [여의도중-123 (본문)',
    '(여의도중-123 (첨부) 교육청)', '계획 (여의도중-123 (본문)) 수정본',
  ];
  for (const stem of stems) assert.equal(parseOfficial(stem), null, stem);
  const sources = stems.map(stem => stem + '.pdf');
  const rows = plan(sources);
  assert.deepEqual(rows.map(row => row.name), sources);
  assert.ok(rows.every(row => !row.matched && !row.changed));
});

test('중복 제목은 원본 이름과 이미 있는 번호를 피하고 원본 파일 순서를 유지한다', () => {
  const name = '(' + stamp + ' 교육청) 연수 안내.hwp';
  const files = [name, name, '연수 안내.HWP', '연수 안내 (2).hwp'].map(name => Object.freeze({ name }));
  const rows = officialPlan(files);
  assert.deepEqual(rows.map(r => r.name), ['연수 안내 (3).hwp', '연수 안내 (4).hwp', '연수 안내.HWP', '연수 안내 (2).hwp']);
  assert.deepEqual(rows.map(r => r.numbered), [true, true, false, false]);
  rows.forEach((row, i) => assert.equal(row.file, files[i]));
});

test('원본 내용을 읽지 않고 정리 후 이름의 UTF-8 길이를 확인한다', () => {
  const files = [80, 85].map(n => ({
    name: '교육청_' + '한'.repeat(n) + ' (' + stamp + ').pdf',
    get arrayBuffer() { throw Error('파일명 처리에 본문 접근 불필요'); },
  }));
  assert.deepEqual(officialPlan(files).map(row => row.long), [false, true]);
});
