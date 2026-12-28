const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const url = process.argv[2] || 'http://127.0.0.1:4173/';
(async () => {
  const browser = await chromium.launch({ channel: process.argv[3] || 'chrome' });
  const p = await browser.newPage({ viewport: {width:1300,height:880} });
  const errors = [];
  p.setDefaultTimeout(18000);
  p.on('pageerror', err => errors.push(err.message));
  const shots = process.env.PDF_OP_SHOTS;
  const shot = async name => { if (shots) await p.screenshot({path: shots+'/'+name+'.png'}); };
  async function checkWidth() {
    for (const width of [320, 390, 768, 1300]) {
      await p.setViewportSize({ width, height:880 });
      const size = await p.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(size <= width + 1, width + ' -> ' + size);
    }
  }
  async function downloadResult(i) {
    const [download] = await Promise.all([p.waitForEvent('download'),
      p.locator('.result-item').nth(i).locator('.result-buttons button').first().click()]);
    const b64 = fs.readFileSync(await download.path()).toString('base64');
    return p.evaluate(async b64 => {
      const data = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      const file = await PS.pdf.openDoc(data);
      try {
        const texts = [], rotations = [];
        const raw = await PS.pdf.loadPdf(data);
        let oldPageOne = false;
        // Also inspect unreachable streams: an edit must not leave the old
        // 'Page 1' operator underneath a patch or in an orphaned page stream.
        for (const [, obj] of raw.context.enumerateIndirectObjects()) {
          if (!(obj instanceof PDFLib.PDFRawStream) || obj.dict.has(PDFLib.PDFName.of('Length1'))) continue;
          const text = new TextDecoder().decode(PDFLib.decodePDFRawStream(obj).decode());
          oldPageOne ||= /<506167652031>\s*Tj/i.test(text);
        }
        for (let n = 1; n <= file.numPages; n++) {
          texts.push(await PS.pdf.pageText(file, n));
          rotations.push((await file.getPage(n)).rotate);
        }
        return { texts, rotations, oldPageOne };
      } finally { await file.destroy(); }
    }, b64);
  }
  try {
    await p.goto(url+'?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    await p.evaluate(async () => {
      const d = await PS.pdf.newPdf();
      const lines = ['학번: 10101 성명: 김민준', '여의도중학교', '학번: 10102 성명: 이서연', '여의도중학교', ''];
      const f = await PS.pdf.koreanFont(d, lines.join(''));
      for (const [i, str] of lines.entries()) {
        const page = d.addPage([420, 550]);
        if (str) page.drawText(str, { x:40, y:482, size:20, font:f });
        if (i===0 || i===2) page.drawText('2026', { x:40, y:405, size:12 });
      }
      window.samplePDF = new File([await PS.pdf.savePdf(d)], '성적표.pdf', {type:'application/pdf'});
      PS.go('organize',[samplePDF]);
    });
    await p.locator('.po-scan').click();
    await p.locator('.po-detect progress').waitFor({state:'detached'});
    const choices = p.locator('.po-choice');
    assert.equal(await choices.count(),2);
    assert.match(await choices.first().innerText(), /4쪽.*|중복 후보/);
    await checkWidth(); await shot('cleanup');
    await choices.first().locator('input').uncheck();
    await p.locator('.modal-foot .btn-primary').click();
    assert.equal(await p.locator('.og-cell').count(),4);
    await p.locator('.og-history').first().click();
    assert.equal(await p.locator('.og-cell').count(),5);
    await p.locator('.po-scan').click();
    await p.locator('.modal-foot .btn-primary').click();
    await p.locator('.og-foot .btn-primary').click();
    const cleaned = await downloadResult(0);
    assert.equal(cleaned.texts.length,3);
    assert.match(cleaned.texts[1],/여의도/);
    await p.evaluate(() => PS.go('split',[samplePDF]));
    await p.locator('.work-options select').first().selectOption('content');
    const labels = p.locator('.po-page-row.po-start .inp');
    await labels.nth(1).waitFor();
    assert.equal(await labels.count(),2);
    assert.equal(await labels.first().inputValue(),'10101_김민준');
    await labels.nth(1).fill('둘째 학생');
    await checkWidth(); await shot('content');
    await p.locator('.work-run .btn-primary').click();
    const files = p.locator('.result-item .name-inp');
    await files.nth(1).waitFor();
    assert.equal(await files.nth(1).inputValue(),'둘째 학생');
    assert.equal((await downloadResult(0)).texts.length,2);
    assert.equal((await downloadResult(1)).texts.length,3);
    await p.evaluate(() => PS.go('pdf-text-edit',[samplePDF]));
    await p.locator('.po-hit').first().click();
    await p.locator('.po-value').fill('학번: 10101 성명: 김하준');
    await p.locator('.po-apply').click();
    await p.locator('.po-hit.changed').waitFor();
    await p.locator('.po-hit').nth(1).click();
    await p.locator('.po-remove').click();
    await p.locator('.po-hit.changed').nth(1).waitFor();
    await checkWidth(); await shot('edit');
    await p.locator('.po-nav .icon-btn').last().click();
    await p.waitForFunction(() => document.querySelector('.po-nav input')?.value === '2' && !document.querySelector('.po-work').inert);
    await p.locator('.po-value').fill('영등포구');
    await p.locator('.po-save').click();
    const edited = await downloadResult(0);
    assert.equal(edited.texts.length,5);
    assert.match(edited.texts[0], /김하준/);
    assert.doesNotMatch(edited.texts[0], /김민준|2026/);
    assert.equal(edited.texts[1], '영등포구');
    assert.match(edited.texts[2], /이서연/);
    assert.match(edited.texts[3], /여의도중학교/);
    await p.evaluate(async () => PS.go('pdf-text-edit',[await PS.sample.pdf(2, {rotate:90})]));
    await p.locator('.po-hit').first().click();
    await p.locator('.po-value').fill('Part A');
    await p.locator('.po-save').click();
    const english = await downloadResult(0);
    assert.deepEqual(english.rotations,[90,90]);
    assert.match(english.texts[0], /Part A/);
    assert.doesNotMatch(english.texts[0], /Page 1/);
    assert.match(english.texts[0], /quick brown fox/);
    assert.equal(english.oldPageOne,false);

    // The two colored rectangles yield identical ink and position totals, but
    // different pixels. A small stray speck is an unchecked blank candidate.
    await p.evaluate(async () => {
      const d = await PS.pdf.newPdf();
      for (const color of [PDFLib.rgb(1,0,0),PDFLib.rgb(0,1,0),PDFLib.rgb(1,0,0)]) {
        const page = d.addPage([400,500]);
        page.drawRectangle({x:40,y:60,width:100,height:120,color});
      }
      d.addPage([400,500]).drawRectangle({x:70,y:70,width:1,height:1});
      const pdf = new File([await PS.pdf.savePdf(d)], '색상.pdf', {type:'application/pdf'});
      PS.go('organize',[pdf]);
    });
    await p.locator('.po-scan').click();
    await p.locator('.po-detect progress').waitFor({state:'detached'});
    assert.equal(await choices.count(),2);
    assert.equal(await choices.first().locator('strong').innerText(),'3쪽');
    assert.ok(await choices.first().locator('input').isChecked());
    assert.equal(await choices.nth(1).locator('strong').innerText(),'4쪽');
    assert.ok(!await choices.nth(1).locator('input').isChecked());
    await p.keyboard.press('Escape');
    assert.equal(await p.locator('.og-cell').count(),4);

    // Print an actual HTML document. The browser writes a transformed content
    // stream with font subsets and multiple drawing operations per line.
    const source = await browser.newPage();
    await source.setContent('<meta charset="utf-8"><h1>Report title</h1><p>Student ID: 00001</p>');
    const htmlPDF = await source.pdf({format:'A4'});
    await source.close();
    await p.evaluate(b64 => PS.go('pdf-text-edit',[new File([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))], 'report.pdf', {type:'application/pdf'})]),htmlPDF.toString('base64'));
    await p.locator('.po-hit').first().waitFor();
    assert.match(await p.locator('.po-value').inputValue(),/Report/);
    await p.locator('.po-value').fill('New title');
    await p.locator('.po-save').click();
    const printed = await downloadResult(0);
    assert.match(printed.texts[0],/New title/);
    assert.doesNotMatch(printed.texts[0],/Report/);
    assert.match(printed.texts[0],/00001/);
    assert.deepEqual(errors,[]);
    console.log('PDF cleanup review, undo, content split and editable names, Korean text replacement, deletion, page rotation and downloads passed');
  } catch (error) {
    console.error(errors,await p.locator('body').innerText().then(s=>s.slice(-640)));
    await shot('failure');
    throw error;
  } finally { await browser.close(); }
})().catch(error=>{ console.error(error);process.exitCode=1; });
