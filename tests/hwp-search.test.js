import test from 'node:test';
import assert from 'node:assert/strict';
import { pageWords, searchNote } from '../js/tools/_hwp-search.js';

// A page of 200 × 100 on which every letter is 10 wide and drawn as a black bar in the middle of its place.
const letters = (text, x = 20, y = 50, more = {}) => ({
  type: 'textRun', text, bbox: { x, y: y - 9, width: 10 * text.length, height: 11 },
  positions: Array.from({ length: text.length + 1 }, (_, i) => 10 * i),
  placement: { runToPage: { a: 1, b: 0, c: 0, d: 1, e: x, f: y } }, paintStyle: { fontSize: 10, color: '#000000' }, ...more,
});
const shape = (x, width, more) => ({ type: 'rectangle', bbox: { x, y: 38, width, height: 16 }, style: { fillColor: '#ffffff', opacity: 1 }, ...more });
const leaf = (...ops) => ({ kind: 'leaf', ops });
const group = (children, more) => ({ kind: 'group', children, ...more });

/** What gets into the search layer. `ink` says where the page is black. */
function read(children, ink = (x, y) => y > 42 && y < 50 && x % 10 > 3 && x % 10 < 7) {
  const canvas = { width: 200, height: 100, getContext: () => ({ getImageData(left, top, width, height) {
    const data = new Uint8ClampedArray(4 * width * height).fill(255);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (ink(left + x, top + y)) data.fill(0, 4 * (width * y + x), 4 * (width * y + x) + 3);
    return { data, width, height };
  } }) };
  const doc = { getPageLayerTreeWithProfile: () => JSON.stringify({ root: group(children) }) };
  const { words, lost, pictured } = pageWords({ doc, sizes: [{ w: 200, h: 100 }] }, 0, canvas);
  return { text: words.map(word => word.text).join('').trim(), words, lost, pictured };
}

test('the letters that one sees are found where they are', () => {
  const { words, lost } = read([leaf(letters('이름 홍길동'))]);
  assert.deepEqual(words.map(({ text, at }) => [text, at]), [['이름 ', [1, 0, 0, 1, 20, 50]], ['홍길동', [1, 0, 0, 1, 50, 50]]]);
  assert.deepEqual(words[1].widths, [1, 1, 1]);
  assert.equal(lost, 0);
});

test('a letter that is not seen stays out', () => {
  const name = letters('이름 홍길동');
  assert.deepEqual(read([leaf(name, shape(50, 30))]), { ...read([leaf(letters('이름 '))]), lost: 3 }, 'under a white shape');
  assert.equal(read([leaf(name, shape(50, 30, { style: { fillColor: '#ffffff', opacity: .3 } }))]).text, '이름 홍길동', 'under a clear one');
  assert.equal(read([leaf(name, shape(50, 30, { style: { fillColor: null, strokeColor: '#000000' } }))]).text, '이름 홍길동', 'in a frame');
  assert.equal(read([leaf(shape(50, 30), name)]).text, '이름 홍길동', 'on a shape');
  assert.equal(read([leaf(name, { type: 'image', bbox: { x: 20, y: 30, width: 25, height: 30 } })]).text, '홍길동', 'under a photo');
  assert.equal(read([leaf(name)], x => x < 50 && x % 10 > 3 && x % 10 < 7).text, '이름', 'as white as the paper');
  assert.equal(read([{ kind: 'clipRect', clip: { x: 0, y: 0, width: 45, height: 100 }, child: leaf(name) }]).text, '이름', 'outside its cell');
  assert.equal(read([leaf(letters('이름 홍길동', 170))]).text, '이름', 'outside the page');
});

test('what lies behind the text does not hide it, wherever the engine lists it', () => {
  const layer = textWrap => ({ layer: { textWrap, zOrder: 0 } });
  const name = leaf(letters('홍길동'));
  assert.equal(read([name, group([leaf(shape(20, 30))], layer('behindText'))]).text, '홍길동');
  assert.equal(read([group([leaf(shape(20, 30))], layer('square')), name]).text, '홍길동');
  assert.equal(read([name, group([leaf(shape(20, 30))], layer('square'))]).text, '');
});

test('a turned text box takes its letters along', () => {
  // A quarter turn to the right around the corner at 100, 20.
  const turn = { groupKind: { kind: 'group', paintTransform: [0, 1, -1, 0, 100, 20] } };
  const box = [{ kind: 'clipRect', clip: { x: 0, y: 0, width: 60, height: 20 }, child: leaf(letters('돌아간 글상자', 5, 12)) }];
  const { words, lost } = read([group(box, turn)], (x, y) => x > 91 && x < 97 && y > 24 && y < 80 && (y - 25) % 10 > 3 && (y - 25) % 10 < 7);
  // The last letter starts inside the box but its middle is outside.
  assert.deepEqual(words.map(({ text, at }) => [text, at]), [['돌아간 ', [0, 1, -1, 0, 88, 25]], ['글상', [0, 1, -1, 0, 88, 65]]]);
  assert.equal(lost, 1);
});

test('letters without a place are counted, and pictures too', () => {
  assert.equal(read([leaf(letters('홍길동', 20, 50, { positions: [0, 10] }))]).lost, 3);
  assert.equal(read([leaf({ type: 'image', bbox: { x: -50, y: 0, width: 150, height: 50 } })]).pictured, .25);
  assert.equal(searchNote([3, 4, 5, 7]), '3-5, 7쪽은 그림 속 글자가 검색되지 않습니다.');
  assert.equal(searchNote([]), '모든 쪽에서 글자를 검색할 수 있습니다.');
});
