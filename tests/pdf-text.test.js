import test from 'node:test';
import assert from 'node:assert/strict';
import { isUnread, plainBlocks, readPdf, unread } from '../js/tools/_pdf-text.js';
import { joinItems, wordsOf } from '../js/tools/_cv-text.js';
import { fillIn, letterRoom, withText } from '../js/tools/_pdf-pictures.js';

// The pause between pages uses a message channel, which would keep Node running.
globalThis.MessageChannel = class {
  port1 = {};
  port2 = { postMessage:() => setImmediate(() => this.port1.onmessage()) };
};
// The few parts of PDF.js that the reader needs.
const OPS = Object.fromEntries(['save', 'restore', 'transform', 'constructPath', 'moveTo', 'lineTo', 'rectangle', 'curveTo', 'closePath',
  'stroke', 'closeStroke', 'fillStroke', 'eoFillStroke', 'closeFillStroke', 'closeEOFillStroke', 'fill', 'eoFill', 'endPath',
  'showText', 'paintFormXObjectBegin', 'paintFormXObjectEnd'].map((name, i) => [name, i + 1]));
const Util = {
  transform:(m, n) => [m[0]*n[0]+m[2]*n[1], m[1]*n[0]+m[3]*n[1], m[0]*n[2]+m[2]*n[3], m[1]*n[2]+m[3]*n[3],
    m[0]*n[4]+m[2]*n[5]+m[4], m[1]*n[4]+m[3]*n[5]+m[5]],
  applyTransform:([x, y], m) => [x*m[0]+y*m[2]+m[4], x*m[1]+y*m[3]+m[5]],
};
globalThis.window = { pdfjsLib:{ OPS, Util } };

const W = 600, H = 800;
const views = { 0:[1, 0, 0, -1, 0, H], 90:[0, 1, 1, 0, 0, 0], 180:[-1, 0, 0, 1, W, 0], 270:[0, -1, -1, 0, H, W] };
const view = rotation => {
  const transform = views[rotation], point = (x, y) => Util.applyTransform([x, y], transform);
  return { rotation, transform, width:rotation % 180 ? H : W, height:rotation % 180 ? W : H,
    convertToViewportRectangle:([ax, ay, bx, by]) => [...point(ax, ay), ...point(bx, by)] };
};
// Everything is placed from the top left. A PDF counts from the bottom.
const letters = str => [...str].reduce((sum, char) => sum + (/[\x20-\x7e]/.test(char) ? .5 : 1), 0);
const word = (str, x, y, { size=10, font='F1' } = {}) =>
  ({ str, dir:'ltr', fontName:font, width:letters(str) * size, height:size, transform:[size, 0, 0, size, x, H - y] });
// The letters as the page draws them. Only here does pdf.js tell of a space at the end of a line.
const drawn = (...texts) => texts.map(text => [OPS.showText, [[...text].map(unicode => ({ unicode }))]]);
const rule = (x0, y0, x1, y1) => [[OPS.constructPath, [[OPS.moveTo, OPS.lineTo], [x0, H - y0, x1, H - y1]]], [OPS.stroke, []]];
const field = (more, x, y, w, h=16) => ({ subtype:'Widget', rect:[x, H - y - h, x + w, H - y], ...more });

function open(...pages) {
  return { getPage:async n => {
    const { words, ops=[], notes=[], rotate=0, fonts={} } = pages[n - 1];
    return {
      rotate,
      getViewport:({ rotation=rotate }) => view(rotation),
      getTextContent:async () => ({ items:words.map(item => ({ ...item })) }),
      getOperatorList:async () => ({ fnArray:ops.map(([op]) => op), argsArray:ops.map(([, args]) => args) }),
      getAnnotations:async () => notes,
      commonObjs:{ has:id => id in fonts, get:id => ({ name:fonts[id], isType3Font:fonts[id] === 'Type3' }) },
      cleanup() {},
    };
  } };
}
const read = async (...pages) => (await readPdf(open(...pages), pages.map((_, i) => i))).pages;
// A table as rows of words. A cell over several columns or rows says so.
const show = blocks => plainBlocks(blocks).map(block => typeof block === 'string' ? block : block.rows.map(row => row.map(cell =>
  cell.blocks.join(' / ') + (cell.colSpan > 1 ? ' ↔' + cell.colSpan : '') + (cell.rowSpan > 1 ? ' ↕' + cell.rowSpan : ''))));
