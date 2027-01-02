import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { getTool, moduleOf, TOOLS } from '../js/registry.js';
import { directory, groupFor, groups, headingOf, modeOf } from '../js/groups.js';
import { searchCatalog } from '../js/catalog.js';
import { commonSettings, passFiles } from '../js/mode-files.js';
import { withoutParticles } from '../js/search.js';

// The addresses of every tool before similar ones were merged. Favorites, recent items, presets,
// links in documents and the desktop apps hold them, so none of them may go.
const addresses = `
  official-rename batch-rename batch-convert merge split organize extract-pages delete-pages rotate-pages nup booklet
  poster halve bookmarks edit pdf-text-edit fill annotate sign watermark page-numbers header-footer crop resize
  overlay metadata redact protect unlock remove-metadata flatten rasterize password compress ocr grayscale invert
  repair web-optimize image-to-pdf hwp-edit hwp-to-pdf hwp-copies hwp-mailmerge hwp-manage hwp-replace hwp-extract
  hwp-merge hwp-split hwp-batch doc-to-pdf camera pdf-to-image pdf-to-pptx pdf-to-docx pdf-to-hwpx pdf-to-xlsx
  pdf-to-text extract-images image-compress image-convert image-resize image-crop image-rotate image-mosaic
  image-remove-bg ai-cutout ai-enhance image-adjust image-scan image-watermark image-merge image-gif image-split
  id-photo image-ocr share-check image-exif svg-edit image-to-hwpx photo-report media-convert slides-export workflow
  ebook-create ebook-export archive-create archive-open dwg-convert drawing-convert model-viewer model-convert
  font-convert video-edit video-gif psd-layers comic-book subtitles audio-edit screen-record media-player device-link
  photo-form social-grid collage pdf-dpi word-batch android-package cleaner network-check notebook file-diff
  blog-theme qr qr-read stamp viewer compare pdf-ask
`.trim().split(/\s+/);

test('the merged tools keep every address, and each one has its page', () => {
  assert.equal(addresses.length, 119);
  for (const id of addresses) {
    const tool = getTool(id);
    assert.ok(tool, id);
    if (!tool.href) assert.ok(existsSync(new URL('../js/' + moduleOf(tool), import.meta.url)), id);
  }
  assert.deepEqual(TOOLS.map(tool => tool.id).filter(id => !addresses.includes(id)), []);
});

test('a merged tool has one title on all its tabs, and says what it does in one place', () => {
  const merged = groups.filter(family => family.merged);
  assert.equal(merged.length, 13);
  assert.equal(directory().length, 66);
  for (const family of merged) {
    for (const { id, inside } of family.items) {
      assert.equal(headingOf(getTool(id)).title, family.title, id);
      // A page without a tab belongs to a tab of the same tool.
      if (inside) assert.ok(family.items.some(item => item.id === inside && !item.inside), id);
    }
    assert.ok(family.items.filter(item => !item.inside).length <= 5, family.id);
  }
  assert.equal(headingOf(getTool('merge')).title, getTool('merge').title);
  assert.equal(headingOf(getTool('image-scan')).desc, groupFor('image-scan').desc);
});

test('photo reports keep an entry of their own for photos and Hangul documents, and in searches', () => {
  for (const id of ['image', 'hangul']) {
    assert.ok(directory(id).some(tool => tool.id === 'photo-report'), id);
  }
  for (const query of ['사진대지', '사진대지 만들기', '교육활동']) {
    assert.equal(searchCatalog(TOOLS, query)[0].id, 'photo-report', query);
  }
  assert.ok(modeOf('photo-report').own);
  // The list of all tools has one entry for it and its photo documents.
  assert.ok(!directory().some(tool => tool.id === 'photo-report'));
});

test('a search for words of several tabs names the tool, and one for a single tab names that', () => {
  const first = query => searchCatalog(TOOLS, query)[0];
  for (const [query, title] of [['배경', '배경 지우기'], ['파일명', '파일 이름 바꾸기'], ['스캔', '문서 스캔'], ['OCR', '글자 인식 (OCR)']]) {
    assert.equal(first(query).title, title, query);
  }
  for (const [query, id] of [['모자이크', 'image-mosaic'], ['서명', 'sign'], ['공문', 'official-rename'],
    ['카메라로 스캔', 'camera'], ['AI 배경 제거', 'ai-cutout'], ['움짤 동영상', 'video-gif'], ['PDF 겹치기', 'overlay']]) {
    assert.equal(first(query).id, id, query);
  }
});

test('tools are still found by the names of their old groups and tabs', () => {
  for (const [query, ...ids] of [['AI 사진 보정', 'ai-cutout', 'ai-enhance'], ['화질 개선', 'ai-enhance'], ['사진·스캔 보정', 'image-adjust'],
    ['PDF 문서 정보', 'metadata'], ['정보 보기·수정', 'metadata'], ['PDF·이미지 겹치기', 'overlay'], ['문서 사진 보정', 'image-scan'],
    ['공문 자동 정리', 'official-rename']]) {
    const found = searchCatalog(TOOLS, query).map(tool => tool.id);
    for (const id of ids) assert.ok(found.includes(id), query + ': ' + found);
  }
});

