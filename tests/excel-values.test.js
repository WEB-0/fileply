import test from 'node:test';
import assert from 'node:assert/strict';
import { typedCell } from '../js/tools/_excel-values.js';
test('preserve codes, formulas, unsafe precision and ambiguous dates', () => {
  for (const v of [
    '001',
    '009.1',
    '=A1+3',
    '+SUM(A1:B1)',
    '01/12/2026',
    '1900-02-29',
    '2025-02-29',
    '1,23',
    '1234567890123456',
    '123원%',
  ])
    assert.equal(typedCell(v), v);
});
test('real Excel date serials, currency and percentages', () => {
  assert.equal(typedCell('1900-01-01').v, 1);
  assert.equal(typedCell('1900-03-01').v, 61);
  assert.equal(typedCell('2026년 10월 5일').v, 46300);
  assert.equal(typedCell('2026. 10. 05.').v, 46300);
  assert.equal(typedCell('7.50%').v, 0.075);
  assert.equal(typedCell('₩1,200').v, 1200);
  assert.equal(typedCell('-50,300원').v, -50300);
  assert.equal(typedCell('12.80 EUR').z, '#,##0.00" EUR"');
});