const texts = async (...pages) => (await read(...pages)).flatMap(page => show(page.blocks));

test('a line joins the next one without a space only where a word was cut', async () => {
  // Hangul documents draw the space at the end of a line, so its absence says that a word goes on.
  const lines = ['민간임대주택의 임대사업자는 임차인', '에게 다음 사항을 설명하고 이를 확', '인받아야 하며 그 밖의 사항은 따로 ', '정하는 바에 따릅니다. 이 경우 제2', '항은 적용하지 않습니다.'];
  const words = lines.map((line, i) => word(line.trim(), 50, 100 + i * 16));
  assert.deepEqual(await texts({ words, ops:drawn(...lines) }),
    ['민간임대주택의 임대사업자는 임차인에게 다음 사항을 설명하고 이를 확인받아야 하며 그 밖의 사항은 따로 정하는 바에 따릅니다. 이 경우 제2항은 적용하지 않습니다.']);
  // Hangul draws its own fonts as pictures. A space alone is an empty piece then, and one behind a comma is missing.
  const own = ['출제 과목별 교과서를 통해 학습한 지식을', '활용할 수 있는 문항으로, 화법의 본질', '화법의 원리와 실제를 모두 평가하는 목', '표로 하였다. 고전 시가의 정서를 묻는', '문항은 두 개 출제하였다.'];
  assert.deepEqual(await texts({ fonts:{ T9:'Type3' }, words:own.flatMap((line, i) => [word(line, 50, 100 + i * 16), ...(i === 1 ? [word(',', 50 + letters(line) * 10, 116, { font:'T9' })] : [])]),
    ops:drawn(own[0], '', own[1], ',', own[2], own[3], '', own[4]) }),
    ['출제 과목별 교과서를 통해 학습한 지식을 활용할 수 있는 문항으로, 화법의 본질, 화법의 원리와 실제를 모두 평가하는 목표로 하였다. 고전 시가의 정서를 묻는 문항은 두 개 출제하였다.']);
  // On a page whose letters are not the ones of its text, nothing is known about the ends of the lines.
  const [, unknown] = await texts({ words, ops:drawn(...lines) }, { words, ops:drawn('?') });
  assert.match(unknown, /이를 확 인받아야 .* 따로 정하는 .* 제2 항은/);
  // Other programs keep none. Then only a particle goes on with the word before it.
  const none = [word('신청서를 제출한 사람은 접수 결과', 50, 100), word('를 문자로 받으며 문의는 담당 부서', 50, 116), word('민원실에서 받습니다.', 50, 132)];
  assert.deepEqual(await texts({ words:none }), ['신청서를 제출한 사람은 접수 결과를 문자로 받으며 문의는 담당 부서 민원실에서 받습니다.']);
});

test('a control character in the place of a space is a space', async () => {
  // Chrome writes the spaces of NanumGothic like this, in the same piece of text or in one of their own.
  const words = [word('도시락과\u0001물을', 50, 100), word('\u0001', 120, 100), word('챙겨\u0001주세요.', 130, 100)];
  assert.deepEqual(await texts({ words }), ['도시락과 물을 챙겨 주세요.']);
});

test('what stands at the foot of a page comes last, no matter when it was written', async () => {
  // Hangul writes the number of a page before all else. Texts that stand side by side keep their turn.
  const body = [word('보도자료', 60, 100, { size:20 }), word('학생의 성장을 지원하는', 300, 93), word('교육 연구기관', 300, 107),
    word('◈ 수험생의 준비도를 진단하고 보충할 목적으로 실시', 60, 160), word('◈ 지난해보다 감소한 지원자', 60, 178), word('ㅇ 접수 기간은 한 달', 60, 196)];
  const read = ['보도자료', '학생의 성장을 지원하는 교육 연구기관', ...body.slice(3).map(({ str }) => str)], number = word('- 1 -', 280, 800);
  assert.deepEqual(await texts({ words:[number, ...body] }), [...read, '- 1 -']);
  // Other programs write the head after all else.
  assert.deepEqual(await texts({ words:[...body, word('이름과 날짜', 60, 40)] }), ['이름과 날짜', ...read]);
});

