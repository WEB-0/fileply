import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paintedGlyphs, runCorners } from '../js/core/pdf-glyphs.js';

// The few parts of PDF.js that the reader needs.
const OPS = Object.fromEntries(['setFont','setGState','showText','save','restore','beginGroup','endGroup','transform',
  'paintFormXObjectBegin','paintFormXObjectEnd','beginText','setTextMatrix','moveText','setLeadingMoveText','setLeading',
  'nextLine','setCharSpacing','setWordSpacing','setHScale','setTextRise','setTextRenderingMode','beginAnnotation']
  .map((name, i) => [name, i + 1]));
const Util = {
  transform: (m, n) => [m[0]*n[0]+m[2]*n[1], m[1]*n[0]+m[3]*n[1], m[0]*n[2]+m[2]*n[3], m[1]*n[2]+m[3]*n[3],
    m[0]*n[4]+m[2]*n[5]+m[4], m[1]*n[4]+m[3]*n[5]+m[5]],
  applyTransform: ([x, y], m) => [x*m[0]+y*m[2]+m[4], x*m[1]+y*m[3]+m[5]],
};
const wide = { W:900, '-':300, ' ':250, i:200, 'ﬁ':500 };
const text = (str, extra) => [...str].map(unicode => ({ unicode, width:wide[unicode] || 500, isSpace:unicode === ' ', ...extra }));
const read = (ops, font = {}) => paintedGlyphs({
  getOperatorList: async () => ({ fnArray:ops.map(([name]) => OPS[name]), argsArray:ops.map(([, ...args]) => args) }),
  commonObjs: { get: (name, done) => setTimeout(() => done(font), 1) },
}, { OPS, Util });
const line = (...ops) => [['beginText'], ['setFont','F1',10], ['setTextMatrix',1,0,0,1,100,700], ...ops];
const run = (str, width, more) => ({ str, width, height:10, transform:[10,0,0,10,100,700], ...more });
// Left, bottom, right and top of the corners, without the 1.2 pt margin beside the text.
const box = points => {
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  return [Math.min(...xs) + 1.2, Math.min(...ys), Math.max(...xs) - 1.2, Math.max(...ys)].map(v => +v.toFixed(2));
};

test('a box follows the painted width of every letter, not an average', async () => {
  const glyphs = await read(line(['showText', text('WWW 900101-1234567 iii')]));
  // WWW and a space take 29.5 pt, the number 68, another space and iii 8.5.
  assert.deepEqual(box(runCorners(run('WWW 900101-1234567 iii', 106), 4, 17, glyphs)), [129.5, 697.2, 197.5, 709.8]);
  assert.deepEqual(box(runCorners(run('WWW 900101-1234567 iii', 106), 11, 17, glyphs)), [162.5, 697.2, 197.5, 709.8]);
});

test('spacing, kerning, scaling and nested transforms move the box along', async () => {
  const digits = text('12 34');
  const spaced = await read(line(['setCharSpacing',1], ['setWordSpacing',4], ['showText', digits]));
  assert.deepEqual(box(runCorners(run('12 34', 31.5), 3, 4, spaced)).filter((_, i) => i % 2 === 0), [119.5, 130.5]);
  const kerned = await read(line(['showText', [...text('12'), -1000, ...text('34')]]));
  assert.deepEqual(box(runCorners(run('1234', 30), 2, 3, kerned)).filter((_, i) => i % 2 === 0), [120, 130]);
  // The text layer also adds word spacing after spaces that the painter skips.
  const wideSpace = await read(line(['setWordSpacing',30], ['showText', text('12 34', { isSpace:false })]));
  assert.deepEqual(box(runCorners(run('34', 10, { transform:[10,0,0,10,142.5,700] }), 0, 1, wideSpace)), [112.5, 697.2, 122.5, 709.8]);
  const narrow = await read(line(['setHScale',50], ['showText', text('1234')]));
  assert.deepEqual(box(runCorners(run('1234', 10), 2, 3, narrow)).filter((_, i) => i % 2 === 0), [105, 110]);
  const raised = await read(line(['setTextRise',5], ['showText', text('1234')]));
  assert.deepEqual(box(runCorners(run('1234', 20, { transform:[10,0,0,10,100,705] }), 2, 3, raised)), [110, 702.2, 120, 714.8]);
  const nested = await read([['save'], ['transform',2,0,0,2,0,0], ['paintFormXObjectBegin',[1,0,0,1,50,0],null],
    ['beginText'], ['setFont','F1',5], ['moveText',0,350], ['showText', text('1234')], ['paintFormXObjectEnd'], ['restore']]);
  assert.deepEqual(box(runCorners(run('1234', 20), 2, 3, nested)).filter((_, i) => i % 2 === 0), [110, 120]);
});

test('letters that the text layer spells out share one glyph', async () => {
  const glyphs = await read(line(['showText', text('ﬁ12')]));
  assert.deepEqual(box(runCorners(run('fi12', 15), 2, 3, glyphs)), [105, 697.2, 115, 709.8]);
  assert.deepEqual(box(runCorners(run('fi12', 15), 1, 1, glyphs)), [100, 697.2, 105, 709.8]);
});

