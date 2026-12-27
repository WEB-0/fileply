import test from 'node:test';
import assert from 'node:assert/strict';
import { actionsFor } from '../js/core/file-actions.js';
import { createJob, targets, original, usesPages, usesDpi, convert } from '../js/tools/_batch.js';

test('shared formats and file-specific targets', () => {
  const files = ['one.HWP', 'two.hwpx', 'three.PDF', 'four.heic'].map(name => ({ name }));
  assert.ok(actionsFor(files).includes('batch-convert'));
  assert.ok(actionsFor(files.slice(0, 2)).includes('batch-convert'));
  assert.ok(actionsFor([{ name: 'a.png' }, { name: 'b.gif' }]).includes('batch-convert'));
  assert.deepEqual(targets(files[0]).filter(t => files.every(file => targets(file).includes(t))), ['pdf', 'jpg', 'png', 'webp', 'pptx', 'tiff', 'bmp', 'avif']);
  assert.ok(targets(files[0]).includes('hwpx'));
  assert.ok(targets(files[1]).includes('hwp'));
  assert.ok(targets(files[2]).includes('docx'));
  assert.ok(!targets(files[3]).includes('txt'));
  assert.deepEqual(targets({ name: 'a.docx' }), ['pdf','hwpx','hwp','jpg','png','webp','txt','pptx']);
  assert.deepEqual(targets({name:'a.doc'}), []);
});

test('page ranges and resolution apply only where the converter uses them', () => {
  assert.equal(usesPages({ name: 'a.hwpx' }, 'hwp'), false);
  assert.equal(usesPages({ name: 'a.png' }, 'pdf'), false);
  assert.ok(usesPages({ name: 'a.hwp' }, 'txt'));
  assert.ok(!usesDpi({ name: 'a.hwp' }, 'txt'));
  assert.ok(usesDpi({ name: 'a.hwp' }, 'pdf'));
  assert.ok(usesDpi({ name: 'a.pdf' }, 'jpg'));
});

test('PDF and photo pass-through preserves the original, including JPEG aliases', async () => {
  for (const [name, target] of [['A.PDF', 'pdf'], ['B.JPEG', 'jpg'], ['c.png', 'png'], ['d.tif', 'tiff']]) {
    const file = { name };
    assert.ok(original(file, target));
    const result = await convert({ ...createJob(file), target });
    assert.equal(result.blob, file);
    assert.equal(result.name, name);
  }
  await assert.rejects(convert({ file: { name: 'a.png' }, target: 'docx' }), { name: 'UserError' });
});