test('numbers written after the words of their line go into the gaps between them', async () => {
  // Windows prints a line of a Hangul document like this: first its words, then the digits and brackets.
  const words = [word('월', 70, 100), word('일 수', 95, 100), word('조간으로 보도합니다', 130, 100),
    word('8', 65, 100), word('27', 85, 100), word('(', 105, 100), word(')', 120, 100), word('.', 225, 100), word('★', 50, 100)];
  assert.deepEqual(await texts({ words }), ['★ 8월 27일(수) 조간으로 보도합니다.']);
  // What only stands side by side stays apart.
  assert.deepEqual(await texts({ words:[word('8월 27일(수)', 50, 100), word('조간', 300, 100)] }), ['8월 27일(수)\t조간']);
});

test('the lines of a title in the middle of a page are joined with a space', async () => {
  // Its longest line looks full, but the page goes on beside it.
  const title = [['임대차 계약 안내', 260], ['표준 양식', 277.5]].map(([str, x], i) => word(str, x, 60 + i * 13));
  const lines = ['민간임대주택의 임대사업자는 임차인', '에게 다음 사항을 설명하고 이를 확', '인받아야 하며 그 밖의 사항은 따로 ', '정하는 바에 따릅니다.'];
  const words = [...title, ...lines.map((line, i) => word(line.trim(), 215, 130 + i * 16))];
  assert.deepEqual(await texts({ words, ops:drawn('임대차 계약 안내', '표준 양식', ...lines) }),
    ['임대차 계약 안내 표준 양식', '민간임대주택의 임대사업자는 임차인에게 다음 사항을 설명하고 이를 확인받아야 하며 그 밖의 사항은 따로 정하는 바에 따릅니다.']);
});

test('letters read from pictures only fill the gaps between the words of the text', () => {
  const y = 100, size = 10, item = (str, x) => ({ str, x, x1:x + letters(str) * size, y, size });
  const text = [item('응시자', 50), item('명이', 105), item('늘었다', 130)];
  assert.deepEqual(wordsOf(item('응시자 수는', 50)).map(({ str, x }) => [str, Math.round(x)]), [['응시자', 50], ['수는', 85]]);
  // The engine reads the whole line. It is wrong about a word that the page holds as text, and right about the number.
  const read = [{ str:'옹시자', x:50, x1:80, y, size, spaced:true }, { str:'1,204명이', x:85, x1:125, y, size, spaced:true }, { str:'늘었다', x:130, x1:160, y, size }];
  const picture = { x0:50, x1:165, y:90, bottom:102, ink:[{ x0:85, x1:104 }] };
  assert.deepEqual(fillIn(text, read, [picture]).map(({ str }) => str), ['응시자', '1,204', '명이', '늘었다']);
  // Where the page has no such picture, the engine has nothing to add.
  assert.deepEqual(fillIn(text, read, [{ ...picture, y:300, bottom:312 }]).map(({ str }) => str), ['응시자', '명이', '늘었다']);
  // Letters below a title are not as large as the title, even if all of them are pictures.
  const title = { str:'과목별배점', x:50, x1:120, y:60, size:14 }, guessed = [{ ...read[2], y:60, size:14 }, { ...read[1], size:9.5 }, { ...read[2], y:130, size:11 }];
  assert.deepEqual(fillIn([title], guessed, [picture, { ...picture, y:120, bottom:132 }]).map(({ size }) => size), [14, 9.5, 9.5]);
  assert.deepEqual(fillIn([{ ...title, angled:true }], [guessed[1]], [picture]).map(({ str }) => str).sort(), ['1,204명이', '과목별배점']);
  // A bracket that is drawn behind a word of the text stays there, whatever the engine took the word for.
  const drawn = { ...picture, ink:[{ x0:50, x1:94 }, { x0:104, x1:107 }] };
  for (const read of [[{ str:'13:10(3%)', x:50, x1:107 }], [{ str:'13:10(3', x:50, x1:94 }, { str:'5)', x:95.6, x1:107 }]])
    assert.deepEqual(fillIn([item('분', 95)], read.map(word => ({ ...word, y, size })), [drawn]).sort((a, b) => a.x - b.x).map(({ str }) => str), ['13:10(3', '분', ')']);
  // But a letter as wide as “G” is not what is drawn as a full stop there.
  const ending = str => fillIn([item('통보된다', 55)], [{ str, x:56, x1:98, y, size }], [{ ...picture, ink:[{ x0:96, x1:97.5 }] }]).map(({ str }) => str);
  assert.deepEqual([ending('통보뒨다.'), ending('FRAG')], [['통보된다', '.'], ['통보된다']]);
});

