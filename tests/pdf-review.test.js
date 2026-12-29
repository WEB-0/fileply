import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findMatches, reviewPatterns, scanText, verifyRasterPages } from '../js/core/pdf-review.js';

test('verify page count and extraction on rasterized pages only', async () => {
  const doc = fixture([['visible'],[],['unexpected']]);
  assert.equal(await verifyRasterPages(doc, 2, [2], () => {}), false);
  assert.equal(await verifyRasterPages(doc, 3, [2], () => {}), true);
  assert.equal(await verifyRasterPages(doc, 3, [2,3], () => {}), false);
  assert.deepEqual(doc.cleaned,[2,2,3]);
});

function fixture(runs) {
  return {
    cleaned: [],
    numPages: runs.length,
    async getPage(n) {
      return {
        getTextContent() {
          if (!runs[n-1]) throw Error('unreadable page');
          return { items: runs[n-1].map(str => typeof str === 'string' ? { str } : str) };
        },
        cleanup: () => this.cleaned.push(n),
      };
    },
  };
}

test('review groups split runs and repeated patterns by page without including values', async () => {
  const doc = fixture([['x'.repeat(12000), ' reader@', 'example.test 010-0000-0000'],
    ['reader@example.test 990101-1******'], [], null, [{ str:'reader',hasEOL:true },'@example.test']]);
  const report = await scanText(doc, () => true, () => {});
  assert.deepEqual(report, {
    pages: { email:[1,2], rrn:[2], phone:[1] }, hits:[1,2], empty:[3], failed:[4], total:5,
  });
  assert.deepEqual(doc.cleaned, [1,2,3,4,5]);
});

test('stopping never reports a partial pass or starts another page', async () => {
  const doc = fixture([['hello'], ['next']]);
  let active = true;
  assert.equal(await scanText(doc, () => active, n => { if (n === 2) active = false; }), null);
  assert.deepEqual(doc.cleaned, [1]);
});

// Each match as text, with ⏎ between the runs it covers.
const matches = (items, id = 'rrn', group) => findMatches(
  items.map(it => typeof it === 'string' ? { str:it } : it),
  reviewPatterns().filter(p => p.id === id).map(p => group ? { ...p, group } : p),
)[0].map(match => [...match].map(([run, [first, last]]) => run.str.slice(first, last + 1)).join('⏎'));

test('find resident numbers with any dash, a space or nothing between the parts', () => {
  for (const sep of ['-', ' - ', '–', '—', '‐', '‑', '−', '－', 'ㅡ', '~', '', ' ', '\u00a0'])
    for (const back of ['1234567', '1******', '*******'])
      assert.deepEqual(matches([`주민등록번호 900101${sep}${back}입니다`]), [`900101${sep}${back}`], `[${sep}] ${back}`);
  assert.deepEqual(matches(['850229 2******']), ['850229 2******']);
});

test('leave other long numbers alone when there is no dash', () => {
  for (const text of ['9788936434267', '901301-', '9013011234567', '9001321234567', '9001010234567', '9001019234567',
    '90010112345678', '19001011234567', '20240315123456', '900101 123456', '900101.1234567'])
    assert.deepEqual(matches([text]), [], text);
});

test('cover only the last seven digits on request, without a dash too', () => {
  for (const sep of ['-', ' ', '']) assert.deepEqual(matches([`900101${sep}1234567`], 'rrn', 3), ['1234567']);
});

// PDF.js puts a line break on a run or, after a change of font, in an empty run.
const row = (y, ...cells) => cells.flatMap(([x, str, width], i) => [
  { str, width, height:10, transform:[10,0,0,10,x,y], hasEOL:false },
  { str:i === cells.length - 1 ? '' : ' ', width:0, height:0, transform:[10,0,0,10,x,y], hasEOL:i === cells.length - 1 },
]);

