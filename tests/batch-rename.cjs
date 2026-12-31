const { chromium } = require('playwright-core');
const { readFile } = require('node:fs/promises');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
const standalone = base.startsWith('file:');
const names = [
  '기관_연수 안내 (가상학교-185 (본문)).hwp',
  '교육지원청 행정과_학교 생활(수정안) (여의도중-43 (붙임 1)).xlsx',
  '일반 문서.pdf',
  '별도기관_연수 안내 (다른학교-4 (본문)).hwp',
];
const files = names.map((name, index) => ({
  name, mimeType: 'application/octet-stream', buffer: Buffer.from([index, 0, 255, 101]),
}));

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 1280, height: 880 } });
    const errors = [], outbound = [];
    p.setDefaultTimeout(7000);
    p.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
    await p.route(/^https?:/, route => {
      const req = route.request();
      if (!standalone && req.method() === 'GET' && req.url().startsWith(base)) return route.continue();
      if (standalone || req.method() !== 'GET' || req.resourceType() !== 'stylesheet' ||
          !/^https:\/\/cdn\.jsdelivr\.net\/npm\/pretendard@[\d.]+\/dist\/web\/variable\/pretendardvariable-dynamic-subset\.min\.css$/.test(req.url()))
        outbound.push(req.method() + ' ' + req.url());
      return route.abort();
    });
    const shots = process.env.RENAME_SHOTS;
    const capture = async label => {
      if (shots) await p.screenshot({ path: shots + '/' + label + '.png', fullPage: true });
    };
    await p.goto(standalone ? base : base + '?lang=ko#/batch-rename');
    const preview = () => p.locator('.rn-entry bdi').allTextContents();
    const fit = async () => {
      for (const width of [320, 390, 768, 1280]) {
        await p.setViewportSize({width, height:880});
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
          document.querySelector('.rn').scrollWidth <= document.querySelector('.rn').clientWidth + 1), 'overflow at '+width);
      }
    };
    const picker = p.locator('.rn input[type=file]');
    await picker.waitFor({state:'attached'});
    await capture('empty');
    assert.equal(await p.locator('.rn-mode[aria-pressed=true]').innerText(),'공문 자동 정리');
    await picker.setInputFiles(files);
    const expected = ['연수 안내.hwp','학교 생활(수정안) (붙임 1).xlsx','일반 문서.pdf','연수 안내 (2).hwp'];
    assert.deepEqual(await preview(), expected);
    await fit();
    await capture('official');
    await p.getByLabel('붙임 번호 유지').uncheck();
    assert.equal((await preview())[1], '학교 생활(수정안).xlsx');
    await p.getByLabel('붙임 번호 유지').check();
    const [download] = await Promise.all([p.waitForEvent('download'),p.locator('.rn-save').click()]);
    assert.match(download.suggestedFilename(), /\.zip$/);
    const bytes = await readFile(await download.path());
    const JSZip = require('jszip');
    const zip = await JSZip.loadAsync(bytes, {checkCRC32:true});
    assert.deepEqual(Object.keys(zip.files),expected);
    for(const [i,name] of expected.entries()) assert.deepEqual(await zip.file(name).async('nodebuffer'),files[i].buffer);

    await p.getByRole('button',{name:'범위 선택',exact:true}).click();
    const sample = p.locator('.rn-example-name');
    assert.ok(await p.locator('.rn-save').isDisabled());
    // Use real mouse events, including Korean text with a space in the middle.
    await sample.scrollIntoViewIfNeeded();
    const {a,b,y} = await sample.evaluate(el=>{
      const rect=el.getBoundingClientRect(), style=getComputedStyle(el);
      const x=rect.x+parseFloat(style.paddingLeft)+parseFloat(style.borderLeftWidth);
      const ctx=document.createElement('canvas').getContext('2d');
      ctx.font=style.fontWeight+' '+style.fontSize+' '+style.fontFamily;
      ctx.letterSpacing=style.letterSpacing;
      return {a:x+ctx.measureText('기관_').width, b:x+ctx.measureText('기관_연수 안내').width,
        y:rect.y+parseFloat(style.paddingTop)+parseFloat(style.lineHeight)/2};
    });
    await p.mouse.move(a,y);
    await p.mouse.down();
    await p.mouse.move(b,y,{steps:10});
    await p.mouse.up();
    await p.locator('.rn-inferred strong').waitFor();
    assert.deepEqual(await preview(),['연수 안내.hwp','학교 생활(수정안).xlsx','일반 문서.pdf','연수 안내 (2).hwp']);
    await capture('range');
    await fit();
    await p.getByLabel('대표 파일',{exact:true}).selectOption('1');
    assert.ok(await p.locator('.rn-save').isDisabled());
    await sample.focus();
    await sample.press('Control+Home');
    for(let i=0;i<'교육지원청 행정과_'.length;i++) await sample.press('Shift+ArrowRight');
    await p.getByLabel('선택한 부분',{exact:true}).selectOption('remove');
    assert.equal((await preview())[0], '연수 안내 (가상학교-185 (본문)).hwp');
    await p.getByRole('button',{name:'직접 설정',exact:true}).click();
    await p.getByLabel('앞부분 기준값').fill('_');
    await p.getByLabel('뒷부분 기준값').fill('(');
    await p.getByLabel('찾을 글자').fill('연수');
    await p.getByLabel('바꿀 글자').fill('수업');
    assert.deepEqual(await preview(),['수업 안내.hwp','학교 생활(수정안).xlsx','일반 문서.pdf','수업 안내 (2).hwp']);
    await fit();
    await p.setViewportSize({width:320,height:880});
    await capture('manual');
    await p.setViewportSize({width:1280,height:880});
    await p.locator('.rn-entry .icon-btn').first().click();
    assert.equal((await preview()).length,3);
    await p.locator('.rn-title button').click();
    assert.equal((await preview()).length,0);
    if (!standalone) {
      await p.goto(base+'?lang=ko');
      await p.locator('#home-files').setInputFiles([files[0],files[1]]);
      // A Hangul file with a spreadsheet is offered the mail merge first. The names still bring this tool.
      assert.equal(await p.locator('.start-grid [data-tool=official-rename]').count(), 1);
      await p.locator('.start-grid [data-tool=batch-rename]').click();
      await p.locator('.rn-entry bdi').first().waitFor();
      assert.deepEqual(await preview(),expected.slice(0,2));
      await p.reload();
      await picker.waitFor({state:'attached'});
      assert.deepEqual(await preview(),[]);
    }
    assert.deepEqual(outbound, []);
    assert.deepEqual(errors, []);
    console.log('Batch rename passed', standalone ? 'offline HTML' : 'Fileply');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1});