test('the engine tells where a word ends, and otherwise the gap does', () => {
  const pair = (spaced, x) => joinItems([{ str:'14', x:0, x1:10, size:10, spaced }, { str:'일', x, x1:x + 10, size:10 }]);
  assert.deepEqual([pair(false, 13), pair(true, 11), pair(undefined, 13), pair(undefined, 11)], ['14일', '14 일', '14 일', '14일']);
});

test('columns stay apart, and cells written column by column return to their rows', async () => {
  const column = (x, name) => [1, 2, 3].map(i => word(`${name} 단의 ${i}번째 줄입니다.`, x, 100 + i * 40));
  assert.deepEqual(await texts({ words:[...column(50, '왼쪽'), ...column(320, '오른쪽')] }),
    [...[1, 2, 3].map(i => `왼쪽 단의 ${i}번째 줄입니다.`), ...[1, 2, 3].map(i => `오른쪽 단의 ${i}번째 줄입니다.`)]);
  const rows = [['품목', '수량', '금액'], ['연필', '12', '6,000'], ['공책', '3', '4,500']];
  const cell = (row, col) => word(rows[row][col], 60 + col * 160, 100 + row * 18);
  assert.deepEqual(await texts({ words:[...[0, 1, 2].flatMap(row => [cell(row, 0), cell(row, 1)]), ...[0, 1, 2].map(row => cell(row, 2))] }), [rows]);
});

test('a ruled table keeps its merged cells and its place between the paragraphs', async () => {
  const ops = [
    ...[100, 160].flatMap(y => rule(50, y, 350, y)), ...rule(150, 120, 350, 120), ...rule(50, 140, 350, 140),
    ...[50, 150, 350].flatMap(x => rule(x, 100, x, 160)), ...rule(250, 120, 250, 160),
  ];
  // The heading below the table was written first.
  const words = [word('2. 문의처', 50, 200), word('1. 일정', 50, 80), word('구분', 60, 124), word('행사 일정', 200, 114), word('오전', 160, 134), word('오후', 260, 134),
    word('첫째 날', 60, 154), word('등록', 160, 154), word('강연', 260, 154)];
  assert.deepEqual(await texts({ words, ops }),
    ['1. 일정', [['구분 ↕2', '행사 일정 ↔2'], ['오전', '오후'], ['첫째 날', '등록', '강연']], '2. 문의처']);
});

test('what was typed into a form follows its label', async () => {
  const words = [word('성명', 50, 100), word('신청 구분', 50, 130), word('신규', 150, 130), word('변경', 220, 130), word('위 내용과 같이 신청합니다.', 50, 170)];
  const notes = [
    field({ fieldType:'Tx', fieldValue:'홍길동' }, 90, 88, 120),
    field({ fieldType:'Btn', checkBox:true, fieldValue:'Yes', exportValue:'Yes' }, 130, 118, 12, 12),
    field({ fieldType:'Btn', checkBox:true, fieldValue:'Off', exportValue:'Yes' }, 200, 118, 12, 12),
    field({ fieldType:'Tx', fieldValue:'숨긴 값', hidden:true }, 300, 88, 120),
    // A password is masked, and nobody sees what stands beside a cropped page.
    field({ fieldType:'Tx', fieldValue:'비밀번호', fieldFlags:0x2000 }, 300, 88, 120),
    field({ fieldType:'Tx', fieldValue:'아래로 잘린 값' }, 90, H + 20, 120), field({ fieldType:'Tx', fieldValue:'옆으로 잘린 값' }, W + 20, 88, 120),
    field({ fieldType:'Tx', fieldValue:'위로 잘린 값' }, 90, -60, 120), field({ fieldType:'Tx', fieldValue:'왼쪽으로 잘린 값' }, -200, 88, 120),
    { subtype:'FreeText', rect:[50, H - 260, 300, H - 240], contentsObj:{ str:'접수 완료' } },
  ];
  assert.deepEqual(await texts({ words, notes }), ['성명 홍길동', '신청 구분\t☑ 신규\t☐ 변경', '위 내용과 같이 신청합니다.', '접수 완료']);
  // Without a label it stands below the line above it, all of it, and not in a column beside.
  const pieces = [word('위 내용과', 50, 100), word('같이 신청합니다.', 100, 100)], note = { subtype:'FreeText', rect:[50, H - 160, 200, H - 140], contentsObj:{ str:'접수 완료' } };
  assert.deepEqual(await texts({ words:pieces, notes:[note] }), ['위 내용과 같이 신청합니다.', '접수 완료']);
});

