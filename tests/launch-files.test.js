import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { makeShelf } from '../js/core/shelf.js';
import { acceptsSelection, kindOf } from '../js/core/file-actions.js';
import { listenForLaunchFiles } from '../js/launch-files.js';

test('Open with Fileply registers supported formats together and starts a new window for each batch', async () => {
  const manifest = JSON.parse(await readFile(new URL('../manifest.webmanifest', import.meta.url), 'utf8'));
  assert.equal(manifest.launch_handler.client_mode, 'navigate-new');
  assert.equal(manifest.file_handlers.length, 1);
  const [handler] = manifest.file_handlers;
  assert.equal(handler.action, manifest.start_url);
  assert.equal(handler.launch_type, 'single-client');
  const extensions = Object.values(handler.accept).flat();
  for (const ext of ['.pdf','.hwp','.hwpx','.hox','.odt','.docx','.xlsx','.pptx','.jpg','.png','.mp4','.mkv','.3mf','.stl','.glb','.fbx','.zip']) {
    assert.ok(extensions.includes(ext), ext);
  }
  for (const ext of extensions) {
    assert.match(ext, /^\.[a-z0-9]+$/);
    const file = { name: 'Document' + ext };
    if (['.hox', '.odt'].includes(ext)) {
      assert.ok(acceptsSelection('official-rename', [file]));
      assert.ok(acceptsSelection('batch-rename', [file]));
      assert.equal(kindOf(file), '');
    } else assert.ok(kindOf(file), ext);
  }
});

test('Standalone desktop downloads match published checksums and supported Explorer file types', async () => {
  const read = (file, encoding) => readFile(new URL('../' + file, import.meta.url), encoding);
  const manifest = JSON.parse(await read('manifest.webmanifest','utf8'));
  for (const name of ['Fileply.exe','Fileply.dmg']) {
    const file = await read('downloads/' + name);
    const sum = await read('downloads/' + name + '.sha256','utf8');
    assert.equal(sum.trim(), createHash('sha256').update(file).digest('hex') + '  ' + name);
    if (name.endsWith('.dmg')) {
      assert.equal(file.subarray(-512,-508).toString(), 'koly');
      continue;
    }
    assert.equal(file.subarray(0,2).toString(), 'MZ');
    const src = await read('desktop/windows/Browser.cs','utf8');
    const types = src.match(/const string Extensions = "([^"]+)"/)[1];
    // The signed 231 download still registers the published manifest list.
    // Check the candidate separately in windows-workspace.cjs until it ships.
    const build = (await read('app-updates/v1/windows.txt', 'utf8')).split('\n')[2].trim();
    const published = Object.values(manifest.file_handlers[0].accept).flat();
    assert.ok(published.every(ext => types.split(' ').includes(ext)));
    const expected = build === '231' ? published.join(' ') : types;
    assert.ok(file.includes(Buffer.from(expected, 'utf16le')));
    assert.ok(!file.includes(Buffer.from('--app-id=', 'utf16le')));
    for (const item of ['Fileply.Site.zip','Microsoft.Web.WebView2.WinForms.dll',
      'Microsoft.Web.WebView2.Core.dll','Fileply.Loader.x64.dll','Fileply.Loader.arm64.dll','Fileply.Loader.x86.dll']) {
      assert.ok(file.includes(Buffer.from(item)), item);
    }
    for (const name of ['LICENSE.txt','NOTICE.txt']) {
      assert.ok(file.includes(await read('desktop/windows/webview2/'+name)));
    }
  }
});

function fixture(locale = 'ko') {
  const shelf = makeShelf(), opened = [], notices = [];
  let consume;
  const state = { idle: true, opened, shelf, notices };
  listenForLaunchFiles({ setConsumer(fn) { consume = fn; } }, {
    shelf, locale,
    canOpen: () => state.idle,
    openSelection: () => opened.push(shelf.selection),
    notify: (message, type) => notices.push({ message, type }),
  });
  return { state, launch: (...files) => consume({ files }) };
}
const handle = file => ({ kind: 'file', getFile: async () => file });

test('large launches cap simultaneous reads and never publish a partial selection', async () => {
  const { state, launch } = fixture();
  let active = 0, peak = 0, total = 0;
  const entries = Array.from({length:129}, (_, i) => ({
    kind:'file',
    async getFile() {
      peak = Math.max(peak, ++active);
      total++;
      await new Promise(resolve => setTimeout(resolve, i%5));
      active--;
      return new File([String(i)], '파일' + i + '.txt');
    }
  }));
  const bad = entries.slice();
  bad[16] = handle(null);
  await launch(...bad);
  assert.equal(state.shelf.size, 0);
  assert.ok(total < entries.length);
  await launch(...entries);
  assert.ok(peak <= 8 && peak > 1);
  assert.deepEqual(state.shelf.selection.map(f=>f.name),entries.map((_,i)=>'파일' + i + '.txt'));
});

test('no-op without file handling support or for an ordinary app launch', () => {
  listenForLaunchFiles(undefined, {});
  listenForLaunchFiles({}, {});
  const { state, launch } = fixture();
  launch();
  assert.equal(state.shelf.size, 0);
  assert.deepEqual(state.notices, []);
});

test('slow reads keep order, duplicate names and batch boundaries', async () => {
  const { state, launch } = fixture();
  const first = new File(['1'], '동일한 이름.pdf'), second = new File(['2'], '동일한 이름.pdf');
  const third = new File(['3'], 'another.hwpx');
  const changes = [];
  state.shelf.subscribe(() => changes.push(state.shelf.selection.length));
  let release;
  const stalled = new Promise(resolve => { release = resolve; });
  const initial = launch({ kind:'file', getFile:() => stalled }, handle(second));
  const later = launch(handle(third));
  await Promise.resolve();
  assert.equal(state.shelf.size, 0);
  release(first);
  await Promise.all([initial, later]);
  assert.deepEqual(changes, [2, 2]);
  assert.equal(state.opened.length, 1);
  assert.deepEqual(state.shelf.rows.map(r => r.selected), [true, true, false]);
  assert.equal(state.opened[0][0], first);
  assert.equal(state.opened[0][1], second);
  assert.equal(state.shelf.rows[2].file, third);
  assert.match(state.notices[0].message, /작업 파일/);
});

test('an edit begun while reading files stays active', async () => {
  const { state, launch } = fixture('en');
  await launch({ kind:'file', async getFile() {
    state.idle = false;
    return new File(['photo'], 'one.jpg');
  } });
  assert.equal(state.opened.length, 0);
  assert.equal(state.shelf.size, 1);
  assert.deepEqual(state.shelf.selection, []);
  assert.match(state.notices[0].message, /Work files/);
});

test('a denied or invalid entry rejects the entire batch without blocking later launches', async () => {
  const { state, launch } = fixture('ja');
  const good = handle(new File(['1'], 'ok.pdf'));
  for (const bad of [{ kind:'directory' }, { kind:'file', getFile:() => Promise.reject(Error('private path')) }, handle(null)]) {
    await launch(good, bad);
    assert.equal(state.shelf.size, 0);
    assert.equal(state.notices.at(-1).type, 'warn');
    assert.match(state.notices.at(-1).message, /ファイル/);
    assert.doesNotMatch(state.notices.at(-1).message, /private path/);
  }
  await launch(good);
  assert.equal(state.opened.length, 1);
});
