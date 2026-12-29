import test from 'node:test';
import assert from 'node:assert/strict';
import { readRoster, writeFields } from '../js/tools/_ed-forms.js';

const roster = data => new File([JSON.stringify(data)], '명단.json');
const text = name => ({ type: 'field', kind: 'text', name });
const check = name => ({ type: 'field', kind: 'checkbox', name });

test('PDF data merge uses exact editor keys, normalized headers, and one unique filename per row', async () => {
  const rawName = ' 이름 '.normalize('NFD');
  const fields = [[text(rawName), check('동의')], [text(rawName), text('학번'), { ...text('학교'), hidden: true }]];
  const rows = await readRoster(roster([
    { 이름: '김하늘', 학번: '0007', 동의: '예', 전화: 'unrelated' },
    { 이름: '김하늘', 학번: '0008', 동의: false },
  ]), fields);
  assert.deepEqual(rows.map(r => r.name), ['001_김하늘.pdf', '002_김하늘.pdf']);
  assert.deepEqual({ ...rows[0].values }, { [rawName]: '김하늘', 동의: true, 학번: '0007' });
  assert.equal(rows[1].values.동의, false);
});

test('PDF data merge handles names with path controls and reserved object keys safely', async () => {
  const data = [{ Name: '../a\\b\u202e.pdf', ['__proto__']: 'ok', test: 0 }];
  const [row] = await readRoster(roster(data), [text('__proto__'), check('test')]);
  assert.equal(row.values.__proto__, 'ok');
  assert.equal(row.values.test, false);
  assert.ok(!/[/\\\u202e]/.test(row.name));
  assert.match(row.name, /^001_.*\.pdf$/);
});

test('PDF data merge rejects missing headings, unknown checkbox values, nested data, and excessive runs', async () => {
  const fields = [text('Name'), check('Agree')];
  for (const input of [
    [{ Name: 'A' }],
    [{ Name: 'A', Agree: 'unknown' }],
    [{ Name: ['A'], Agree: 'n' }],
    Array(51).fill({ Name: 'A', Agree: true }),
  ]) await assert.rejects(readRoster(roster(input), fields), { name: 'UserError' });
  await assert.rejects(readRoster(roster([{ a: 1 }]), [text('a'), check('a')]), { name: 'UserError' });
  await assert.rejects(readRoster(roster([{ a: 1 }]), Array(501).fill(text('a'))), { name: 'UserError' });
});

test('PDF form writer leaves hidden-only documents untouched, rejects XFA before getForm can remove it', async () => {
  const previous = globalThis.window;
  try {
    globalThis.window = { PDFLib: { PDFName: { of: s => s } } };
    const doc = {
      getForm: () => assert.fail('must not open form'),
      catalog: { lookupMaybe: () => ({ has: k => k === 'XFA' }) },
    };
    await writeFields(doc, [[{ ...text('Name'), hidden: true }, { type: 'text' }]]);
    await assert.rejects(writeFields(doc, [[text('Name')]]), /XFA/);
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
});
