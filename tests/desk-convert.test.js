import test from 'node:test';
import assert from 'node:assert/strict';
import { archiveName, convertAll, fillLevel, formatsFor } from '../js/core/desk-convert.js';
import { UserError } from '../js/core/files.js';
import { targets } from '../js/tools/_batch.js';

const file = (name, text = 'sample') => new File([text], name);
const values = { pages: '', dpi: 200, searchable: false };
const made = (name, text = 'made') => ({ name, blob: new Blob([text]) });

test('every format on the page has a converter, and none converts a file to itself', () => {
  for (const [names, other] of [[['a.hwpx'], 'hwp'], [['a.hwp'], 'hwpx'], [['a.hwp', 'b.hwpx'], 'hwpx']]) {
    const files = names.map(name => file(name)), { main, more } = formatsFor(files);
    assert.deepEqual(main, ['pdf', 'docx', other, 'jpg', 'png', 'txt', 'html']);
    assert.equal(new Set([...main, ...more]).size, 14);
    for (const format of [...main, ...more].filter(format => format !== 'epub')) {
      assert.ok(files.some(f => targets(f).includes(format)), format);
    }
  }
});

test('one damaged file never costs the others their result', async () => {
  const files = [file('a.hwp'), file('broken.hwp'), file('locked.hwp'), file('b.hwp')];
  const { outputs, failed } = await convertAll(files, 'pdf', values, {
    transform(input) {
      if (input.name === 'broken.hwp') throw Object.assign(new UserError('Damaged. (engine details)'), { brief: 'Damaged.' });
      if (input.name === 'locked.hwp') throw new UserError('Locked.');
      return made(input.name.replace('.hwp', '.pdf'));
    },
  });
  assert.deepEqual(outputs.map(o => [o.name, o.source.name]), [['a.pdf', 'a.hwp'], ['b.pdf', 'b.hwp']]);
  assert.deepEqual(failed.map(f => [f.file.name, f.message]), [['broken.hwp', 'Damaged.'], ['locked.hwp', 'Locked.']]);
  const empty = await convertAll([file('a.hwp')], 'txt', values, { transform: () => made('a.txt', '') });
  assert.equal(empty.outputs.length, 0);
  assert.equal(empty.failed.length, 1);
});

test('files already in the format are passed on untouched', async () => {
  const kept = file('b.hwpx'), seen = [];
  const { outputs } = await convertAll([file('a.hwp'), kept], 'hwpx', values, {
    transform(input) { seen.push(input.name); return made('a.hwpx'); },
  });
  assert.deepEqual(seen, ['a.hwp']);
  assert.equal(outputs[1].blob, kept);
  assert.equal(outputs[1].kept, true);
});

test('a page number stays in a picture name only when it tells pages apart', async () => {
  const name = async (names, pages = '') => (await convertAll([file('안내.hwp')], 'jpg', { ...values, pages },
    { transform: () => names.map(n => made(n)) })).outputs.map(o => o.name);
  assert.deepEqual(await name(['안내_1.jpg']), ['안내.jpg']);
  assert.deepEqual(await name(['안내_1.jpg', '안내_2.jpg']), ['안내_1.jpg', '안내_2.jpg']);
  assert.deepEqual(await name(['안내_1.jpg'], '1'), ['안내_1.jpg']);
});

test('stopping ends the run between pages and starts no further file', async () => {
  const control = new AbortController(), seen = [], levels = [];
  await assert.rejects(convertAll([file('a.hwp'), file('b.hwp')], 'pdf', values, {
    signal: control.signal, progress: level => levels.push(level),
    transform(input, target, options, progress) {
      seen.push(input.name);
      progress(.5);
      control.abort();
      progress(.6);
      return made('a.pdf');
    },
  }), { name: 'AbortError' });
  assert.deepEqual(seen, ['a.hwp']);
  assert.deepEqual(levels, [0, .25]);
});

test('archives are named after the first file unless its name identifies a person', () => {
  assert.equal(archiveName([file('가정통신문.hwp'), file('b.hwp')], 'pdf'), '가정통신문_PDF.zip');
  assert.equal(archiveName([file('연락처 010-1234-5678.hwp'), file('b.hwp')], 'jpg'), 'Fileply_JPG.zip');
});

test('the level rises between reports, never falls back and never looks full early', () => {
  const level = fillLevel(0), seen = [];
  for (let now = 0; now <= 20000; now += 100) {
    if (now === 4000) level.report(.5, now);
    if (now === 6000) level.report(.25, now);
    if (now === 9000) level.report(1, now);
    seen.push(level.at(now));
  }
  assert.equal(seen[0], 0);
  assert.ok(seen[5] > .1, 'a document without page reports still moves');
  assert.ok(seen.every((value, i) => !i || value >= seen[i - 1]));
  assert.ok(seen.every(value => value <= .97));
});
