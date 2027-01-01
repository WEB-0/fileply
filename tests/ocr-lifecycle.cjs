// node tests/ocr-lifecycle.cjs http://127.0.0.1:19743/ [--real]
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const base=process.argv[2] || 'http://127.0.0.1:19743/';
(async()=>{
  const b=await chromium.launch({channel:'chrome'});
  try {
    const p=await b.newPage({viewport:{width:390,height:840}});
    p.setDefaultTimeout(15000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.goto(base+'?dev&lang=ko');
    await p.waitForFunction(()=>window.PS);
    await p.evaluate(async real=>{
      const {lib}=await import('./js/core/libs.js');
      const {newPdf,savePdf,openDoc,pageText}=await import('./js/core/pdf.js');
      const {default:ocr}=await import('./js/tools/ocr.js');
      const {default:images}=await import('./js/tools/image-ocr.js');
      function check(ok,msg){ if(!ok) throw Error(msg); }
      const pdf=await newPdf();
      const c=document.createElement('canvas');
      c.width=1100;
      c.height=400;
      const g=c.getContext('2d');
      g.fillStyle='#fff';
      g.fillRect(0,0,1100,400);
      g.fillStyle='#000';
      g.font='bold 64px sans-serif';
      g.fillText('FILEPLY SCAN 2026',110,120);
      g.fillText('서울 한글 문서',110,245);
      const png=new File([await new Promise(r=>c.toBlob(r))],'scan.png',{type:'image/png'});
      const img=await pdf.embedPng(await png.arrayBuffer());
      for(let i=0;i<4;i++)pdf.addPage([550,200]).drawImage(img,{x:0,y:0,width:550,height:200});
      const file=new File([await savePdf(pdf)],'scan.pdf',{type:'application/pdf'});
      const opts={lang:'kor+eng',dpi:200,out:'both',skipText:true};
      const progress=()=>{};
      if(real){
        const out=await ocr.run({files:[file],opts:{...opts,pages:'1'},progress});
        const doc=await openDoc(out[0].bytes);
        try {
          check(doc.numPages===4,'unselected pages lost');
          for(const text of [out[1].text,await pageText(doc,1)])
            check(/2026/.test(text) && /한글/.test(text),'real OCR text '+text);
          check(!await pageText(doc,2),'unselected page changed');
        } finally { await doc.destroy(); }
      }
      let loads=0,mode='pass';
      const state=window.ocrState={started:0,stopped:0,renders:[],release:null};
      lib.tesseract=async()=>{
        loads++;
        return {async createWorker(){
          state.started++;
          return {
            async recognize(canvas){
              state.renders.push(canvas);
              if(mode==='fail')throw Error('recognition error');
              if(mode==='hold')await new Promise(resolve=>{state.release=resolve;});
              return {data:{text:'page '+state.renders.length}};
            },
            async terminate(){state.stopped++;}
          };
        }};
      };
      const textPDF=await newPdf();
      textPDF.addPage().drawText('This page has a searchable text layer already.');
      const input=new File([await savePdf(textPDF)],'text.pdf');
      const [txt]=await ocr.run({files:[input],opts:{...opts,out:'txt'},progress});
      check(!loads && txt.text.includes('already'),'unneeded OCR engine');
      const result=await ocr.run({files:[file],opts:{...opts,out:'txt'},progress});
      check(state.started===1 && state.stopped===1 && state.renders.length===4,'one mobile worker');
      check(/page 1.*page 2.*page 3.*page 4/s.test(result[0].text),'order');
      // The line of the app that made a scan is longer than a page number.
      const marked=await newPdf();
      const page=marked.addPage([550,200]);
      page.drawImage(await marked.embedPng(await png.arrayBuffer()),{x:0,y:0,width:550,height:200});
      page.drawText('Made with a scanner application',{x:400,y:6,size:6});
      const [read]=await ocr.run({files:[new File([await savePdf(marked)],'marked.pdf')],opts:{...opts,out:'txt'},progress});
      check(state.renders.length===5 && read.text.includes('page 5'),'a scan with the mark of an app');
      mode='fail';
      for(const [tool,source] of [[ocr,file],[images,png]]){
        let failed=false;
        try { await tool.run({files:[source],opts,progress}); }
        catch(e){failed=e.message==='recognition error';}
        check(failed && state.started===state.stopped,'cleanup on error');
        check(state.renders.every(canvas=>!canvas.width && !canvas.height),'leaked canvas');
      }
      state.renders=[];
      mode='hold';
      PS.go('ocr',[file]);
    },process.argv.includes('--real'));
    await p.click('.work-run .btn-primary');
    await p.waitForFunction(()=>!!window.ocrState.release);
    await p.click('.stop-task');
    await p.evaluate(()=>window.ocrState.release());
    await p.waitForSelector('.work-run .btn-primary');
    assert.equal(await p.locator('.result-item').count(),0);
    assert.ok(await p.evaluate(()=>{
      const s=window.ocrState;
      return s.started===s.stopped && s.renders.length===1 && !s.renders[0].width;
    }));
    assert.deepEqual(errors,[]);
    console.log('OCR skip, sequential mobile, error cleanup and stop passed',process.argv.includes('--real')?'with real Korean + English sample':'');
  } finally {await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
