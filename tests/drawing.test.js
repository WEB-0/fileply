import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawingPDF } from '../js/studio/drawing.js';

// Record projection requests and page placement independently of browser fonts
// and JPEG encoders. The binary payload also exercises byte-based PDF offsets.
async function sheet(t, info) {
  const text = [], views = {};
  const ctx = {
    beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, fill() {}, fillRect() {},
    save() {}, restore() {}, rotate() {}, translate() {},
    fillText(value) { text.push(value); },
    drawImage(view, x, y, w, h) { views[view.key] = { ...view, x:x+w/2, y:y+h/2 }; },
  };
  const canvas = {
    getContext() { return ctx; },
    toBlob(done, type) { done(new Blob([Uint8Array.of(255,216,255,217)], {type})); },
  };
  globalThis.document = { createElement:() => canvas };
  t.after(() => { delete globalThis.document; });
  const pdf = await drawingPDF({
    info, locale:'ko', name:'시험 부품',
    render(key, width, height, span) { return { key, width, height, span }; },
  });
  return { text, views, pdf };
}

test('third-angle projections align and use one physical scale for a Z-up model in metres', async t => {
  const { text, views } = await sheet(t, { size:{x:.11,y:.06,z:.02}, mm:1000, zUp:true });
  const { front, top, side } = views;
  assert.equal(front.x, top.x);
  assert.equal(front.y, side.y);
  assert.ok(top.y < front.y && side.x > front.x);
  assert.equal(front.width, top.width);
  assert.equal(front.height, side.height);
  assert.equal(top.height, side.width);
  assert.ok(text.includes('110 × 60 × 20') && text.includes('mm') && text.includes('1.1 : 1'));
  for (const v of [front, top, side]) assert.ok(Math.abs(v.height / (12 * v.span * 1000) - 1.1) < 1e-8);
});

test('a planar sheet retains its assumed units and produces a valid A4 PDF object table', async t => {
  const { text, views, pdf } = await sheet(t, { size:{x:500,y:140,z:0}, mm:1, assumed:true });
  assert.ok(text.includes('mm 가정'));
  for (const v of Object.values(views)) assert.ok(Number.isFinite(v.span) && v.span > 0);
  assert.equal(pdf.type, 'application/pdf');
  const data = Buffer.from(await pdf.arrayBuffer()).toString('latin1');
  assert.match(data, /\/MediaBox \[0 0 841\.889\d+ 595\.275\d+\]/);
  const start = Number(data.match(/startxref\n(\d+)\n%%EOF/)[1]);
  const table = data.slice(start).split('\n');
  assert.equal(table[0], 'xref');
  assert.equal(table[1], '0 6');
  for (let n = 1; n <= 5; n++) {
    const offset = Number(table[n + 2].slice(0, 10));
    assert.ok(data.startsWith(n + ' 0 obj\n', offset));
  }
});
