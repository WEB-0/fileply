// The page for videos, archives, drawings, Word documents and files of several kinds.
// Run with Chrome and playwright-core: node tests/desk-files.cjs http://localhost:4173/
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');

// What the tasks are called, the colour of the page and the letters on the sheet
const kinds = {
  'a.mp4': ['영상 작업', 'media', 'MP4'], 'a.mp3': ['소리 작업', 'media', 'MP3'], 'a.zip': ['압축 파일 작업', 'other', 'ZIP'],
  'a.docx': ['문서 작업', 'hangul', 'DOCX'], 'a.dxf': ['도면 작업', 'cad', 'DXF'], 'a.stl': ['3D 작업', 'cad', 'STL'],
  'a.epub': ['전자책 작업', 'other', 'EPUB'], 'a.ttf': ['글꼴 작업', 'other', 'TTF'], 'a.apk': ['앱 작업', 'other', 'APK'],
  'a.unheard': ['추천 작업', 'other', 'UNHEA'], README: ['추천 작업', 'other', ''],
};

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const url = process.argv[2] || 'http://localhost:4173/';
  const errors = [];
  const file = name => ({ name, mimeType: '', buffer: Buffer.alloc(1500, 7) });
  async function open(options = {}, query = '?lang=ko') {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
    const p = await context.newPage();
    p.setDefaultTimeout(20000);
    p.on('pageerror', error => errors.push(error.message));
    await p.goto(url + query);
    await p.locator('.hero-cta').waitFor();
    p.choose = async (...names) => {
      await p.locator('#home-files').setInputFiles(names.map(file));
      await p.locator('.desk h1').waitFor();
    };
    p.clear = async () => {
      await p.locator('.desk-acts button').last().click();
      await p.locator('.hero-cta').waitFor();
    };
    return p;
  }
  const look = p => p.evaluate(() => {
    const page = document.querySelector('.start-work');
    return [page.querySelector('.desk-main h2').textContent, page.dataset.tone, page.querySelector('.desk-stand .file-sheet').textContent];
  });

  async function everyKind() {
    const p = await open();
    for (const [name, facts] of Object.entries(kinds)) {
      await p.choose(name);
      assert.deepEqual(await look(p), facts);
      assert.equal(await p.locator('.desk h1').innerText(), name);
      assert.equal(await p.evaluate(() => document.activeElement.tagName), 'H1');
      // Installed apps count these.
      assert.equal(await p.locator('.start-row').count(), 1);
      await p.clear();
    }
  }

  async function oneVideo() {
    const p = await open();
    await p.choose('체육대회.mp4');
    const tiles = p.locator('.start-grid button');
    const first = await tiles.first().boundingBox(), second = await tiles.nth(1).boundingBox();
    assert.ok(first.width > second.width * 1.9, 'The first task is as wide as two others');
    const all = await tiles.count();
    await p.locator('.choice-tabs button').nth(1).click();
    assert.ok(await tiles.count() < all);
    await p.locator('.choice-tabs button').first().click();
    // A search looks through the tasks of this file.
    await p.keyboard.press('/');
    await p.keyboard.type('자막');
    await p.locator('.choice-links [href="#/subtitles"]').waitFor();
    await p.keyboard.press('Escape');
    await p.locator('.start-grid [data-tool=video-gif]').click();
    await p.waitForFunction(() => location.hash === '#/video-gif');
  }

  async function severalFiles() {
    const p = await open();
    const markup = '<img src=x onerror=document.title="run">.zip';
    await p.choose('오전.mp4', '오후.mov');
    assert.deepEqual((await look(p)).slice(0, 2), ['영상 작업', 'media']);
    await p.choose(markup, '긴 이름'.repeat(30) + '.docx');
    assert.deepEqual((await look(p)).slice(0, 2), ['함께 할 수 있는 작업', 'other']);
    const rows = p.locator('.desk-file');
    assert.deepEqual(await p.locator('.start-row span').allTextContents(), ['오전.mp4', '오후.mov', markup, '긴 이름'.repeat(30) + '.docx']);
    assert.equal(await p.locator('.desk img').count(), 0);
    assert.notEqual(await p.title(), 'run');
    // A long name keeps its end in sight.
    const long = rows.last();
    await long.scrollIntoViewIfNeeded();
    const edges = await long.evaluate(row => {
      const range = document.createRange();
      range.selectNodeContents(row.querySelector('.desk-file-name').lastChild);
      return [range.getBoundingClientRect().right, row.querySelector('.desk-remove').getBoundingClientRect().left];
    });
    assert.ok(edges[0] <= edges[1] + 1, 'The extension stands before the button');
    // Only the two videos
    await p.locator('.desk-scopes button').filter({ hasText: 'MP4' }).click();
    assert.equal((await look(p))[0], '영상 작업');
    await p.locator('.desk-scopes button').first().click();
    await rows.first().locator('.desk-remove').click();
    assert.equal(await rows.count(), 3);
    await p.clear();
    assert.equal(await p.locator('.start-row').count(), 0);
  }

  async function manyFiles() {
    const p = await open();
    await p.evaluate(() => {
      const data = new DataTransfer();
      for (let i = 1; i <= 1000; i++) data.items.add(new File(['x'], `자료 ${i}.${['docx', 'mp4', 'zip', 'dxf'][i % 4]}`));
      const input = document.querySelector('#home-files');
      input.files = data.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const rows = p.locator('.desk-file');
    await rows.nth(999).waitFor({ state: 'attached' });
    await rows.nth(999).scrollIntoViewIfNeeded();
    await rows.nth(999).locator('.desk-remove').click();
    assert.equal(await rows.count(), 999);
    assert.equal(await rows.nth(998).locator('.desk-file-name').textContent(), '자료 999.dxf');
  }

  async function phoneAndLanguages() {
    const words = { en: 'Video tasks', ja: '動画の操作', 'zh-cn': '视频操作', 'zh-tw': '影片操作' };
    await Promise.all(Object.entries(words).map(async ([lang, heading]) => {
      const p = await open({ viewport: { width: 320, height: 700 } }, '?lang=' + lang);
      await p.choose('holiday.mp4');
      assert.equal((await look(p))[0], heading);
      assert.doesNotMatch(await p.locator('.desk').innerText(), /[가-힣]/);
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
      for (const button of await p.locator('.desk-acts button').all()) assert.ok((await button.boundingBox()).height > 37);
    }));
  }

  try {
    await Promise.all([everyKind(), oneVideo(), severalFiles(), manyFiles(), phoneAndLanguages()]);
    assert.deepEqual(errors, []);
    console.log('The page for other files names its tasks, colours and sheets, and keeps long lists and names readable.');
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
  await browser.close();
})();