test('lines of letters in a picture are told from photos and patterns', () => {
  const width = 1240, height = 1754, scale = 150 / 72;
  const room = (toneAt, taken) => {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 4) data[i] = data[i + 1] = data[i + 2] = toneAt(x, y);
    return letterRoom({ data, width, height }, scale, taken);
  };
  // Words of thin strokes, eight lines of them, on white or dark paper, straight or askew.
  const lines = (x, y) => y > 300 && y < 620 && y % 40 < 20 && x > 150 && x < 1090 && x % 90 < 78 && x % 7 < 2;
  const whole = room((x, y) => lines(x, y) ? 20 : 250);
  assert.ok(whole > 20000, whole);
  assert.ok(room((x, y) => lines(x, y) ? 240 : 40) > whole * .9);
  assert.ok(room((x, y) => lines(x, Math.round(y + x * .03)) ? 20 : 250) > whole * .8);
  // One of them is enough. But what the text of the page holds as well does not count.
  assert.ok(room((x, y) => y < 340 && lines(x, y) ? 20 : 250) > 1500);
  assert.equal(room((x, y) => lines(x, y) ? 20 : 250, [{ x0:60, x1:540, y:140, bottom:300 }]), 0);
  // Dots, a ruled sheet, a shade, and something as restless as leaves.
  assert.equal(room((x, y) => (x % 50 - 25) ** 2 + (y % 50 - 25) ** 2 < 81 ? 60 : 250), 0);
  assert.equal(room((x, y) => x % 24 === 0 || y % 24 === 0 ? 90 : 250), 0);
  assert.equal(room((x, y) => (x + y) / 12), 0);
  assert.ok(room((x, y) => (Math.imul(x >> 2, 73856093) ^ Math.imul(y >> 2, 19349663)) >>> 8 & 255) < 1500);
});

test('a scan with a page number counts as one that nobody has read', () => {
  const page = (n, more) => ({ n, blocks:[{}], ...more }), scan = { items:[] };
  assert.deepEqual(unread([page(1), page(2, { scan }), page(3, { blocks:[] }), page(4, { blocks:[], letters:[{}] })]), { textless:[2], pictured:[1, 3] });
  assert.ok(isUnread([page(1, { scan }), page(2, { blocks:[] })]));
  assert.ok(!isUnread([page(1), page(2, { scan })]));
});

test('the text on a scan takes the place of what was read there', () => {
  const at = (str, x, x1, y, size=10) => ({ str, x, x1, y, size });
  const read = [at('성명:흥길동', 50, 110, 100), at('신청합니다.', 50, 110, 130), at('-8-', 290, 310, 780), at('끝', 320, 330, 780)];
  const known = [at('- 3 -', 288, 312, 780), { ...at('홍길동', 82, 112, 101), typed:true, area:{ x0:80, x1:200, y:88, bottom:106 } }];
  assert.deepEqual(withText(read, known).map(({ str }) => str), ['성명:', '홍길동', '신청합니다.', '- 3 -', '끝']);
  assert.deepEqual(read.length, 4, 'what was read is kept for the next format');
  // On a page that was turned to be read, such text runs up, down or upside down. What the engine saw there is no word.
  const turned = (str, x, y, angle, advance) => ({ ...at(str, x, x, y), origin:[x, y], angle, advance });
  const lying = [...read, at('uo paseg', 20, 32, 400), at('IH', 400, 440, 30), at('#~', 580, 592, 300)];
  const others = [turned('up', 30, 500, -Math.PI / 2, 200), turned('down', 582, 200, Math.PI / 2, 200), turned('head down', 445, 22, Math.PI, 60)];
  const all = withText(lying, [...known, ...others]);
  assert.deepEqual(all.map(({ str }) => str), ['성명:', '홍길동', '신청합니다.', '- 3 -', '끝', 'up', 'down', 'head down']);
  assert.deepEqual(all.map(({ vertical }) => !!vertical), [false, false, false, false, false, true, true, true]);
});

test('a gap that was only widened between a digit and a Hangul letter is no space', async () => {
  const draw = str => [OPS.showText, [[...str].map(unicode => ({ unicode }))]];
  const words = [word('2026 년 12 월 31 일 까지 접수', 50, 100)];
  assert.deepEqual(await texts({ words, ops:[draw('2026년 12월 31일 까지 접수')] }), ['2026년 12월 31일 까지 접수']);
  assert.deepEqual(await texts({ words, ops:[draw('2026 년 12 월 31 일 까지 접수')] }), ['2026 년 12 월 31 일 까지 접수']);
});

