const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
(async () => {
  const browser = await chromium.launch({ channel: process.argv[3] || 'chrome' });
  try {
    const p = await browser.newPage();
    await p.goto(base + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    const results = await p.evaluate(async () => {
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
      for (const format of ['hwp', 'hwpx']) {
        const [r] = await word.run({
          files: [new File([blob], 'sample.docx')],
          opts: { format },
          progress() {},
        });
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
      return checks;
    });
    console.log(results);
    assert.ok(results.every(Boolean));
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
