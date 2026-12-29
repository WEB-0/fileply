// Run against a local Fileply server with playwright-core on NODE_PATH.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4198/';

(async () => {
  const browser = await chromium.launch({ channel:'chrome' });
  try {
    const p = await browser.newPage({ serviceWorkers:'block' });
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(base + '?dev&lang=ko', { waitUntil:'domcontentloaded' });
    await p.waitForFunction(() => window.PS);
    const result = await p.evaluate(async () => {
      const { existingFields } = await import('./js/tools/_ed-existing.js');
      const { readRoster, writeFields } = await import('./js/tools/_ed-forms.js');
      const { newPdf, openDoc, savePdf } = await import('./js/core/pdf.js');
      const pdf = await newPdf();
      const { PDFDocument, PDFName, degrees } = window.PDFLib;
      const name = PDFName.of;
      const pages = [0,90,180,270].map(rotation => {
        const page = pdf.addPage([500,480]);
        page.setCropBox(20,40,370,315);
        page.setRotation(degrees(rotation));
        return page;
      });
      const form = pdf.getForm();
      const person = form.createTextField('신청.이름');
      person.setText('Before');
      person.acroField.dict.set(name('DV'), PDFLib.PDFHexString.fromText('Default'));
      person.setMaxLength(12);
      person.enableRequired();
      for (const page of pages) person.addToPage(page, { x:60.5, y:90.5, width:119, height:23 });
      person.setFontSize(12);
      person.updateAppearances(form.getDefaultFont());
      const original = form.createTextField('Memo');
      original.addToPage(pages[0], { x:40, y:205, width:190, height:24 });
      original.setText('Untouched');
      original.updateAppearances(form.getDefaultFont());
      for (const [i,n] of ['readOnly','hidden','password'].entries()) {
        const field = form.createTextField(n);
        field.addToPage(pages[0], { x:40, y:240+30*i, width:190, height:24, hidden:n==='hidden' });
        if (n === 'readOnly') field.enableReadOnly();
        if (n === 'password') field.enablePassword();
      }
      const button = form.createRadioGroup('Radio');
      button.addOptionToPage('A', pages[1], { x:80, y:300, width:20, height:20 });
      for (const [i,n] of ['동의','기타'].entries()) {
        const field = form.createCheckBox(n);
        field.addToPage(pages[i], { x:200, y:125, width:20, height:20 });
        const normal = field.acroField.getWidgets()[0].getAppearances().normal;
        normal.set(name('OptIn'), normal.get(name('Yes')));
        normal.delete(name('Yes'));
        if (!i) field.check();
      }
      const save = doc => savePdf(doc, { updateFieldAppearances:false });
      const originalBytes = await save(pdf);
      async function scan(bytes) {
        const reader = await openDoc(bytes);
        try { return await Promise.all(pages.map((_,i) => existingFields(reader, i+1))); }
        finally { await reader.destroy(); }
      }
      const objects = await scan(originalBytes);
      const before = objects.flat();
      const first = before.filter(o => o.name === '신청.이름');
      const source = await PDFDocument.load(originalBytes);
      const dictionaryOf = (doc, n) => {
        const field = doc.getForm().getField(n);
        return [field.acroField, ...field.acroField.getWidgets()].map(item => item.dict.toString()).join(' ');
      };
      const preserved = ['Memo','readOnly','hidden','password','Radio'];
      const untouched = preserved.map(n => dictionaryOf(source, n));
      const prior = dictionaryOf(source, person.getName());
      await writeFields(source, objects);
      const unchanged = prior === dictionaryOf(source, person.getName());
      const roster = await readRoster(new File([JSON.stringify([{
        '신청.이름':'이연수', 'Memo':'Untouched', '동의':false, '기타':true,
      }])], '명단.json'), objects);
      const changed = objects.map(list => list.map(o => ({ ...o, value:roster[0].values[o.name] })));
      // One edited widget must update all instances, including unchanged ones.
      changed[1][0].value = changed[1][0].initial;
      changed[2].push({ type:'field', kind:'text', x:30, y:25, w:95, h:23, size:12, name:'Memo', value:'Second' });
      await writeFields(source, changed);
      const bytes = await save(source);
      const copy = await PDFDocument.load(bytes);
      const ff = copy.getForm();
      const after = (await scan(bytes)).flat();
      const checkbox = ff.getCheckBox('기타');
      const blank = await PDFDocument.load(originalBytes);
      const cleared = structuredClone(objects);
      cleared[0][0].value = '';
      await writeFields(blank, cleared);
      const clearedValues = (await scan(await save(blank))).flat().filter(o => o.name === '신청.이름').map(o => o.value);
      const tooLong = structuredClone(objects);
      tooLong[0][0].value = 'x'.repeat(13);
      let refused = false;
      try { await writeFields(await PDFDocument.load(originalBytes), tooLong); }
      catch (e) { refused = e.name === 'UserError'; }
      const xfa = await PDFDocument.load(originalBytes);
      xfa.getForm().acroForm.dict.set(name('XFA'), xfa.context.register(xfa.context.stream('<xfa/>')));
      const xfaFields = await scan(await save(xfa));
      return {
        names:before.map(f=>f.name), existing:before.every(o=>o.existing && o.initial === o.value),
        ids:before.map(o=>o.id), checks:before.filter(o=>o.kind==='checkbox').map(o=>o.value),
        positions:first.map(o=>[o.x,o.y,o.w,o.h]), sizes:first.map(o=>o.size),
        required:first.every(o=>o.required && o.maxLen===12),
        values:after.filter(o=>o.name==='신청.이름').map(o=>o.value),
        checksAfter:after.filter(o=>o.kind==='checkbox').map(o=>o.value),
        custom:checkbox.acroField.getValue().decodeText(),
        positionsAfter:after.filter(o=>o.name==='신청.이름').map(o=>[o.x,o.y,o.w,o.h]),
        untouched:preserved.every((n,i)=>dictionaryOf(copy,n)===untouched[i]),
        copyNames:ff.getFields().map(f=>f.getName()),
        unchanged, refused, clearedValues, xfaFields:xfaFields.flat().length,
      };
    });
    assert.deepEqual(result.names, ['신청.이름','Memo','동의','신청.이름','기타','신청.이름','신청.이름']);
    assert.equal(result.existing && result.required, true);
    assert.equal(new Set(result.ids).size, result.ids.length);
    assert.deepEqual(result.checks,[true,false]);
    assert.deepEqual(result.positions,[[40,241,120,24],[50,40,24,120],[210,50,120,24],[241,210,24,120]]);
    assert.deepEqual(result.sizes,[12,12,12,12]);
    assert.equal(result.unchanged,true);
    assert.deepEqual(result.clearedValues,Array(4).fill(''));
    assert.deepEqual(result.values,Array(4).fill('이연수'));
    assert.deepEqual(result.checksAfter,[false,true]);
    assert.equal(result.custom,'OptIn');
    assert.deepEqual(result.positionsAfter,result.positions);
    assert.equal(result.untouched,true);
    assert.equal(result.copyNames.length,9);
    assert.ok(result.copyNames.includes('Memo_2'));
    assert.equal(result.refused,true);
    assert.equal(result.xfaFields,0);
    assert.deepEqual(errors,[]);
    console.log('Existing PDF fields, crop/rotation, shared values, custom checkboxes and roster passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode=1; });