test('marks of a symbol font become ordinary characters and begin a paragraph', async () => {
  const fonts = { S:'ABCDEF+SymbolMT', W:'Wingdings-Regular', I:'FontAwesome', O:'OpenSymbol' };
  const item = (mark, font, str, y, x=50) => [word(mark, x, y, { font }), word(str, x + 18, y)];
  assert.deepEqual(await texts({ fonts, words:[
    ...item('\uF0B7', 'S', '신청서와 신분증 사본을 함께 내는 사람', 100), ...item('\uF0A7', 'W', '사진은 여섯 달 안에 찍은 것', 116, 68),
    ...item('\uF0FC', 'W', '확인 문자를 받은 사람', 132, 68), ...item('\uF0D8', 'O', '본인 인증을 마친 사람', 148), ...item('\uF061', 'S', '값은 다섯보다 작다', 184),
    // Icons have codes of their own, and nobody knows what an unnamed font means by a rare one.
    ...item('\uF0E0', 'I', '전자우편', 220), ...item('\uF061', 'O', '모르는 표시', 256),
  ] }), ['• 신청서와 신분증 사본을 함께 내는 사람', '▪ 사진은 여섯 달 안에 찍은 것', '✓ 확인 문자를 받은 사람', '➢ 본인 인증을 마친 사람', 'α 값은 다섯보다 작다',
    '\uF0E0 전자우편', '\uF061 모르는 표시']);
});

test('a page whose text lies on its side is read upright', async () => {
  // The words run up the page, line by line from the left.
  const up = (str, x, y) => ({ ...word(str, 0, 0), transform:[0, 10, -10, 0, x, y] });
  const [page] = await read({ words:[up('첫째 줄입니다.', 100, 60), up('둘째 줄입니다.', 160, 60)] });
  assert.deepEqual(show(page.blocks), ['첫째 줄입니다.', '둘째 줄입니다.']);
  assert.deepEqual([page.width, page.height, page.rotation], [H, W, 90]);
});

test('short words below each other are no paragraph', async () => {
  assert.deepEqual(await texts({ words:[word('기획', 50, 100), word('개발', 50, 116), word('운영', 50, 132)] }), ['기획', '개발', '운영']);
});

test('bold text is known by its font, and a page without text has no blocks', async () => {
  const [page, empty] = await read({ words:[word('제목', 50, 100, { size:16, font:'F2' }), word('본문입니다.', 50, 140)], fonts:{ F1:'ABCDEF+MalgunGothic', F2:'ABCDEF+MalgunGothicBold' } }, { words:[] });
  assert.deepEqual(page.blocks.map(block => [block.text, block.bold, block.size]), [['제목', true, 16], ['본문입니다.', false, 10]]);
  assert.deepEqual(empty.blocks, []);
});

test('a table can leave out the lines at its sides', async () => {
  const ops = [...[100, 120, 140, 160].flatMap(y => rule(50, y, 350, y)), ...[150, 250].flatMap(x => rule(x, 100, x, 160))];
  const rows = [['구분', '1학기', '2학기'], ['중간', '4. 21.', '10. 13.'], ['기말', '7. 1.', '12. 8.']];
  const words = [...rows.flatMap((row, r) => row.map((text, c) => word(text, 60 + c * 100, 114 + r * 20))), word('일정은 바뀔 수 있습니다.', 50, 180)];
  const [{ blocks }] = await read({ words, ops });
  assert.deepEqual(show(blocks), [rows, '일정은 바뀔 수 있습니다.']);
  assert.deepEqual(blocks[0].hidden, [[true, false, false, true], [false, false, false, false]], 'The sides are not drawn');
});

