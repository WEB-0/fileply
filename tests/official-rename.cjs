const { chromium } = require('playwright-core');
const { readFile } = require('node:fs/promises');
const assert = require('node:assert/strict');
const JSZip = require('jszip');

const base = process.argv[2] || 'http://127.0.0.1:4173/';
const standalone = base.startsWith('file:');
const files = [
  '(예시기관-21 (정보) 가상부서) 안내(수정안).hox',
  '가상부서_수업(STEAM)_안내 [예시기관-22 (본문)].pdf',
  '신청서(서식) (예시기관-23 (붙임 2)).xlsx',
  '예시기관_안내(수정안) (가상부서-24 (문서정보)).hox',
  '안내(수정안).hox',
  '(예시기관-25 (첨부) 가상부서) AUX.hwp',
].map((name, i) => ({
  name, mimeType: 'application/octet-stream', buffer: Buffer.from([i, 0, 255, 133]),
}));

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 1280, height: 880 } });
    page.setDefaultTimeout(7000);
    const errors = [], outbound = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route(/^https?:/, route => {
      const req = route.request();
      if (!standalone && req.method() === 'GET' && req.url().startsWith(base)) return route.continue();
      // Block the workspace font stylesheet too, so both tools run without a CDN.
      if (standalone || req.method() !== 'GET' || req.resourceType() !== 'stylesheet' ||
          !/^https:\/\/cdn\.jsdelivr\.net\/npm\/pretendard@[\d.]+\/dist\/web\/variable\/pretendardvariable-dynamic-subset\.min\.css$/.test(req.url()))
        outbound.push(req.method() + ' ' + req.url());
      return route.abort();
    });
    const capture = async label => {
      const dir = process.env.RENAME_SHOTS;
      if (dir) await page.screenshot({ path: dir + '/official-' + label + '.png', fullPage: true });
    };
    const download = async button => {
      const [result] = await Promise.all([page.waitForEvent('download'), button.click()]);
      return { name: result.suggestedFilename(), bytes: await readFile(await result.path()) };
    };
    await page.goto(standalone ? base : base + '?lang=ko#/official-rename');
    const tool = page.locator('.of-view');
    const picker = tool.locator('input[type=file]');
    const front = tool.getByRole('checkbox', { name: '앞부분 지우기' });
    const back = tool.getByRole('checkbox', { name: '뒷부분 지우기' });
    const keep = tool.getByLabel('본문·첨부 표시');
    const save = tool.locator('.rn-save');
    const clear = tool.getByRole('button', { name: '목록 비우기' });
    const preview = () => tool.locator('.rn-entry bdi').allTextContents();
    await tool.waitFor();
    assert.ok(await save.isHidden());
    assert.ok((await tool.locator('.rn-table').innerText()).includes('여의도중-123'));
    assert.deepEqual(await preview(), ['연수 신청서(서식).xlsx', '융합교육(STEAM) 연수 안내.pdf',
      '동아리 운영 계획(수정안).hwp', '연수 신청 접수 안내.hox']);
    await capture('empty');

    await picker.setInputFiles([files[0]]);
    const copy = await download(tool.getByRole('button', { name: '파일로 저장' }));
    assert.equal(copy.name, '안내(수정안).hox');
    assert.deepEqual(copy.bytes, files[0].buffer);

    // The existing unchanged filename takes priority over both renamed copies.
    await picker.setInputFiles(files.slice(1));
    const expected = ['안내(수정안) (2).hox', '수업(STEAM)_안내.pdf', '신청서(서식).xlsx',
      '안내(수정안) (3).hox', '안내(수정안).hox', '_AUX.hwp'];
    assert.deepEqual(await preview(), expected);
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 880 });
      assert.ok(await tool.evaluate(el => document.documentElement.scrollWidth <= innerWidth &&
        el.scrollWidth <= el.clientWidth + 1), 'overflow at ' + width);
      if (width === 320 || width === 1280) await capture('preview-' + width);
    }
    for (const [choice, names] of [
      ['본문·첨부·정보 모두 남기기', ['(정보) 안내(수정안).hox', '수업(STEAM)_안내 (본문).pdf', '신청서(서식) (붙임 2).xlsx']],
      ['붙임·첨부만 남기기', ['안내(수정안) (2).hox', '수업(STEAM)_안내.pdf', '신청서(서식) (붙임 2).xlsx']],
      ['번호까지 남기고 본문 표시만 지우기', ['(예시기관-21) 안내(수정안).hox', '수업(STEAM)_안내 (예시기관-22).pdf', '신청서(서식) (예시기관-23 (붙임 2)).xlsx']],
    ]) {
      await keep.selectOption({ label: choice });
      assert.deepEqual((await preview()).slice(0, 3), names);
    }
    await keep.selectOption({ label: '모두 지우기' });
    await front.uncheck();
    assert.deepEqual((await preview()).slice(0, 2), [files[0].name, '가상부서_수업(STEAM)_안내.pdf']);
    await back.uncheck();
    assert.ok(await save.isDisabled());
    assert.ok(await keep.isDisabled());
    await front.check();
    assert.equal((await preview())[1], '수업(STEAM)_안내 [예시기관-22 (본문)].pdf');
    await back.check();
    assert.deepEqual(await preview(), expected);

    const archive = await download(save);
    assert.match(archive.name, /\.zip$/);
    const zip = await JSZip.loadAsync(archive.bytes, { checkCRC32: true });
    assert.deepEqual(Object.keys(zip.files), expected);
    for (const [i, name] of expected.entries()) {
      assert.deepEqual(await zip.file(name).async('nodebuffer'), files[i].buffer);
    }
    await tool.locator('.rn-entry .icon-btn').last().click();
    assert.deepEqual(await preview(), expected.slice(0, -1));
    await clear.click();
    await picker.setInputFiles([files[4]]);
    assert.ok(await save.isDisabled());
    await clear.click();
    await picker.setInputFiles([{ ...files[0], name: '(예시기관-1 (첨부)) ' + '한'.repeat(85) + '.hox' }]);
    assert.ok(await save.isDisabled());
    assert.ok(await tool.locator('.rn-warn').isVisible());

    if (!standalone) {
      await page.goto(base + '?lang=ko');
      const home = page.locator('#home-files');
      const accept = await home.getAttribute('accept');
      assert.ok(!accept || accept.split(',').includes('.hox'));
      await home.setInputFiles(files.slice(0, 2));
      const first = page.locator('.start-grid [data-tool]').first();
      assert.equal(await first.getAttribute('data-tool'), 'official-rename');
      await first.click();
      await tool.locator('.rn-entry .icon-btn').first().waitFor();
      assert.deepEqual(await preview(), ['안내(수정안).hox', '수업(STEAM)_안내.pdf']);
      await page.reload();
      await tool.waitFor();
      assert.ok(await save.isHidden());
      await page.goto(base + '?lang=ko');
      await home.setInputFiles([files[0], files[4]]);
      assert.notEqual(await first.getAttribute('data-tool'), 'official-rename');
      await page.locator('.start-grid [data-tool=official-rename]').click();
      await tool.locator('.rn-entry .icon-btn').first().waitFor();
      assert.deepEqual(await preview(), ['안내(수정안) (2).hox', '안내(수정안).hox']);
      assert.match(await tool.locator('.of-notice').textContent(), /변경 없는 파일도/);
    }
    assert.deepEqual(outbound, []);
    assert.deepEqual(errors, []);
    console.log('Official rename passed', standalone ? 'offline HTML' : 'Fileply');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
