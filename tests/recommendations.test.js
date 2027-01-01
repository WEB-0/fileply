import test from 'node:test';
import assert from 'node:assert/strict';
import { getTool } from '../js/registry.js';
import { compactChoices } from '../js/catalog.js';
import { actionsFor } from '../js/core/file-actions.js';
import { rankChoices } from '../js/core/recommendations.js';

function suggest(...items) {
  const files = items.map(x => typeof x === 'string' ? {name:x} : x);
  const choices = compactChoices(actionsFor(files).map(getTool));
  const ranked = rankChoices(choices, files).map(x => x.id);
  assert.deepEqual([...ranked].sort(), choices.map(x=>x.id).sort());
  return ranked;
}

test('single PDF, multiple PDFs and mixed selections have different starting points', () => {
  assert.equal(suggest('report.pdf')[0], 'edit');
  assert.equal(suggest('report.pdf','copy.pdf')[0], 'merge');
  assert.equal(suggest('a.docx','b.pdf')[0], 'word-batch');
  assert.equal(suggest('a.hwpx','b.hwp')[0], 'hwp-batch');
  assert.equal(suggest('a.hwp','b.pdf','c.png')[0], 'merge');
  assert.equal(suggest('notes.hwpx')[0], 'hwp-to-pdf');
  assert.ok(!suggest('scan1.pdf','scan2.pdf').includes('ocr'));
  assert.deepEqual(suggest('design.stl','page.pdf'), []);
});

test('metadata hints only steer compatible tasks and never read file contents', () => {
  const doc = { name:'report.pdf', size:10 * 1024 ** 2, get arrayBuffer(){ throw Error('read'); } };
  assert.equal(suggest(doc)[0], 'compress');
  assert.equal(suggest('문서 스캔.pdf'.normalize('NFD'))[0], 'ocr');
  assert.equal(suggest('scan_1.jpg')[0], 'image-scan');
  assert.equal(suggest('Screenshot 2026-10-10.png')[0], 'image-ocr');
  assert.equal(suggest('스크린샷.png','photo.jpg')[0], 'image-to-pdf');
  assert.equal(suggest('여권사진.jpg')[0], 'photo-form');
  assert.equal(suggest('graphic.svg')[0], 'svg-edit');
  assert.equal(suggest('design.psd')[0], 'psd-layers');
  assert.equal(suggest('clip.mp4')[0], 'video-edit');
  assert.equal(suggest('music.mp3')[0], 'audio-edit');
  assert.equal(suggest('clip.mp4','photo.jpg')[0], 'collage');
  assert.equal(suggest('screenshot.docx')[0], 'doc-to-pdf');
  assert.equal(suggest('canScan.pdf')[0], 'edit');
});

test('a photo pair offers stitching but no single-photo actions', () => {
  const single = suggest('photo.jpg');
  const pair = suggest('photo.jpg','photo.png');
  assert.ok(single.includes('photo-form') && !single.includes('image-merge'));
  assert.ok(pair.includes('image-merge') && !pair.includes('photo-form'));
  assert.ok(pair.includes('image-ocr') && !pair.includes('image-remove-bg'));
});

test('follow-ups adapt to the actual output and keep the print-sheet shortcut first', () => {
  function after(id, name, sheet) {
    const files = [{ name }];
    const choices = compactChoices(actionsFor(files).filter(x => x !== id).map(getTool));
    return rankChoices(choices, files, { after:id, sheet })[0].id;
  }
  assert.equal(after('merge','combined.pdf'), 'page-numbers');
  for (const scan of ['image-scan', 'camera']) {
    assert.equal(after(scan,'page.pdf'), 'ocr');
    assert.equal(after(scan,'page.png'), 'image-ocr');
  }
  assert.equal(after('photo-form','page.jpg',true), 'id-photo');
  assert.equal(after('audio-edit','sound.wav'), 'media-player');
});

test('match a Hangul template with exactly one roster, in either order', () => {
  for (const template of ['a.hwpx','b.HWP']) for (const name of ['members.XLSX','b.xls','list.csv']) {
    assert.equal(suggest(template, name)[0], 'hwp-mailmerge');
    assert.equal(suggest(name, template)[0], 'hwp-mailmerge');
    assert.ok(!suggest(template, name, 'extra.csv').includes('hwp-mailmerge'));
    assert.ok(!suggest(template, 'other.hwp').includes('hwp-mailmerge'));
    assert.ok(!suggest('a.xlsx',name).includes('hwp-mailmerge'));
  }
  const batch = ['1.hwp','2.hwpx'].map(name=>({name}));
  const raw = actionsFor(batch);
  for (const id of ['hwp-merge','hwp-split','hwp-replace','hwp-extract']) assert.ok(raw.includes(id));
  assert.equal(suggest('a.jpg','b.png').includes('photo-report'),true);
  assert.equal(suggest('a.jpg','b.png').includes('ai-cutout'),false);
  // Both ways to remove a background are one choice, and each stays available on its own.
  assert.ok(suggest('scan.png').includes('image-remove-bg') && !suggest('scan.png').includes('ai-cutout'));
  assert.ok(actionsFor([{ name:'scan.png' }]).includes('ai-cutout'));
  assert.ok(suggest('x.pdf').includes('pdf-text-edit'));
  assert.ok(!suggest('x.pdf','y.pdf').includes('pdf-text-edit'));
});
