import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanText, verifyRasterPages } from '../js/core/pdf-review.js';

test('verify page count and extraction on rasterized pages only', async () => {
  const doc = fixture([['visible'],[],['unexpected']]);
  assert.equal(await verifyRasterPages(doc, 2, [2], () => {}), false);
  assert.equal(await verifyRasterPages(doc, 3, [2], () => {}), true);
  assert.equal(await verifyRasterPages(doc, 3, [2,3], () => {}), false);
  assert.deepEqual(doc.cleaned,[2,2,3]);
});

function fixture(runs) {
  return {
    cleaned: [],
    numPages: runs.length,
    async getPage(n) {
      return {
        getTextContent() {
          if (!runs[n-1]) throw Error('unreadable page');
          return { items: runs[n-1].map(str => typeof str === 'string' ? { str } : str) };
        },
        cleanup: () => this.cleaned.push(n),
      };
    },
  };
}

test('review groups split runs and repeated patterns by page without including values', async () => {
  const doc = fixture([['x'.repeat(12000), ' reader@', 'example.test 010-0000-0000'],
    ['reader@example.test 990101-1******'], [], null, [{ str:'reader',hasEOL:true },'@example.test']]);
  const report = await scanText(doc, () => true, () => {});
  assert.deepEqual(report, {
    pages: { email:[1,2], rrn:[2], phone:[1] }, hits:[1,2], empty:[3], failed:[4], total:5,
  });
  assert.deepEqual(doc.cleaned, [1,2,3,4,5]);
});

test('stopping never reports a partial pass or starts another page', async () => {
  const doc = fixture([['hello'], ['next']]);
  let active = true;
  assert.equal(await scanText(doc, () => active, n => { if (n === 2) active = false; }), null);
  assert.deepEqual(doc.cleaned, [1]);
});