test('lines between rows are enough for a table', async () => {
  const right = (str, x1, y) => word(str, x1 - letters(str) * 10, y);
  const lines = (...ys) => ys.flatMap(y => rule(50, y, 450, y));
  // The first table has no line above its heading. A cell of two lines stands around the numbers beside it.
  const long = ['높이를 조절할 수 있고 팔걸이가 있는 회의용', '의자'];
  const first = [word('품목', 50, 90), word('설명', 110, 90), right('금액', 450, 90), word('의자', 50, 118), word(long[0], 110, 110), word(long[1], 110, 126), right('512,000', 450, 118),
    word('책상', 50, 150), word('원목 상판', 110, 150), right('80,000', 450, 150)];
  // Text goes on below it, then a table of the same width with other columns.
  const second = [word('위 금액에는 부가가치세가 들어 있지 않습니다.', 50, 184), word('표 2. 점수', 50, 230),
    ...[['항목', '평균', '편차', '비율'], ['교육', '4.21', '0.61', '46.7'], ['강사', '4.35', '0.58', '53.3'], ['시설', '', '0.72', '9.1']].flatMap((row, r) =>
      row.flatMap((text, c) => text ? [c ? right(text, 180 + c * 90, 256 + r * 20) : word(text, 50, 256 + r * 20)] : []))];
  const [{ blocks }] = await read({ words:[...first, ...second], ops:lines(96, 132, 160, 240, 262, 326) });
  assert.deepEqual(show(blocks), [
    [['품목', '설명', '금액'], ['의자', long.join(' '), '512,000'], ['책상', '원목 상판', '80,000']],
    '위 금액에는 부가가치세가 들어 있지 않습니다.', '표 2. 점수',
    [['항목', '평균', '편차', '비율'], ['교육', '4.21', '0.61', '46.7'], ['강사', '4.35', '0.58', '53.3'], ['시설', '', '0.72', '9.1']],
  ]);
  const [heading, row] = blocks[0].rows;
  assert.deepEqual([heading, row].map(cells => cells.map(cell => cell.align)), [['left', 'left', 'right'], ['left', 'left', 'right']]);
});

test('text in a cell stands at the side where its lines line up', async () => {
  // The longest line nearly fills its cell, so the room beside it says little.
  const at = (x, ...lines) => lines.map((str, i) => word(str, x, 114 + i * 16)), moved = (words, y) => words.map(({ transform, ...more }) => ({ ...more, transform:[...transform.slice(0, 5), transform[5] - y] }));
  const right = (x1, ...lines) => lines.map((str, i) => word(str, x1 - letters(str) * 10, 114 + i * 16)), middle = (x, ...lines) => lines.map((str, i) => word(str, x - letters(str) * 5, 114 + i * 16));
  const words = [...at(56, '독서와 문학은 모두가 치르는 공통 과목', '화법과 작문은 선택 과목', '듣기는 없음'), ...middle(350, '다섯 가지에서 고르는 문항', '듣기 포함'),
    ...moved([...at(57, '우리 역사에 대한 기본 소양을 묻는 문항', '핵심 내용 중심'), ...right(446, '1,234,567', '89,012')], 60)];
  const ops = [...[100, 160, 220].flatMap(y => rule(50, y, 450, y)), ...[50, 250, 450].flatMap(x => rule(x, 100, x, 220))];
  const [{ blocks:[table] }] = await read({ words, ops });
  assert.deepEqual(table.rows.map(row => row.map(cell => cell.align)), [['left', 'center'], ['left', 'right']]);
});

test('a cell with one thing in every line is a list', async () => {
  const offices = ['가나다라교육청', '마바사교육지원청', '아자차카교육지원청', '타파하교육지원청'], numbers = ['02-600-5876', '02-2210-1244', '02-390-5544', '02-2165-0257'];
  const ops = [...[100, 200].flatMap(y => rule(50, y, 410, y)), ...[50, 160, 410].flatMap(x => rule(x, 100, x, 200))];
  const row = (left, right) => read({ words:[...left.map((text, i) => word(text, 56, 120 + i * 20)), ...right.map((text, i) => word(text, 170, 120 + i * 20))], ops });
  // The names fill their cell, as running text would. The numbers beside them tell that they are none.
  assert.deepEqual(show((await row(offices, numbers))[0].blocks), [[[offices.join(' / '), numbers.join(' / ')]]]);
  // Running text has several words in a line.
  const text = ['가나다라 마바사아 자차카타파하 가나다라마바', '아자차카 타파하가 나다라마바사 바사아자차카', '사아자차 카타파하 가나다라마바 차카타파하가', '바사아자 차카타파'];
  assert.deepEqual(show((await row(['가나', '다라'], text))[0].blocks), [[['가나 / 다라', text.join(' ')]]]);
});

