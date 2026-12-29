// node tests/hwp-quality.cjs http://127.0.0.1:19743/
const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
const base = process.argv[2] || 'http://127.0.0.1:19743/';
(async()=>{
  const b = await chromium.launch({channel:process.argv[3] || 'chrome'});
  try {
    const p = await b.newPage({viewport:{width:390,height:840}});
    await p.goto(base+'?dev&lang=ko');
    await p.waitForFunction(()=>window.PS);
    const count = await p.evaluate(async()=>{
      const {HwpDocument} = await PS.lib.rhwp();
      const {samples,makeFile} = await import('./tests/hwp-samples.js');
      const {default:converter,openHwp} = await import('./js/tools/hwp-to-pdf.js');
      const {pageChecks} = await import('./js/tools/_hwp-review.js');
      const {newPdf,openDoc,koreanFont,savePdf,pageText,renderPage} = await import('./js/core/pdf.js');
      const reference = await newPdf();
      const text = samples.flatMap(s=>s.pages.flatMap(p=>p.text.map(t=>t[0]))).join('');
      const font = await koreanFont(reference,text);
      for(const example of samples) for (const {text,landscape} of example.pages) {
        const dims = [595.28,841.86];
        const page = reference.addPage(landscape ? dims.reverse() : dims);
        for(const [word,x,y] of text)
          page.drawText(word,{x:x*0.75,y:page.getHeight()-y*0.75,size:10,font});
      }
      const expected = await openDoc(await savePdf(reference));
      function check(ok,msg){ if(!ok)throw Error(msg); }
      const flags = pageChecks({type:'TextRun',text:'잘림',bbox:{x:10,y:99,w:30,h:14}},{w:80,h:100});
      check(flags.has('edge'),'clipping flag');
      let total = 0;
      for(const ext of ['hwp','hwpx']){
        let offset = 0;
        for(const example of samples){
          const file = makeFile(HwpDocument,example,ext);
          const hw = await openHwp(file);
          const found = new Set();
          try {
            for(let i=0;i<hw.count;i++)
              for(const key of pageChecks(JSON.parse(hw.doc.getPageRenderTree(i)),hw.sizes[i])) found.add(key);
            if(example.name==='font') check(hw.fonts.includes('FileplyMissing'),file.name);
            else if(example.name!=='orientation')check(found.has(example.name),file.name+' layout');
            check(!found.has('edge'),file.name+' clipping');
          } finally { hw.doc.free(); }
          const out = await converter.run({files:[file],opts:{dpi:150}});
          const doc = await openDoc(out.bytes);
          check(doc.numPages===example.pages.length,file.name+' pages');
          for(let n=1;n<=doc.numPages;n++){
            const source = await expected.getPage(++offset);
            const target = await doc.getPage(n);
            const a = source.getViewport({scale:1}), b = target.getViewport({scale:1});
            check(Math.abs(a.width-b.width)<0.5 && Math.abs(a.height-b.height)<0.5,file.name+' size');
            const canvas = await renderPage(doc,n,{dpi:96});
            const g = canvas.getContext('2d');
            for(const item of (await source.getTextContent()).items.filter(t=>t.str.trim())){
              const x = Math.round(item.transform[4]/0.75), y = Math.round((a.height-item.transform[5])/0.75);
              const w = Math.round(item.width/0.75);
              const ink = (left,top,width,height) => g.getImageData(left,top,width,height).data.some((v,i)=>i%4===0 && v<180);
              check(ink(x,y-12,12,13) && ink(x+w-12,y-12,15,13),file.name+' missing or clipped '+item.str);
            }
            check((await pageText(doc,n))==='',file.name+' image-only default');
            canvas.width=canvas.height=0;
            total++;
          }
          await doc.destroy();
        }
        check(offset===expected.numPages,'reference count');
      }
      await expected.destroy();
      PS.go('hwp-to-pdf',[makeFile(HwpDocument,samples.find(s=>s.name==='orientation'),'hwpx')]);
      return total;
    });
    assert.equal(count,14);
    await p.click('.hw-review summary');
    await p.click('[data-check=orientation] button');
    assert.equal(await p.locator('[data-check=orientation] button').textContent(),'2쪽');
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    console.log(count,'HWP/HWPX pages checked against reference, layout review passed');
  } finally {await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
