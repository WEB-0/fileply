import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stampDocument } from '../js/stamp-hwpx.js';
import { stampDocument as stampDocx } from '../js/stamp-docx.js';
import { zipPackage } from '../js/core/disk-zip.js';

// Read local STORE entries without relying on a network or a browser.
function unpack(blobBytes) {
  const files = new Map();
  let pos = 0;
  while (blobBytes.readUInt32LE(pos) === 0x04034b50) {
    assert.equal(blobBytes.readUInt16LE(pos + 8), 0);
    const nameEnd = pos + 30 + blobBytes.readUInt16LE(pos + 26);
    const name = blobBytes.toString('utf8', pos + 30, nameEnd);
    const start = nameEnd + blobBytes.readUInt16LE(pos + 28);
    const end = start + blobBytes.readUInt32LE(pos + 18);
    files.set(name, blobBytes.subarray(start, end));
    pos = end;
  }
  assert.equal(blobBytes.readUInt32LE(pos), 0x02014b50);
  return files;
}

test('Hangul packages start with the MIME entry and embed one floating picture at print size', async () => {
  const image = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  for (const [isSeal, width, height, w, h] of [[false, 306, 222, 7087, 5141], [true, 200, 400, 2551, 5102]]) {
    const canvas = { width, height, toBlob(callback, type) {
      assert.equal(type, 'image/png');
      callback(new Blob([image]));
    }};
    const blob = await stampDocument(canvas, isSeal, 'hwpx');
    assert.equal(blob.type, 'application/hwp+zip');
    const files = unpack(Buffer.from(await blob.arrayBuffer()));
    assert.equal(files.keys().next().value, 'mimetype');
    assert.equal(files.get('mimetype').toString(), blob.type);
    assert.deepEqual(files.get('BinData/image1.png'), image);
    const xml = files.get('Contents/section0.xml').toString();
    assert.equal(xml.match(/<hp:pic /g).length, 1);
    assert.match(xml, /textWrap="IN_FRONT_OF_TEXT"/);
    assert.match(xml, /<hp:pos [^>]*treatAsChar="0"[^>]*allowOverlap="1"/);
    assert.ok(xml.includes('<hp:sz width="'+w+'" height="'+h+'"'));
    assert.ok(xml.includes('<hp:imgClip left="0" right="'+w+'" top="0" bottom="'+h+'"'));
  }
});

test('Word packages display an unlocked transparent PNG in front of text, at the same size across resolutions', async () => {
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  for (const scale of [2, 3, 6]) {
    for (const seal of [false, true]) {
      const width = (seal ? 100 : 200) * scale, height = 100 * scale;
      const canvas = { width, height, toBlob(callback, type) {
        assert.equal(type, 'image/png');
        callback(new Blob([png]));
      }};
      const blob = await stampDocx(canvas, seal);
      assert.equal(blob.type, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      const files = unpack(Buffer.from(await blob.arrayBuffer()));
      assert.match(files.get('[Content_Types].xml').toString(), /image\/png/);
      assert.match(files.get('_rels/.rels').toString(), /Target="word\/document.xml"/);
      assert.match(files.get('word/settings.xml').toString(), /compatibilityMode.*w:val="15"/);
      assert.deepEqual(files.get('word/media/image1.png'), png);
      const doc = files.get('word/document.xml').toString();
      const ref = doc.match(/<a:blip r:embed="([^"]+)"/)[1];
      const rels = files.get('word/_rels/document.xml.rels').toString();
      assert.ok(rels.includes('Id="' + ref + '"') && rels.includes('Target="media/image1.png"'));
      assert.equal(doc.match(/<wp:anchor /g).length, 1);
      assert.match(doc, /behindDoc="0"[^>]*locked="0"[^>]*allowOverlap="1"/);
      assert.match(doc, /<wp:wrapNone\/>/);
      assert.doesNotMatch(doc, /<wp:inline|<w:t\b/);
      const size = seal ? 'cx="648000" cy="648000"' : 'cx="900000" cy="450000"';
      assert.ok(doc.includes('<wp:extent ' + size) && doc.includes('<a:ext ' + size));
    }
  }
});

test('Package paths cannot escape the document or use absolute names', () => {
  for (const name of ['../evil.png', '/evil', 'a/../b', 'a//b', 'C:/evil', 'a\\b', './file',
    '../[Content_Types].xml', 'word/../_rels/.rels', 'x/.rels', 'word/_rels/../../document.xml.rels']) {
    assert.throws(() => zipPackage({ [name]: '' }), /Invalid package path/);
  }
});
