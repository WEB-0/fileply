// Compare actual PDF.js copy order and text origins to independent coordinates.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const base=process.argv[2] || 'http://127.0.0.1:19743/';
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try {
    for(const [lang,width] of [['ko',390],['en',1366]]){
      const p=await browser.newPage({viewport:{width,height:820},acceptDownloads:true});
      p.setDefaultTimeout(20000);
      const errors=[], fonts=[];
      p.on('pageerror',e=>errors.push(e.message));
      p.on('request',r=>/\.(ttf|otf|woff2?)(\?|$)/.test(r.url()) && /NotoSansKR|nanum|noto/i.test(r.url()) && fonts.push(r.url()));
      await p.goto(base+'?dev&lang='+lang);
      await p.waitForFunction(()=>window.PS);
      const result=await p.evaluate(async ext=>{
        const {HwpDocument}=await PS.lib.rhwp();
        const {samples,makeFile,addPicture,addShape}=await import('./tests/hwp-samples.js');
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
          check(!out.imagePages.length,example.name+' left as a picture');
          const pdf=await openDoc(out.bytes);
          for(let i=0;i<example.pages.length;i++){
            const a=await renderPage(raster,i+1,{width:420});
            const b=await renderPage(pdf,i+1,{width:420});
            check(a.toDataURL()===b.toDataURL(),example.name+' image changed');
            a.width=a.height=b.width=b.height=0;
            const text=await pageText(pdf,i+1);
            const expected=example.pages[i].text;
            // The number of a footnote is on the page as well. Here the engine draws it behind the text.
            const seen=expected.map(r=>r[0]).join('')+(example.name==='foot'?'1)':'');
            check(compact(text)===compact(seen),example.name+' order '+text);
            const page=await pdf.getPage(i+1);
            const {items}=await page.getTextContent();
            for(const [line,x,y] of expected){
              const item=items.find(it=>it.str.trim() && Math.abs(it.transform[4]-x*.75)<1.5 && Math.abs(page.view[3]-it.transform[5]-y*.75)<1.5);
              check(item && (item.str.startsWith(line) || line.startsWith(item.str.trim())),example.name+' origin '+line);
              // What a viewer marks is as wide as the letters. Hangul is about as wide as it is high, and a space half of that.
              const letters=item.str.trim().replace(/\d\)$/,''), wide=[...letters].reduce((sum,c)=>sum+(c===' '?.5:.97),0)*item.height;
              if(letters===item.str.trim())check(Math.abs(item.width-wide)<1.5,example.name+' width '+line+' '+item.width+' '+wide);
            }
            verified++;
          }
          await raster.destroy();
          await pdf.destroy();
        }
        // What one cannot see does not get into the PDF either.
        const hide=(name,build)=>({name,build(doc){doc.insertText(0,0,0,'이름 홍길동 공개');build(doc);}});
        const textOf=async example=>{
          const out=await tool.run({files:[makeFile(HwpDocument,example,ext)],opts:{dpi:150,searchable:true}});
          const pdf=await openDoc(out.bytes);
          try{return await pageText(pdf,1);}finally{await pdf.destroy();}
        };
        const name=[145,130,43,19], fill={fillType:'solid',borderWidth:0};
        check(compact(await textOf(hide('open',()=>{})))==='이름홍길동공개','all letters');
        check(compact(await textOf(hide('black',doc=>addShape(doc,name,{...fill,fillBgColor:0}))))==='이름공개','under a black box');
        check(compact(await textOf(hide('white',doc=>addShape(doc,name,{...fill,fillBgColor:0xffffff}))))==='이름공개','under a white box');
        check(compact(await textOf(hide('ink',doc=>doc.applyCharFormat(0,0,3,6,JSON.stringify({textColor:'#ffffff'})))))==='이름공개','white letters');
        // Page 2 is only a picture. Page 3 holds a page number beside one, page 4 more text, and page 5 nothing at all.
        const mixed={name:'mixed',build(doc){
          const title='서울 하늘 123 ABC', text='사진 아래에 이런 설명이 스무 글자보다 길게 있습니다';
          doc.insertText(0,0,0,title);
          doc.insertPageBreak(0,0,title.length);
          addPicture(doc,1);
          doc.insertPageBreak(0,1,1);
          doc.insertText(0,2,0,'- 3 -');
          addPicture(doc,2,5);
          doc.insertPageBreak(0,2,6);
          doc.insertText(0,3,0,text);
          addPicture(doc,3,text.length);
          doc.insertPageBreak(0,3,text.length+1);
        }};
        const file=makeFile(HwpDocument,mixed,ext);
        const whole=await tool.run({files:[file],opts:{dpi:150,searchable:true}});
        check(whole.imagePages.join()==='2,3','pages with pictures '+whole.imagePages);
        check(/2-3/.test(whole.note),'note '+whole.note);
        const {default:batch}=await import('./js/tools/hwp-batch.js');
        const [out]=await batch.run({files:[file],opts:{output:'pdf',pages:'2',dpi:150,searchable:true},progress(){}});
        check(out.imagePages.join()==='1','selected page renumbering');
        window.mixed=file;
        PS.go('hwp-to-pdf',[file]);
        return verified;
      },lang==='ko'?'hwp':'hwpx');
      assert.equal(result,7);
      await p.click('.work-side .field-check');
      await p.click('.work-side .btn-primary');
      await p.waitForSelector('.hw-ocr');
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await p.click('.hw-ocr');
      await p.waitForURL(u=>u.hash==='#/ocr');
      await p.waitForSelector('.work-options input[type=text]');
      assert.equal(await p.locator('.work-options input[type=text]').last().inputValue(),'2, 3');
      // The first screen names these pages too, and leads to the same place.
      await p.goto(base+'?dev&lang='+lang+'&first');
      await p.waitForFunction(()=>window.PS);
      const bytes=await p.evaluate(async ext=>{
        const {HwpDocument}=await PS.lib.rhwp();
        const {samples,photo,makeFile}=await import('./tests/hwp-samples.js');
        const read=async example=>[...new Uint8Array(await makeFile(HwpDocument,example,ext).arrayBuffer())];
        return [await read(samples.find(s=>s.name==='foot')),await read(photo)];
      },lang==='ko'?'hwpx':'hwp');
      const files=['글자','사진'].map((name,i)=>({name:name+(lang==='ko'?'.hwpx':'.hwp'),mimeType:'application/octet-stream',buffer:Buffer.from(bytes[i])}));
      const line=p.locator('.desk-note'), fits=()=>p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
      const save=async list=>{
        await p.locator('#home-files').setInputFiles(list);
        await p.locator('.desk-page canvas').first().waitFor();
        await p.locator('.desk-set').click();
        await p.locator('.desk-options input[type=checkbox]').check({force:true});
        const [download]=await Promise.all([p.waitForEvent('download'),p.locator('[data-format=pdf]').first().click()]);
        await line.locator('.desk-failed').first().waitFor();
        assert.ok(await fits(),'the line fits the page');
        return download.suggestedFilename();
      };
      assert.equal(await save([files[0]]),'글자.pdf');
      assert.match(await line.innerText(),lang==='ko'?/모든 쪽에서 글자를 검색할 수 있습니다/:/Text can be searched on every page/);
      await p.goto(base+'?dev&lang='+lang+'&both');
      await p.waitForFunction(()=>window.PS);
      assert.match(await save(files),/\.zip$/);
      assert.match(await line.innerText(),lang==='ko'?/사진\.hwpx — 1쪽은 그림 속 글자가 검색되지 않습니다/:/사진\.hwp — .*1/);
      assert.doesNotMatch(await line.innerText(),/글자\.hwpx? —/);
      await p.goto(base+'?dev&lang='+lang+'&one');
      await p.waitForFunction(()=>window.PS);
      assert.equal(await save([files[1]]),'사진.pdf');
      await line.locator('button').first().click();
      await p.waitForURL(u=>u.hash==='#/ocr');
      await p.waitForSelector('.work-options input[type=text]');
      assert.equal(await p.locator('.work-options input[type=text]').last().inputValue(),'1');
      assert.match(await p.locator('.fileitem').innerText(),/사진\.pdf/);
      assert.deepEqual(fonts,[],'no font is loaded for letters that are not seen');
      assert.deepEqual(errors,[]);
      console.log(lang,'search, positions, unchanged pixels, hidden letters, batch and page-specific OCR handoff passed');
      await p.close();
    }
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
