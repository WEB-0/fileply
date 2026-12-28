const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const site = process.argv[2] || 'http://127.0.0.1:19743/';
(async () => {
  const b = await chromium.launch({channel:'chrome'});
  try {
    const p = await b.newPage();
    await p.goto(site+'?dev&lang=ko');
    await p.waitForFunction(()=>window.PS);
    const result = await p.evaluate(async () => {
      const {default:tool} = await import('./js/tools/device-link.js');
      const cleanup = [];
      function peer() {
        const root = document.createElement('div');
        tool.mount(root,{onCleanup:f=>cleanup.push(f)});
        const fields = root.querySelectorAll('textarea');
        const click = label=>[...root.querySelectorAll('button')].find(b=>b.textContent.includes(label)).click();
        return {root,fields,click};
      }
      async function until(read) {
        for(let i=0;i<500;i++){
          if(read()) return read();
          await new Promise(r=>setTimeout(r,100));
        }
        throw Error('Timeout '+read);
      }
      const a=peer(), b=peer();
      const checkNotice = area => {
        for (const {root} of [a,b]) {
          const text = root.querySelector(area).textContent;
          if (!text.includes('직접 선택한 상대와만') || !text.includes('신체 노출 콘텐츠 공유는 금지'))
            throw Error('Missing sharing notice in '+area);
        }
      };
      const confirm = async (ok=true) => (await until(()=>document.querySelector(
        ok ? '.modal-foot .btn-primary' : '.modal-foot button:first-child'))).click();
      try {
        checkNotice('.work-main');
        a.click('A ·');
        b.fields[1].value = await until(()=>a.fields[0].value);
        b.click('코드 적용');
        a.fields[1].value = await until(()=>b.fields[0].value);
        a.click('코드 적용');
        await until(()=>[a,b].every(({root})=>!root.querySelector('fieldset').disabled));
        checkNotice('.work-side');
        const d=new DataTransfer();
        const block=new Blob([new Uint8Array(1024*1024)]);
        const f=new File(Array(129).fill(block),'size-test.mp4',{type:'video/mp4'});
        d.items.add(f);
        a.root.querySelector('fieldset input[type=file]').files=d.files;
        a.click('파일 보내기');
        await confirm();
        await confirm(false);
        await until(()=>a.root.textContent.includes('전송 취소'));
        if(b.root.textContent.includes(f.name)) throw Error('declined');
        a.click('파일 보내기');
        await confirm();
        await confirm();
        await until(()=>b.root.textContent.includes(f.name));
        const aborted=PS.run('video-edit',[f]).catch(e=>e.name);
        await confirm(false);
        return [await aborted,b.root.textContent.includes('135.3 MB')];
      } finally { cleanup.forEach(f=>f()); }
    });
    assert.deepEqual(result,['AbortError',true]);
    console.log('129 MiB WebRTC fixture declined, accepted and received. Large export cancelled.');
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
