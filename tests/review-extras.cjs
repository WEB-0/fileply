const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const url = process.argv[2] || 'http://127.0.0.1:19743/';
(async () => {
  const b = await chromium.launch({ channel:'chrome' });
  try {
    const p = await b.newPage({viewport:{width:390,height:810}});
    const errors = [], external = [];
    p.on('pageerror', e => errors.push(e.message));
    p.on('request', req => { if (req.url().includes('private.example')) external.push(req.url()); });
    p.setDefaultTimeout(15000);
    await p.goto(url + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    await p.evaluate(async () => {
      const doc = await PS.pdf.newPdf();
      await doc.attach(new Uint8Array([65,66,67]),'hidden.txt');
      const {PDFString} = PDFLib;
      const field = doc.getForm().createTextField('private-field');
      field.setText('hidden-value');
      field.addToPage(doc.addPage([440,580]),{ x:40, y:100, width:180, height:42 });
      const page = doc.addPage([440,580]);
      for (let i = 0; i < 2; i++) page.node.addAnnot(doc.context.register(doc.context.obj({
        Type:'Annot', Subtype:'Text', Rect:[10,10,80,30], Contents:PDFString.of('private-note'),
      })));
      page.node.addAnnot(doc.context.register(doc.context.obj({
        Type:'Annot', Subtype:'Link', Rect:[20,90,90,110],
        A:{ S:'URI', URI:PDFString.of('https://private.example/') },
      })));
      PS.go('share-check',[new File([await PS.pdf.savePdf(doc)],'sample.pdf',{type:'application/pdf'})]);
    });
    for (const stage of ['original','copy']) {
      if (stage === 'copy') {
        await p.click('.review-copy .btn-primary');
        await p.click('.review-inline summary');
      }
      await p.waitForSelector('.review-details');
      const rows = await p.locator('.review-details>div').evaluateAll(els =>
        Object.fromEntries(els.map(el=>[el.firstChild.textContent,el.lastChild.textContent])));
      assert.equal(rows['첨부 파일'],'문서에 있음');
      assert.equal(rows['주석'],'2쪽');
      assert.equal(rows['양식'],'1쪽');
      assert.equal(rows['링크'],'2쪽');
      assert.doesNotMatch(await p.innerText('.tool-body'),/private-|private\.example|hidden/);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    assert.deepEqual(errors,[]);
    assert.deepEqual(external,[]);
    console.log('Attachment, form, annotation and link flags survived metadata cleanup without showing values');
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