test('the columns of a spreadsheet can stand close together', async () => {
  // Headings stand at the left and numbers at the right, so no gap goes through all rows.
  const names = ['서울점', '부산점', '대구점', '광주점', '대전점', '울산점'], numbers = [[32190, 78678, 7233], [8301, 77133, 9588], [73192, 3171, 26132], [63436, 53053, 84763], [695, 52109, 98157], [78476, 6608, 40487]];
  const right = (value, col, y) => word(String(value), 118 + col * 33 - String(value).length * 5, y);
  const words = [word('지점', 50, 100), ...['1월', '2월', '3월'].map((text, col) => word(text, 87 + col * 33, 100)), word('담당', 186, 100),
    ...names.flatMap((name, r) => [word(name, 50, 113 + r * 13), ...numbers[r].map((value, col) => right(value, col, 113 + r * 13)), word(r % 2 ? '이영희' : '김민수', 186, 113 + r * 13)])];
  assert.deepEqual(await texts({ words }), [[['지점', '1월', '2월', '3월', '담당'],
    ...names.map((name, r) => [name, ...numbers[r].map(String), r % 2 ? '이영희' : '김민수'])]]);
  // Words that only happen to have one length stay in their cell.
  const list = [1, 2, 3, 4, 5, 6].flatMap(i => [word('거래처', 50, 100 + i * 13), word(String(i), 83, 100 + i * 13), word('2026', 200, 100 + i * 13)]);
  assert.deepEqual((await texts({ words:list }))[0][0], ['거래처 1', '2026']);
});

test('tables below their own headings keep their own columns', async () => {
  const lines = (...ys) => ys.flatMap(y => rule(50, y, 450, y));
  const section = (y, heading, xs, ...rows) => [word(heading, 50, y), ...rows.flatMap((row, r) => row.map((text, c) => word(text, xs[c], y + 26 + r * 18)))];
  const school = [['2015. 3.', '가나다대학교', '컴퓨터공학과'], ['2012. 3.', '라마고등학교', '인문계']], work = [['2021. 5.', '바사아 주식회사', '웹 개발'], ['2019. 3.', '자차카 연구소', '연구원']];
  const licence = [['2018. 11.', '정보처리기사', '한국산업인력공단']];
  const words = at => [...section(100, '학력', [54, 200, 320], ...school), ...section(170, '경력', at, ...work), ...section(240, '자격', at, ...licence)];
  const ops = lines(106, 176, 246, 280);
  const [{ blocks }] = await read({ words:words([54, 180, 330]), ops });
  assert.deepEqual(show(blocks), ['학력', school, '경력', [...work, ['자격', '', ''], ...licence]]);
  assert.deepEqual(blocks.filter(block => block.rows).map(({ widths }) => widths.map(Math.round)), [[147, 120, 133], [127, 150, 123]]);
  // Where the columns stay at their place, a heading is a row of the table.
  const [page] = await read({ words:words([54, 200, 320]), ops });
  assert.deepEqual(show(page.blocks), ['학력', [...school, ['경력', '', ''], ...work, ['자격', '', ''], ...licence]]);
});

test('a heading that is aligned differently keeps its place', async () => {
  const right = (str, x1, y) => word(str, x1 - letters(str) * 10, y);
  const rows = [['매출액', '1,204', '1,390'], ['영업이익', '98', '121'], ['직원 수', '45', '52']];
  const words = [word('항목', 90, 114), word('2024년', 215, 114), right('2025년', 440, 114),
    ...rows.flatMap((row, r) => row.map((text, c) => c ? right(text, 160 + c * 140, 134 + r * 20) : word(text, 60, 134 + r * 20)))];
  const [{ blocks:[table] }] = await read({ words, ops:[100, 120, 190].flatMap(y => rule(50, y, 450, y)) });
  assert.deepEqual(show([table]), [[['항목', '2024년', '2025년'], ...rows]]);
  const [item, year, last] = table.rows[0], ends = table.widths.map((_, i) => 50 + table.widths.slice(0, i + 1).reduce((a, b) => a + b, 0));
  assert.deepEqual([item.align, year.align, last.align], ['left', 'left', 'right']);
  assert.equal(item.indent, 30, 'It stands 30 pt to the right of the names');
  // The numbers end 3 pt before their border, and the heading begins 85 pt before their end.
  assert.ok(Math.abs(ends[1] - 3 - (ends[0] + 3 + year.indent) - 85) < .01, JSON.stringify([ends, year.indent]));
});