test('the nearest of two equal lines is used', async () => {
  const glyphs = await read(line(['showText', text('12')], ['setTextMatrix',1,0,0,1,100,680], ['showText', text('12')],
    ['beginAnnotation'], ['setTextMatrix',1,0,0,1,100,700], ['showText', text('12')]));
  assert.equal(glyphs.length, 4);
  assert.deepEqual(box(runCorners(run('12', 10, { transform:[10,0,0,10,100,680] }), 0, 1, glyphs)), [100, 677.2, 110, 689.8]);
  const shadow = await read(line(['setTextRise',1.5], ['showText', text('12')], ['setTextRise',0], ['moveText',0,0], ['showText', text('12')]));
  assert.deepEqual(box(runCorners(run('12', 10), 0, 1, shadow)), [100, 697.2, 110, 709.8]);
});

test('a narrower OCR layer at the same origin cannot hide the end of the visible run from the box', async () => {
  const str = '900101-1234567';
  const layer = (mode, scale) => line(['setTextRenderingMode',mode], ['setHScale',scale], ['showText',text(str)]);
  const ocr = layer(3,50), ink = layer(0,100);
  for (const ops of [ocr.concat(ink), ink.concat(ocr)]) {
    const glyphs = await read(ops);
    assert.deepEqual(box(runCorners(run(str, 68), 0, 13, glyphs)), [100, 697.2, 168, 709.8]);
  }
});

test('equal-width layers can place the same substring at different positions', async () => {
  const layer = widths => line(['showText', text('A12B').map((g,i) => ({ ...g, width:widths[i] }))]);
  const glyphs = await read([...layer([300,500,500,700]), ...layer([700,500,500,300])]);
  // Cover both copies of 12, keeping the outside edges of A and B clear.
  assert.deepEqual(box(runCorners(run('A12B', 20), 1, 2, glyphs)), [103, 697.2, 117, 709.8]);
});

test('rotated and vertical text is covered along its own direction', async () => {
  const turned = await read([['beginText'], ['setFont','F1',10], ['setTextMatrix',0,1,-1,0,100,700], ['showText', text('12-34')]]);
  const up = runCorners(run('12-34', 23, { transform:[0,10,-10,0,100,700] }), 3, 4, turned);
  assert.deepEqual([Math.min(...up.map(p => p[1])), Math.max(...up.map(p => p[1]))].map(v => +v.toFixed(2)), [711.8, 724.2]);
  const column = await read(line(['showText', text('1234', { vmetric:[-1000,500,880] })]), { vertical:true });
  const down = runCorners({ str:'1234', width:10, height:40, transform:[10,0,0,10,100,700] }, 2, 3, column, true);
  // The third letter starts 20 pt below the origin and the fourth ends 40 pt below it.
  assert.deepEqual([Math.min(...down.map(p => p[0])), Math.max(...down.map(p => p[0]))].map(v => +v.toFixed(2)), [93.8, 106.2]);
  assert.ok(Math.max(...down.map(p => p[1])) >= 680 && Math.min(...down.map(p => p[1])) <= 660);
});

test('an invisible OCR layer is covered word by word', async () => {
  const glyphs = await read(line(['setTextRenderingMode',3], ['showText', text('W (12) W')]));
  // The word starts after "W " and its box also takes in the space behind it.
  assert.deepEqual(box(runCorners(run('W (12) W', 43), 3, 4, glyphs)), [111.5, 697.2, 134, 709.8]);
});

test('an OCR word can be longer than the argument limit for Math.min or Math.max', () => {
  const str = 'x'.repeat(70000) + '12';
  const glyphs = Array.from(str, (text, i) => ({
    text, pen:[100+i/100,700], from:[100+i/100,700], to:[100+(i+1)/100,700], scan:true,
  }));
  assert.deepEqual(box(runCorners(run(str, 700.02), 70000, 70001, glyphs)), [100, 697.2, 800.02, 709.8]);
});

test('the whole run is covered when its letters cannot be told', async () => {
  const glyphs = await read(line(['showText', text('34 21')]));
  assert.deepEqual(box(runCorners(run('12 34', 22.5), 0, 1, glyphs)), [100, 697.2, 122.5, 709.8]);
  assert.deepEqual(box(runCorners(run('12 34', 22.5), 0, 1, [])), [100, 697.2, 122.5, 709.8]);
  const elsewhere = await read(line(['moveText',0,-20], ['showText', text('12 34')]));
  assert.deepEqual(box(runCorners(run('12 34', 22.5), 0, 1, elsewhere)), [100, 697.2, 122.5, 709.8]);
  const broken = await read(line(['showText', text('12 34')]), 'font error');
  assert.deepEqual(box(runCorners(run('12 34', 22.5), 0, 1, broken)), [100, 697.2, 110, 709.8]);
});
