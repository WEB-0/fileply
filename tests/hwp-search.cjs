// Compare actual PDF.js copy order and text origins to independent coordinates.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const base=process.argv[2] || 'http://127.0.0.1:19743/';
(async()=>{
  const browser=await chromium.launch({channel:process.argv[3] || 'chrome'});
  try {
    for(const [lang,width] of [['ko',390],['en',1366]]){
      const p=await browser.newPage({viewport:{width,height:820}});
      p.setDefaultTimeout(20000);
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      await p.goto(base+'?dev&lang='+lang);
      await p.waitForFunction(()=>window.PS);
      const result=await p.evaluate(async ext=>{
        const {HwpDocument}=await PS.lib.rhwp();
        const {samples,makeFile}=await import('./tests/hwp-samples.js');
        const {default:tool}=await import('./js/tools/hwp-to-pdf.js');
        const {openDoc,pageText,renderPage}=await import('./js/core/pdf.js');
        function check(ok,msg){if(!ok)throw Error(msg);}
        const compact=s=>s.replace(/\s/g,'');
        let verified=0;
        for(const example of samples){
          const files=[makeFile(HwpDocument,example,ext)];
          const opts={dpi:ext==='hwp'?150:200};
          const raster=await openDoc((await tool.run({files,opts})).bytes);
          const out=await tool.run({files,opts:{...opts,searchable:true}});
          const pdf=await openDoc(out.bytes);
          for(let i=0;i<example.pages.length;i++){
            const a=await renderPage(raster,i+1,{width:420});
            const b=await renderPage(pdf,i+1,{width:420});
            check(a.toDataURL()===b.toDataURL(),example.name+' image changed');
            a.width=a.height=b.width=b.height=0;
            const text=await pageText(pdf,i+1);
            if(example.name==='shape'){
              check(!text && out.imagePages.join()==='1','unsafe layer');
              continue;
            }
            const expected=example.pages[i].text;
            check(compact(text)===compact(expected.map(r=>r[0]).join('')),example.name+' order '+text);
            const page=await pdf.getPage(i+1);
            const {items}=await page.getTextContent();
            for(const [word,x,y] of expected){
              const item=items.find(it=>it.str===word);
              check(item && Math.abs(item.transform[4]-x*0.75)<1.5 &&
                Math.abs(page.view[3]-item.transform[5]-y*0.75)<1.5,example.name+' origin '+word);
            }
            verified++;
          }
          await raster.destroy();
          await pdf.destroy();
        }
        const mixed={name:'mixed',build(doc){
          const title='서울 하늘 123 ABC';
          doc.insertText(0,0,0,title);
          doc.insertPageBreak(0,0,title.length);
          doc.insertText(0,1,0,'사진');
          doc.createShapeControl(JSON.stringify({sectionIdx:0,paraIdx:1,charOffset:2,
            width:12000,height:5000,treatAsChar:true,textWrap:'Square'}));
        }};
        const file=makeFile(HwpDocument,mixed,ext);
        const {default:batch}=await import('./js/tools/hwp-batch.js');
        const [out]=await batch.run({files:[file],opts:{output:'pdf',pages:'2',dpi:150,searchable:true},progress(){}});
        check(out.imagePages.join()==='1','selected page renumbering');
        PS.go('hwp-to-pdf',[file]);
        return verified;
      },lang==='ko'?'hwp':'hwpx');
      assert.equal(result,6);
      await p.click('.work-side .field-check');
      await p.click('.work-side .btn-primary');
      await p.waitForSelector('.hw-ocr');
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await p.click('.hw-ocr');
      await p.waitForURL(u=>u.hash==='#/ocr');
      await p.waitForSelector('.work-options input[type=text]');
      assert.equal(await p.locator('.work-options input[type=text]').last().inputValue(),'2');
      assert.deepEqual(errors,[]);
      console.log(lang,'search, positions, unchanged pixels, batch and page-specific OCR handoff passed');
      await p.close();
    }
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
