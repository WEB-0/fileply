// Synthetic inputs only. Exercise XML editing and re-open exported copies with
// the actual Hangul engine, including independent images with duplicate IDs.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({channel:process.argv[3] || 'chrome'});
  try {
    const page = await browser.newPage({serviceWorkers:'block'});
    const errors = [];
    page.on('pageerror',err=>errors.push(err.message));
    page.on('console',msg=>{ if (msg.type()==='log') console.log(msg.text()); });
    page.setDefaultTimeout(18000);
    await page.goto((process.argv[2] || 'http://127.0.0.1:4173/') + '?dev&lang=ko');
    await page.waitForFunction(()=>window.PS);
    await page.evaluate(async () => {
      const {HwpDocument} = await PS.lib.rhwp();
      const JSZip = await PS.lib.jszip();
      const tool = (await import('./js/tools/hwp-manage.js')).default;
      const run = (mode,files,opts) => tool.run({files,opts:{mode,...opts}});
      const check = (ok,label)=>{ if (!ok) throw Error(label); };
      function build(fn,name='여의도중.hwpx') {
        const doc = HwpDocument.createEmpty();
        try {
          doc.createBlankDocument();
          fn(doc);
          return new File([name.endsWith('.hwp') ? doc.exportHwp() : doc.exportHwpx()],name);
        } finally { doc.free(); }
      }
      function inspect(bytes) {
        const doc = new HwpDocument(bytes);
        try {
          const pages = Array.from({length:doc.pageCount()},(_,i)=>JSON.parse(doc.getPageText(i)).trim());
          return { pages, sections:doc.getSectionCount() };
        } finally { doc.free(); }
      }
      const asFile = out=>new File([out.bytes],out.name);
      const table = label => doc=>{
        const { controlIdx } = JSON.parse(doc.createTable(0,0,0,2,2));
        doc.mergeTableCells(0,0,controlIdx,0,0,0,1);
        [label,'=SUM(1,2)','001'].forEach((value,i)=>doc.insertTextInCell(0,0,controlIdx,i,0,0,value));
      };
      const first = build(doc=>{
        doc.insertText(0,0,0,'수업 2026년 2026');
        doc.applyCharFormat(0,0,4,6,JSON.stringify({bold:true}));
        doc.insertPageBreak(0,0,doc.getParagraphLength(0,0));
        doc.insertText(0,1,0,'둘째 쪽');
        doc.splitSection(0,1,doc.getParagraphLength(0,1));
        doc.insertText(1,0,0,'셋째 쪽');
        doc.setPageDef(1,JSON.stringify({landscape:true}));
      });
      const data = build(table('2026'));
      const legacy = build(table('2026'),'여의도중.hwp');
      const before = new Uint8Array(await first.arrayBuffer());
      const edited = await run('replace',[first,data,legacy],{find:'2026',replace:'2026 & <새해>'});
      check(edited.length===3 && new Set(edited.map(o=>o.name)).size===3,'repeat file names');
      for (const out of edited) {
        const doc = new HwpDocument(out.bytes);
        try { check(JSON.parse(doc.searchAllText('2026 & <새해>',true,true)).length>0,'editable replacement '+out.name); }
        finally { doc.free(); }
      }
      check(inspect(edited[0].bytes).pages[0]==='수업 2026 & <새해>년 2026 & <새해>','run boundary or recursive replacements');
      check(inspect(before).pages[0]==='수업 2026년 2026','source changed');
      const keep = await run('replace',[first],{find:'없는 구절',replace:'아무 문구'});
      check(keep[0].blob===first,'unmatched original keeps exact bytes');
      const stale = await JSZip.loadAsync(before);
      stale.file('Preview/PrvText.txt','private-original-preview');
      const withPreview = new File([await stale.generateAsync({type:'uint8array'})],'preview.hwpx');
      const cleared = await run('replace',[withPreview],{find:'2026',replace:'',remove:true});
      const saved = await JSZip.loadAsync(cleared[0].bytes);
      check((await saved.file('Preview/PrvText.txt').async('uint8array')).length===2,'stale preview leak');
      check(!inspect(cleared[0].bytes).pages[0].includes('2026'),'confirmed deletion');
      console.log('HWP and HWPX replacement and no-op handling passed');
      const tables = await run('extract',[data,legacy],{extract:'tables'});
      const XLSX = await PS.lib.xlsx();
      const book = XLSX.read(tables[0].bytes,{type:'array'});
      check(book.SheetNames.length===3,'missing table sheets');
      const sheet = book.Sheets[book.SheetNames[1]];
      check(sheet['!merges'][0].e.c===1 && sheet.A2.t==='s' && !sheet.A2.f && sheet.A2.v==='=SUM(1,2)' && sheet.B2.v==='001','unsafe table extraction');
      console.log('Merged cells, literal spreadsheet values and combined workbook passed');
      const parts = await run('split',[first],{pages:'2,3'});
      check(parts.length===2 && inspect(parts[0].bytes).pages.join()==='둘째 쪽' && inspect(parts[1].bytes).pages.join()==='셋째 쪽','editable split');
      const selected = await run('split',[first],{pages:'3,1',split:'together'});
      check(inspect(selected[0].bytes).pages.join('|')==='셋째 쪽|수업 2026년 2026','non-contiguous split');
      const merged = await run('merge',[first,legacy]);
      const roundtrip = inspect(merged.bytes);
      check(roundtrip.sections===3 && roundtrip.pages.length===4 && (await run('extract',[asFile(merged)],{extract:'tables'})).length===1,'section and style mapping');
      const long = build(doc=>doc.insertText(0,0,0,'여의도중학교 정보 교육 자료 '.repeat(350)));
      const rejoined = (await run('split',[long])).map(o=>inspect(o.bytes).pages.join('').replace(/\s/g,'')).join('');
      check(rejoined==='여의도중학교정보교육자료'.repeat(350),'wrapped paragraph');
      console.log('Section and page splitting, joined pages and mixed-format merging passed');

      const photo = async seed=>{
        const canvas = document.createElement('canvas');
        canvas.width=2050; canvas.height=980;
        const ctx = canvas.getContext('2d');
        const pixels = ctx.createImageData(canvas.width,canvas.height);
        for (let i=0;i<pixels.data.length;i+=4) {
          pixels.data[i]=(i*seed)%255;
          pixels.data[i+1]=((i>>9)*seed)%255;
          pixels.data[i+2]=(i>>5)%255;
          pixels.data[i+3]=255;
        }
        ctx.putImageData(pixels,0,0);
        const image = new Uint8Array(await (await new Promise(r=>canvas.toBlob(r,'image/jpeg',.97))).arrayBuffer());
        const file = build(d=>d.insertPicture(0,0,0,'',image,30000,14500,2050,980,'jpg','사진'+seed));
        return {image,file};
      };
      const a = await photo(2), b = await photo(6);
      const small = (await run('compress',[a.file],{level:'small'}))[0];
      check(small.bytes.length<a.file.size && inspect(small.bytes).pages.length===1,'smaller HWPX');
      const fit = (await run('compress',[a.file],{level:'target',limitMB:Math.ceil(small.bytes.length/1000)/1000}))[0];
      check(!fit.overLimit && fit.bytes.length<=Math.ceil(small.bytes.length/1000)*1000 && inspect(fit.bytes).pages.length===1,'fit per-document budget');
      const kept = (await run('compress',[a.file],{level:'target',limitMB:100}))[0];
      check(!kept.overLimit && kept.blob===a.file,'already fits without changes');
      const missed = (await run('compress',[a.file],{level:'target',limitMB:.001}))[0];
      check(missed.overLimit && missed.bytes.length>1000 && missed.bytes.length<=small.bytes.length,'show overage on best available copy');
      const joined = await run('merge',[a.file,b.file]);
      const joinedArchive = await JSZip.loadAsync(joined.bytes);
      const references = await joinedArchive.file('Contents/section1.xml').async('string');
      check(references.includes('binaryItemIDRef="image2"'),'missing image remap');
      const images = await run('extract',[asFile(joined)],{extract:'images'});
      check(images.length===2 && [a,b].every((input,i)=>input.image.length===images[i].bytes.length &&
        input.image.every((v,n)=>v===images[i].bytes[n])),'binary resources were mixed or modified');
      const second = (await run('split',[asFile(joined)],{pages:'2'}))[0];
      const zip = await JSZip.loadAsync(second.bytes);
      check(Object.keys(zip.files).filter(n=>n.startsWith('BinData/')).length===1,'unselected image retained');
      const extracted = await run('extract',[asFile(second)]);
      check(extracted.length===1 && b.image.every((v,i)=>v===extracted[0].bytes[i]),'wrong extracted image');
      console.log('Compressed images, resource collisions, split pruning and exact bytes passed');
      const corrupt = await JSZip.loadAsync(before);
      corrupt.file('Contents/section0.xml','<!DOCTYPE doc><doc/>');
      const broken = new File([await corrupt.generateAsync({type:'uint8array'})],'test.hwpx');
      for (const task of [()=>run('split',[first],{pages:'4'}),()=>run('merge',[first]),()=>run('compress',[broken]),
        ()=>run('replace',[first],{find:'2026',replace:''}),()=>run('split',[first],{pages:'1,1'})]) {
        let failed=false;
        try { await task(); } catch { failed=true; }
        check(failed,'unsafe input accepted');
      }
      window.hwpTestFiles = [first,data];
    });
    await page.setViewportSize({ width:390,height:844 });
    await page.evaluate(()=>{
      const dt = new DataTransfer();
      for (const file of window.hwpTestFiles) dt.items.add(file);
      document.querySelector('.studio-hero').dispatchEvent(new DragEvent('drop',{dataTransfer:dt}));
    });
    await page.click('[data-task=edit]');
    await page.locator('.start-choices a[href="#/hwp-merge"]').waitFor();
    await page.fill('.search-inp','한글 500KB');
    await page.press('.search-inp','Enter');
    const mb = page.locator('.work-side input[type=number]:visible');
    await mb.waitFor();
    assert.equal(Number(await mb.inputValue()),.5);
    assert.equal(await page.locator('.fileitem').count(),2);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    console.log('Hangul target size via mobile search passed');
    await page.setViewportSize({width:1280,height:800});
    await page.evaluate(()=>PS.go('hwp-replace',window.hwpTestFiles));
    const controls = page.locator('.work-side input[type=text]');
    await controls.nth(0).fill('2026');
    await controls.nth(1).fill('2027');
    await page.locator('.preview-stage').getByText(/2027/).first().waitFor();
    await page.locator('.tool-modes a[href="#/hwp-merge"]').click();
    await page.locator('.preview-stage').getByText(/3쪽/).first().waitFor();
    assert.equal(await page.locator('.fileitem').count(),2);
    await page.locator('.tool-modes a[href="#/hwp-replace"]').click();
    await page.locator('.preview-stage').getByText(/2027/).first().waitFor();
    assert.equal(await controls.nth(0).inputValue(),'2026');
    assert.equal(await controls.nth(1).inputValue(),'2027');
    await page.locator('.work-side button.btn-primary').click();
    await page.locator('.result-item').nth(1).waitFor();
    assert.deepEqual(errors,[]);
    console.log('Batch replace preview, file handoff and downloads passed');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1});
