const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const url=process.argv[2] || 'http://127.0.0.1:19743/';
(async()=>{
  const b=await chromium.launch({channel:'chrome'});
  try {
    const p=await b.newPage({viewport:{width:1300,height:900}});
    p.setDefaultTimeout(20000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.goto(url+'?dev&lang=ko');
    await p.waitForFunction(()=>window.PS);
    // Every line is [text before, the number or address to cover, text after].
    await p.evaluate(async()=>{
      const doc=await PS.pdf.newPdf(), font=await doc.embedFont('Helvetica');
      const secret=[], open=[];
      const put=(k,page,x,y,size,before,hide,after='')=>{
        const w=s=>font.widthOfTextAtSize(s,size);
        page.drawText(before+hide+after,{x,y,size,font});
        if(hide) secret.push([k,x+w(before),y,w(hide),size]);
        if(before.trim()) open.push([k,x,y,w(before.trimEnd()),size]);
        if(after.trim()) open.push([k,x+w(before+hide)+w(after)-w(after.trimStart()),y,w(after.trimStart()),size]);
      };
      const lines=[['WWWWW MMMMM ','900101-1234567',' iiiii'],['iiiii lllll ','010-0000-0000',' WWWWW'],['Mail ','reader@example.test',' only'],
        ['Number ','9001011234567',' without a dash'],['Number ','900101 1234567',' with a space'],['Masked ','900101-1******',' number'],['Order ','',' 9788936434267']];
      const one=doc.addPage([420,560]);
      lines.forEach(([a,s,c],i)=>put(1,one,30,520-i*30,i%2?11:15,a,s,c));
      // Rows that start with a digit, then a number that wraps inside its cell.
      for(let i=0;i<3;i++) { const y=290-i*18; put(1,one,30,y,11,(i+1)+'',''); put(1,one,70,y,11,'Name',''); put(1,one,180,y,11,'','90010'+(i+1)+'-1234567'); }
      put(1,one,30,180,11,'','900101-123'); put(1,one,30,166,11,'','4567');
      const two=doc.addPage([420,560]);
      two.setRotation(PDFLib.degrees(90));
      put(2,two,60,300,14,'Turned page ','900101-1234567',' end');
      doc.addPage([420,560]).drawText('Nothing here',{x:40,y:300,size:14});
      window.expected={secret,open};
      PS.go('redact',[new File([await PS.pdf.savePdf(doc)],'numbers.pdf',{type:'application/pdf'})]);
    });
    await p.waitForSelector('.ed-rd-stage canvas');
    for(const name of ['주민등록번호','전화번호','이메일']) {
      const layers=()=>p.locator('.ed-rd').evaluate(el=>el._redact.st.boxes.flat().length);
      const before=await layers();
      await p.locator('.ed-rd-pats .chip',{hasText:name}).click();
      await p.waitForFunction(n=>document.querySelector('.ed-rd')._redact.st.boxes.flat().length>n,before);
      await p.waitForSelector('.ed-rd .cover',{state:'detached'});
    }
    await p.locator('.ed-rd .work-side .btn-primary').click();
    await p.waitForSelector('.result-item');
    const [d]=await Promise.all([p.waitForEvent('download'),p.locator('.result-item .result-buttons button').first().click()]);
    const saved=[...require('node:fs').readFileSync(await d.path())];
    // Look at the pixels of the saved copy, not at the boxes.
    const report=await p.evaluate(async bytes=>{
      const doc=await PS.pdf.openDoc(new Uint8Array(bytes)), out={pages:doc.numPages,light:[],lost:[],text:[]};
      const canvas=[], rotate=[0,0,90,0];
      for(let n=1;n<=doc.numPages;n++) {
        out.text.push((await (await doc.getPage(n)).getTextContent()).items.map(i=>i.str).join('').trim());
        canvas[n]=await PS.pdf.renderPage(doc,n,{dpi:216});
      }
      const share=([k,x,y,w,size],dark)=>{
        const s=canvas[k].width/(rotate[k]?560:420), top=y+size*0.7, h=size*0.68;
        const r=rotate[k]?[y+size*0.02,x,h,w]:[x,560-top,w,h];
        const {data}=canvas[k].getContext('2d').getImageData(...r.map((v,i)=>i<2?Math.ceil(v*s):Math.floor(v*s)));
        let hit=0;
        for(let i=0;i<data.length;i+=4) if((data[i]<70)===dark) hit++;
        return hit/(data.length/4);
      };
      expected.secret.forEach((r,i)=>{ if(share(r,true)<0.995) out.light.push([i,...r]); });
      expected.open.forEach((r,i)=>{ if(share(r,false)<0.5) out.lost.push([i,...r]); });
      return out;
    },saved);
    assert.equal(report.pages,3);
    assert.deepEqual(report.light,[],'a digit or letter is still visible');
    assert.deepEqual(report.lost,[],'other words must stay readable');
    assert.deepEqual(report.text,['','','Nothing here']);
    assert.deepEqual(errors,[]);
    console.log('Numbers and addresses are covered to the last letter in the saved copy.');
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
