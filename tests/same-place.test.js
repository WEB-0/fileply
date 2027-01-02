import test from 'node:test';
import assert from 'node:assert/strict';
import { fitOf } from '../js/tools/_same-place.js';

// Where the lines of a table are, in points: between the columns of a list, and between its rows.
const columns = [52, 100, 214, 248, 790], rows = [140, 161, 208, 242, 302, 349, 383];
const moved = (lines, by, k = 1) => lines.map((at, i) => at * k + by + (i % 3 - 1) * .8);

test('the columns of a list are found again after the paper moved', () => {
  for (const [by, k] of [[0, 1], [17, 1], [-22, 1], [4, 1.03]]) {
    const { isSame, pairs } = fitOf(columns, moved(columns, by, k));
    assert.ok(isSame, `moved by ${by}, ${k} times as large`);
    assert.deepEqual(pairs.map(({ from }) => from), columns);
  }
});

test('another list has other columns, and other rows', () => {
  assert.equal(fitOf(columns, [52, 180, 330, 560, 790]).isSame, false);
  assert.equal(fitOf(columns, [90, 480, 616, 752]).isSame, false);
  assert.equal(fitOf(rows, [72, 93, 127, 187, 234, 268, 315, 349, 396]).isSame, false);
});

test('a line that is missing or one too many does not make it another table', () => {
  const form = [100, 128, 156, 184, 334, 362];
  assert.ok(fitOf(form, moved(form, 6).filter((_, i) => i !== 2)).isSame);
  assert.ok(fitOf(form, [...moved(form, 6), 250].sort((a, b) => a - b)).isSame);
  // Some tables end with two lines close to one another.
  assert.ok(fitOf(columns, [...moved(columns, 3), 796]).isSame);
});

test('a table of another size is the same only if its lines cannot fit by chance', () => {
  assert.ok(fitOf(rows, moved(rows, 9, 1.3)).isSame);
  // One of the two lines between the ends comes close.
  assert.equal(fitOf([0, 100, 200, 300], [0, 132, 300, 396]).isSame, false);
});
