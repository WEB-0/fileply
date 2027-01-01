import test from 'node:test';
import assert from 'node:assert/strict';
import { pageTables, tableLines } from '../js/tools/_ruled-grid.js';

// Lines as they are found on the picture of a page, and the words between them. The heading spans two of the columns.
const X = [50, 150, 250, 350], Y = [100, 120, 140, 160, 180];
const across = (y, from = 0, to = 3) => ({ axis:1, pos:Y[y], min:X[from], max:X[to] });
const down = (x, from = 0, to = 4) => ({ axis:0, pos:X[x], min:Y[from], max:Y[to] });
const lines = () => [...Y.map((_, y) => across(y)), down(0), down(1, 1), down(2), down(3)];
const rows = [['Lessons', '', 'Hours'], ['Maths', 'daily', '5'], ['Art', 'weekly', '2'], ['Music', 'weekly', '1']];
const words = rows.flatMap((row, r) => row.flatMap((str, c) => str ? [{ str, x:X[c] + 10, x1:X[c] + 50, y:Y[r] + 14, size:10 }] : []));
const show = async found => (await pageTables(null, words, found, 0)).map(({ rows }) => rows.map(row => row.map(({ items, colSpan, rowSpan }) =>
  items.map(({ str }) => str).join(' ') + (colSpan > 1 ? ' ↔' + colSpan : '') + (rowSpan > 1 ? ' ↕' + rowSpan : ''))));
const whole = [['Lessons ↔2', 'Hours'], ...rows.slice(1)];

test('a short gap in a line of a scan does not break its table', async () => {
  assert.deepEqual(await show(lines()), [whole]);
  // The line below the heading is missing over one of the two columns, but for its ends.
  const found = lines().filter(line => line.axis === 0 || line.pos !== Y[1]);
  assert.deepEqual(await show([...found, { axis:1, pos:Y[1], min:50, max:185 }, { axis:1, pos:Y[1], min:215, max:350 }]), [whole]);
});

test('a frame with a few lines in it is no table', async () => {
  const frame = [across(0), across(4), down(0), down(3)];
  assert.deepEqual(await show([...frame, across(1, 0, 1), across(2, 1, 2), down(1, 0, 1), down(2, 2, 3)]), []);
});

test('the lines of a table are told from an underline and a frame', () => {
  const underline = { axis:1, pos:40, min:60, max:140 }, frame = [across(0), across(4), down(0), down(3)];
  assert.deepEqual(tableLines([underline]), []);
  assert.deepEqual(tableLines([underline, ...frame]), []);
  assert.deepEqual(tableLines([underline, ...lines()]), lines());
  // Three lines above one another with the same ends are the rows of a table without columns. Two lines are a heading, or a note at the foot.
  assert.deepEqual(tableLines([underline, across(0), across(1)]), []);
  assert.deepEqual(tableLines([underline, across(0), across(1), across(4)]), [across(0), across(1), across(4)]);
});
