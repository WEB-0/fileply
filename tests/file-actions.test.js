import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { actionsFor, pickAccept } from '../js/core/file-actions.js';
import { getTool } from '../js/registry.js';

test('Explorer accepts every explicit extension in the home picker', () => {
  const source = readFileSync(new URL('../desktop/windows/Browser.cs', import.meta.url), 'utf8');
  const extensions = source.match(/const string Extensions = "([^"]+)"/)[1].split(' ');
  assert.deepEqual(extensions, pickAccept.split(',').filter(x => x.startsWith('.')));
  assert.ok(!extensions.some(x => ['.exe', '.lnk', '.cmd', '.bat', '.ps1'].includes(x)));
});

const suggest = (...names) => actionsFor(names.map(name => ({ name })));

test('suggestions accept the entire batch or none of it', () => {
  assert.deepEqual(suggest('a.PDF', 'b.hwpx', 'c.jpg'), ['merge', 'batch-convert', 'workflow']);
  assert.deepEqual(suggest('a.PDF', 'b.png'), ['merge', 'batch-convert', 'organize', 'share-check', 'workflow']);
  assert.deepEqual(suggest('a.PDF', 'b.pdf'), ['merge', 'batch-convert', 'organize', 'compress', 'share-check', 'workflow', 'ebook-create']);
  assert.deepEqual(suggest('a.hwpx', 'b.HWP'), ['hwp-batch', 'batch-convert', 'merge', 'hwp-manage', 'hwp-replace', 'hwp-extract', 'hwp-split', 'hwp-merge', 'workflow', 'ebook-create']);
  assert.deepEqual(suggest('a.docx', 'b.HWP'), ['batch-convert', 'ebook-create']);
  assert.deepEqual(suggest('a.PPT'), ['slides-export', 'workflow']);
  assert.deepEqual(suggest('a.pptx', 'b.pdf'), ['workflow']);
  assert.deepEqual(suggest(), []);
  assert.deepEqual(suggest('a.txt'), ['doc-to-pdf', 'ebook-create']);
});

test('results lead to existing tools, including Hangul and extensionless images', () => {
  assert.ok(suggest('a.hwpx').includes('hwp-copies'));
  assert.ok(suggest('a.pdf').includes('pdf-to-hwpx'));
  assert.ok(actionsFor([{ name: 'paste', type: 'image/png' }]).includes('image-to-hwpx'));
  assert.ok(!suggest('a.svg', 'b.svg').includes('svg-edit'));
  for (const name of ['a.PDF', 'a.hwpx', 'a.svg', 'a.md']) {
    for (const id of suggest(name)) assert.ok(getTool(id), id);
  }
});

test('new tools accept every file in their home selection', () => {
  assert.ok(suggest('one.docx', 'two.pdf').includes('word-batch'));
  assert.ok(suggest('sheet.psd').includes('psd-layers'));
  assert.ok(suggest('one.epub').includes('comic-book'));
  assert.ok(suggest('clip.mp4').includes('video-edit'));
  assert.ok(suggest('photo.jpg', 'clip.mp4').includes('collage'));
  assert.ok(suggest('one.mp3', 'two.ogg').includes('media-player'));
  assert.ok(!suggest('song.mp3').includes('video-edit'));
  assert.ok(!suggest('drawing.pdf', 'clip.mp4').includes('collage'));
  assert.ok(!suggest('photo.jpg', 'clip.mp4').includes('photo-form'));
  assert.ok(!suggest('code.ts').includes('video-edit'));
});
