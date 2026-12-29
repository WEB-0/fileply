// Test the packaged site's WebView2 message contract in Chromium. For the
// actual Explorer and WebView2 check, run Fileply.exe --windows-test on Windows.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const exe = process.argv[3] || path.join(__dirname,'../downloads/Fileply.exe');
const bytes = readFileSync(exe);
const source = readFileSync(path.join(__dirname,'../desktop/windows/Workspace.cs'),'utf8');
const bootstrap = source.match(/const string Bootstrap = @"([\s\S]*?)";/)[1].replace(/""/g,'"');
// A C# verbatim string keeps the checkout's line endings. The published EXE
// and a Windows checkout can use different ones, even on the same revision.
assert.ok(['\n','\r\n'].some(eol =>
  bytes.includes(Buffer.from(bootstrap.replace(/\r?\n/g, eol),'utf16le'))));
const resources = JSON.parse(execFileSync(process.platform==='win32'?'python':'python3',['-c',`
import sys, zipfile, json, base64, io
data = open(sys.argv[1],"rb").read()
pos = data.index(bytes.fromhex('504b0304'))
size = int.from_bytes(data[pos-4:pos], "little")
with zipfile.ZipFile(io.BytesIO(data[pos:pos+size])) as z:
    assert z.testzip() is None
    print(json.dumps({name:base64.b64encode(z.read(name)).decode() for name in z.namelist()}))
`,exe],{maxBuffer:48*1024*1024})); // JSON contains the uncompressed site in base64.
const mime = {js:'application/javascript',html:'text/html',css:'text/css',webmanifest:'application/manifest+json',
  png:'image/png',svg:'image/svg+xml',webp:'image/webp',woff2:'font/woff2',wasm:'application/wasm'};

(async()=>{
  const browser = await chromium.launch({channel:process.argv[2]||'msedge'});
  const errors=[];
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(12500);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*', async route=>{
      const url=new URL(route.request().url());
      const file=url.pathname.slice(1);
      if(url.origin!=='https://fileply.invalid'||!Object.hasOwn(resources,file)){
        errors.push(url.href); return route.abort();
      }
      return route.fulfill({contentType:mime[file.split('.').pop()],body:Buffer.from(resources[file],'base64')});
    });
    await page.addInitScript({content:`
      window.chrome.webview = new EventTarget();
      ${bootstrap}
    `});
    await page.goto('https://fileply.invalid/index.html');
    await page.locator('#home-files').waitFor({state:'attached'});
    assert.equal(await page.locator('#desktop-install').isVisible(),false);
    assert.equal(await page.locator('#install-app').isVisible(),false);
    assert.equal(await page.evaluate(()=>window.fileplyDesktop),true);
    if (process.argv[3]) {
      const native = readFileSync(path.join(__dirname,'../desktop/windows/Browser.cs'),'utf8');
      const types = native.match(/const string Extensions = "([^"]+)"/)[1];
      assert.ok(bytes.includes(Buffer.from(types, 'utf16le')), 'candidate must match the current native extension list');
      const picker = await page.locator('#home-files').getAttribute('accept');
      assert.deepEqual(types.split(' ').sort(), picker.split(',').filter(x => x.startsWith('.')).sort());
      assert.equal(Buffer.from(resources['assets/universal_apk.txt'], 'base64').compare(
        readFileSync(path.join(__dirname, '../scripts/universal_apk.py'))), 0);
      const models = await page.evaluate(async extensions => {
        const { shelf } = await import('./js/core/shelf.js');
        const { acceptFor } = await import('./js/core/file-actions.js');
        const root = await navigator.storage.getDirectory();
        let count = 0;
        for (const ext of extensions) {
          shelf.select([]);
          const name = '테스트 (모음) ' + ext.toUpperCase();
          const handle = await root.getFileHandle(name, { create:true });
          window.chrome.webview.dispatchEvent(Object.assign(new Event('message'), {
            data:{ type:'Fileply.selection', count:1 }, additionalObjects:[handle],
          }));
          for (let i=0; i<200 && !shelf.selection.length; ++i) await new Promise(r=>setTimeout(r,10));
          if (document.querySelector('.start-row span')?.textContent !== name) throw Error('Lost file ' + ext);
          if (acceptFor('model-viewer').split(',').includes(ext)) {
            if (document.querySelector('.start-grid [data-tool]')?.dataset.tool !== 'model-viewer') throw Error(ext);
            count++;
          }
        }
        shelf.select([]);
        return count;
      }, types.split(' '));
      assert.ok(models >= 17);
      console.log('Korean filenames with uppercase extensions passed:', types.split(' ').length, 'including', models, '3D types.');
    }
    // Real FileSystemFileHandles backed by synthetic files in a disposable profile.
    const names = ['그림 둘.png','첫 번째.png'];
    await page.evaluate(async names=>{
      const root=await navigator.storage.getDirectory();
      const files=[];
      for(const [i,name] of names.entries()){
        const handle=await root.getFileHandle(name,{create:true});
        const out=await handle.createWritable();
        await out.write(await (await fetch(i?'assets/icon-192.png':'assets/icon-512.png')).blob());
        await out.close();
        files.push(handle);
      }
      window.deliver = count => window.chrome.webview.dispatchEvent(Object.assign(new Event('message'), {
        data:{type:'Fileply.selection',count},additionalObjects:files
      }));
      window.deliver(3);
    },names);
    await page.locator('.toast.warn').waitFor();
    assert.equal(await page.locator('.start-row').count(),0);
    await page.evaluate(()=>window.deliver(2));
    await page.locator('.start-row').nth(1).waitFor();
    assert.deepEqual(await page.locator('.start-row span').allTextContents(),names);
    const sizes=await page.evaluate(async()=>{
      const {shelf}=await import('./js/core/shelf.js');
      const {default:convert}=await import('./js/tools/image-convert.js');
      const outputs=await convert.run({files:shelf.selection,opts:{format:'jpg',bg:'#fff',quality:90},progress(){}});
      return Promise.all(outputs.map(async item=>[item.blob.type,(await createImageBitmap(item.blob)).width]));
    });
    assert.deepEqual(sizes,[['image/jpeg',512],['image/jpeg',192]]);
    for (const filename of ['model-viewer.js','video-gif.js','image-gif.js','gif-worker.js','gif-encoder.js'])
      assert.ok(Object.hasOwn(resources,'js/studio/'+filename),filename);
    await page.evaluate(()=>{location.hash='/image-gif';});
    await page.locator('.ig input[type=file]').first().waitFor({state:'attached'});
    const result = await page.evaluate(async()=>{
      const {encodeFrames}=await import('./js/studio/gif-export.js');
      const blob=await encodeFrames({width:16,height:16,delays:[25,25],
        signal:new AbortController().signal,draw(ctx,i){
          ctx.fillStyle=i?'red':'blue';
          ctx.fillRect(0,0,16,16);
        }});
      return [blob.type,await blob.slice(0,6).text()];
    });
    assert.deepEqual(result,['image/gif','GIF89a']);
    assert.deepEqual(errors,[]);
    console.log('Packaged workspace, file handoff, offline PNG to JPEG and GIF export passed.');
  } finally { await browser.close(); }
})().catch(e=>{ console.error(e); process.exitCode=1; });
