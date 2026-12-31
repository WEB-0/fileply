const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { inflateRawSync } = require('node:zlib');
const base = process.argv[2] || 'http://127.0.0.1:4173/';

// The sizes of the records that begin a table in an HWP file. Its text is packed and starts at a multiple of 64 bytes.
function tableRecords(file) {
  for (let start = 512; start < file.length; start += 64) {
    let data;
    try { data = inflateRawSync(file.subarray(start)); } catch { continue; }
    if (data.length < 4 || (data.readUInt32LE(0) & 1023) !== 66) continue;
    const sizes = [];
    for (let at = 0; at < data.length;) {
      const head = data.readUInt32LE(at), long = head >>> 20 === 4095, size = long ? data.readUInt32LE(at + 4) : head >>> 20;
      at += long ? 8 : 4;
      if ((head & 1023) === 71 && data.toString('latin1', at, at + 4) === ' lbt') sizes.push(size);
      at += size;
    }
    return sizes;
  }
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage();
    await p.goto(base + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    const { checks: results, hwp } = await p.evaluate(async () => {
      const { lib } = await import('./js/core/libs.js');
      const { HwpDocument } = await lib.rhwp();
      const { structuredWord } = await import('./js/tools/_hwp-word.js');
      const word = (await import('./js/tools/word-batch.js')).default;
      const { openHwp } = await import('./js/tools/hwp-to-pdf.js');
      const doc = HwpDocument.createEmpty();
      doc.createBlankDocument();
      doc.pasteHtml(0, 0, 0, '<p>서식 확인</p><table><tr><td>셀 내용</td><td>둘</td></tr></table>');
      doc.applyCharFormat(
        0,
        0,
        0,
        2,
        JSON.stringify({ bold: true, italic: true, textColor: '#AA2200', fontSize: 1800 }),
      );
      doc.applyParaFormat(0, 0, JSON.stringify({ alignment: 'center' }));
      const { blob } = await structuredWord(doc, 'sample');
      doc.free();
      const zip = await (await lib.jszip()).loadAsync(blob);
      const xml = await zip.file('word/document.xml').async('string');
      const checks = ['<w:b/>', '<w:i/>', 'AA2200', 'w:val="36"', 'w:val="center"', '<w:tbl>', '셀 내용'].map(
        (s) => xml.includes(s),
      );
      let hwp;
      for (const format of ['hwp', 'hwpx']) {
        const [r] = await word.run({
          files: [new File([blob], 'sample.docx')],
          opts: { format },
          progress() {},
        });
        if (format === 'hwp') hwp = [...r.bytes];
        const hw = await openHwp(new File([r.bytes], r.name));
        try {
          const z = await (await lib.jszip()).loadAsync(hw.doc.exportHwpx());
          const s = await z.file('Contents/section0.xml').async('string');
          checks.push(
            s.includes('서식'),
            s.includes('셀 내용'),
            s.includes('<hp:tbl'),
            JSON.parse(hw.doc.getCharPropertiesAt(0, 0, 0)).bold,
          );
        } finally {
          hw.doc.free();
        }
      }
      return { checks, hwp };
    });
    console.log(results);
    assert.ok(results.every(Boolean));
    // Strict readers stop at a table whose record is shorter than this.
    const sizes = tableRecords(Buffer.from(hwp));
    assert.equal(sizes.length, 1);
    assert.ok(sizes[0] >= 46, `the record of the table has ${sizes[0]} bytes`);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
