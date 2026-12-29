// Run against a local Fileply server with playwright-core on NODE_PATH.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers:'block' });
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    p.setDefaultTimeout(15000);
    await p.goto(base + '?dev&lang=ko', { waitUntil:'domcontentloaded' });
    await p.waitForFunction(() => window.PS);
    await p.addStyleTag({ url: new URL('css/t-editor-roster.css', base).href });
    const open = () => p.evaluate(async () => {
      const { chooseRoster } = await import('./js/tools/_ed-roster.js');
      window.fields = [
        { type:'field', kind:'text', name:'이름', x:30, y:35, w:160, h:25, size:13 },
        { type:'field', kind:'checkbox', name:'동의', x:200, y:35, w:25, h:25 },
      ];
      window.chosen = chooseRoster(window.fields);
    });
    const input = p.locator('.ed-roster-dialog input[type=file]');
    const create = p.locator('.ed-roster-create');
    const choose = data => input.setInputFiles({ name:'명단.json', mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify(data)) });
    await open();
    assert.equal(await create.isDisabled(), true);
    await choose([{ 이름:'김하늘', 동의:true }, { 이름:'<img src=x>', 동의:false }]);
    await p.waitForSelector('.ed-roster-dialog tbody tr:nth-child(2)');
    assert.equal(await p.locator('.ed-roster-dialog img').count(), 0);
    assert.match(await p.locator('.ed-roster-dialog tbody').innerText(), /<img src=x>/);
    assert.equal(await p.locator('.ed-roster-dialog').evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
    await choose([{ 이름:'유민' }]);
    await p.locator('.ed-roster-dialog [role=alert]').waitFor();
    assert.equal(await create.isDisabled(), true);
    assert.equal(await p.locator('.ed-roster-dialog tbody tr').count(), 0);
    await p.keyboard.press('Escape');
    assert.equal(await p.evaluate(() => window.chosen), null);

    await p.setViewportSize({ width:1100, height:768 });
    await open();
    await input.setInputFiles({ name:'명단.csv', mimeType:'text/csv', buffer:Buffer.from('이름,동의\n김하늘,예\n유민,아니오') });
    await p.locator('.ed-roster-dialog tbody tr:nth-child(2)').waitFor();
    await create.click();
    const output = await p.evaluate(async () => {
      const { writeFields } = await import('./js/tools/_ed-forms.js');
      const { newPdf, savePdf, openDoc, viewInfo, viewRectToUser } = await import('./js/core/pdf.js');
      const roster = await window.chosen;
      const pdf = await newPdf();
      const data = [0,90,180,270].map((rot, i) => {
        const page = pdf.addPage([500,480]);
        page.setCropBox(20,40,370,315);
        page.setRotation(PDFLib.degrees(rot));
        return window.fields.map(f => ({ ...f, value:roster[i % 2].values[f.name] }));
      });
      await writeFields(pdf, data, []);
      const bytes = await savePdf(pdf, { updateFieldAppearances:false });
      const copy = await PDFLib.PDFDocument.load(bytes);
      const fields = copy.getForm().getFields();
      const reader = await openDoc(bytes);
      try {
        const count = Object.keys(await reader.getFieldObjects()).length;
        const result = copy.getPages().map((page, i) => {
          const v = viewInfo(page);
          const text = fields[i*2], check = fields[i*2+1];
          const rect = text.acroField.getWidgets()[0].getRectangle();
          const expected = viewRectToUser(v, { x:30, y:v.H-60, width:160, height:25 });
          return [text.getText(), check.isChecked(), Object.keys(rect).every(k => rect[k] === expected[k])];
        });
        return { count, result, names:roster.map(row => row.name) };
      } finally { await reader.destroy(); }
    });
    assert.equal(output.count,8);
    assert.deepEqual(output.names,['001_김하늘.pdf','002_유민.pdf']);
    assert.deepEqual(output.result,[['김하늘',true,true],['유민',false,true],['김하늘',true,true],['유민',false,true]]);
    assert.deepEqual(errors,[]);
    console.log('PDF roster dialog and rotated field roundtrip passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