test('the page tool and its tabs come first for what they are called now and were called before', () => {
  for (const [query, id] of [['PDF 쪽 정리', 'organize'], ['쪽 추출', 'extract-pages'], ['쪽 삭제', 'delete-pages'], ['쪽 회전', 'rotate-pages'],
    ['페이지 선택', 'organize'], ['페이지 순서 바꾸기', 'organize'], ['빈 쪽 찾기', 'organize'], ['페이지 추출', 'extract-pages'],
    ['페이지 회전', 'rotate-pages'], ['빈 페이지 삭제', 'delete-pages']]) {
    assert.equal(searchCatalog(TOOLS, query)[0]?.id, id, query);
  }
});

test('a search with Korean particles finds what it means, and only when nothing has those words', () => {
  for (const [query, id] of [['PDF를 한글로', 'pdf-to-hwpx'], ['한글을 PDF로', 'hwp-to-pdf'], ['사진을 한글로', 'image-to-hwpx'],
    ['PDF를 워드로', 'pdf-to-docx'], ['PDF를 엑셀로', 'pdf-to-xlsx'], ['동영상을 GIF로', 'video-gif'], ['사진대지를', 'photo-report']]) {
    assert.equal(searchCatalog(TOOLS, query)[0]?.id, id, query);
  }
  assert.deepEqual(searchCatalog(TOOLS, '없는말을'), []);
  assert.equal(withoutParticles('PDF를 한글로 바꾸기'), 'PDF 한글 바꾸기');
  assert.equal(withoutParticles('지도와 속도'), '지도 속도');
  assert.equal(searchCatalog(TOOLS, '해상도')[0].id, 'pdf-dpi');
});

const file = name => ({ name, type: '' });
const names = files => files.map(({ name }) => name);

test('the next tab gets the files that it can open, and the others are back on the return', () => {
  const pdf = file('a.pdf'), one = file('1.jpg'), two = file('2.png');
  const photos = passFiles(null, [pdf, one, two], 'image-watermark');
  assert.deepEqual(names(photos.given), ['1.jpg', '2.png']);
  const back = passFiles(photos, [one, two], 'watermark');
  assert.deepEqual(names(back.given), ['a.pdf']);
  assert.deepEqual(names(passFiles(back, [pdf], 'image-watermark').given), ['1.jpg', '2.png']);
});

test('a file taken out in a tab is gone, a new one is added, and a new order stays', () => {
  const [a, b, c, d] = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'].map(file);
  const held = passFiles(null, [a, b, c], 'photo-report');
  assert.deepEqual(names(held.given), ['a.jpg', 'b.jpg', 'c.jpg']);
  const back = passFiles(held, [c, a, d], 'image-to-pdf');
  assert.deepEqual(names(back.given), ['c.jpg', 'a.jpg', 'd.jpg']);
  assert.ok(!back.partial);
});

test('a tab for a single file opens the one on the screen and loses none of the others', () => {
  const [a, b, c, d] = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'].map(file);
  const held = passFiles(null, [a, b, c], 'ai-enhance', b);
  assert.deepEqual(names(held.given), ['b.jpg']);
  assert.ok(held.partial);
  // It cannot tell whether a file that is no longer there was taken out or replaced.
  assert.deepEqual(names(passFiles(held, [b], 'image-adjust').given), ['a.jpg', 'b.jpg', 'c.jpg']);
  assert.deepEqual(names(passFiles(held, [d], 'image-adjust').given), ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
  assert.deepEqual(names(passFiles(null, [], 'image-adjust').given), []);
});

test('two files of a comparison move on together, and a third one waits', () => {
  const [a, b, c] = ['a.pdf', 'b.pdf', 'c.hwpx'].map(file);
  const held = passFiles(null, [a, b], 'file-diff');
  assert.deepEqual(names(held.given), ['a.pdf', 'b.pdf']);
  const back = passFiles(held, [a, c], 'compare');
  assert.deepEqual(names(back.given), ['a.pdf']);
  assert.deepEqual(names(passFiles(back, [a], 'file-diff').given), ['a.pdf', 'c.hwpx']);
});

test('only settings with the same meaning pass to another tab', () => {
  assert.deepEqual(commonSettings('ocr', 'image-ocr'), ['lang']);
  assert.deepEqual(commonSettings('image-watermark', 'watermark'), ['kind', 'text', 'image']);
  assert.deepEqual(commonSettings('watermark', 'overlay'), ['pages']);
  assert.deepEqual(commonSettings('image-watermark', 'overlay'), []);
  assert.deepEqual(commonSettings('redact', 'image-mosaic'), []);
});