test('a number at the end of a row is found when the next row starts with a digit', () => {
  const items = [1, 2, 3].flatMap(n => row(700 - n * 15, [50, `${n}`, 6], [90, '홍길동', 30], [150, `90010${n}-1234567`, 80]));
  assert.deepEqual(matches(items), ['900101-1234567', '900102-1234567', '900103-1234567']);
  const phones = [1, 2].flatMap(n => row(700 - n * 15, [50, `${n}`, 6], [150, `010-0000-000${n}`, 70]));
  assert.deepEqual(matches(phones, 'phone'), ['010-0000-0001', '010-0000-0002']);
  // Part of a number may look like a phone number. It must not take in the next row.
  const plain = [1, 2].flatMap(n => row(700 - n * 15, [50, `${n}`, 6], [150, `900101123456${n}`, 80]));
  assert.deepEqual(matches(plain), ['9001011234561', '9001011234562']);
  assert.deepEqual(matches(plain, 'phone'), ['01011234561', '01011234562']);
  const mails = [1, 2].flatMap(n => row(700 - n * 15, [50, `${n}`, 6], [150, `reader${n}@example.test`, 90]));
  assert.deepEqual(matches(mails, 'email'), ['reader1@example.test', 'reader2@example.test']);
});

test('a value that wraps inside a narrow cell is found once', () => {
  const cell = (...lines) => lines.map((str, i) =>
    ({ str, width:str.length * 5, height:10, transform:[10,0,0,10,150,700 - i * 14], hasEOL:true }));
  assert.deepEqual(matches(cell('900101-123', '4567')), ['900101-123⏎4567']);
  assert.deepEqual(matches(cell('900101', '-12345', '67')), ['900101⏎-12345⏎67']);
  assert.deepEqual(matches(cell('900101 123', '4567')), ['900101 123⏎4567']);
  assert.deepEqual(matches(cell('reader@exam', 'ple.test'), 'email'), ['reader@exam⏎ple.test']);
  assert.deepEqual(matches(cell('010-0000-', '0000'), 'phone'), ['010-0000-⏎0000']);
  // The same lines further apart, or side by side, are different cells.
  const [a, b] = cell('900101-123', '4567');
  for (const [x, y] of [[150, 660], [260, 686], [60, 686], [150, 700]])
    assert.deepEqual(matches([a, { ...b, transform:[10,0,0,10,x,y] }]), [], `${x},${y}`);
  assert.deepEqual(matches([a, { ...b, height:14 }]), []);
});

test('a very long run is read to its end', () => {
  assert.deepEqual(matches([`${'x'.repeat(300000)} 900101-1234567`]), ['900101-1234567']);
});

test('a value that wraps in a paragraph is found', () => {
  const [a, b] = [[300, 700], [50, 686]].map(([x, y]) => ({ width:50, height:10, transform:[10,0,0,10,x,y], hasEOL:false }));
  assert.deepEqual(matches([{ ...a, str:'010-0000-', hasEOL:true }, { ...b, str:'0000 ' }], 'phone'), ['010-0000-⏎0000']);
  assert.deepEqual(matches([{ ...a, str:'900101-12' }, { ...b, str:'', hasEOL:true }, { ...b, str:'34567 ' }]), ['900101-12⏎34567']);
});

test('a complete address does not take in the words around it', () => {
  const lines = ['Researcher at Example', 'reader@example.test', 'Seoul'].map((str, i) =>
    ({ str, width:str.length * 5, height:10, transform:[10,0,0,10,50,700 - i * 14], hasEOL:true }));
  assert.deepEqual(matches(lines, 'email'), ['reader@example.test']);
});

test('digits of unrelated cells are not joined into a number', () => {
  const ticks = ['5', '5', '10', '20', '40', '80', '160'].flatMap((str, i) => row(700 - i * 40, [50, str, 12]));
  assert.deepEqual(matches(ticks), []);
  // An ignored match is not extended by another reading either.
  const dates = ['2024-01-02', '2024-01-03'].map((str, i) =>
    ({ str, width:50, height:10, transform:[10,0,0,10,50,700 - i * 14], hasEOL:true }));
  const account = { re:/\d{2,6}-\d{2,6}-\d{2,8}(?:-\d{1,4})?(?!\d)/g, skip:m => /^\d{4}-\d\d-\d\d$/.test(m) };
  assert.deepEqual(findMatches(dates, [account]), [[]]);
});
