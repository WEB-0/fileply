import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { makeShelf } from '../js/core/shelf.js';
import { kindOf } from '../js/core/file-actions.js';
import { listenForLaunchFiles } from '../js/launch-files.js';

test('Open with Fileply registers supported formats together and starts a new window for each batch', async () => {
  const manifest = JSON.parse(await readFile(new URL('../manifest.webmanifest', import.meta.url), 'utf8'));
  assert.equal(manifest.launch_handler.client_mode, 'navigate-new');
  assert.equal(manifest.file_handlers.length, 1);
  const [handler] = manifest.file_handlers;
  assert.equal(handler.action, manifest.start_url);
  assert.equal(handler.launch_type, 'single-client');
  const extensions = Object.values(handler.accept).flat();
  for (const ext of ['.pdf','.hwp','.hwpx','.docx','.xlsx','.pptx','.jpg','.png','.mp4','.zip']) {
    assert.ok(extensions.includes(ext), ext);
  }
  for (const ext of extensions) {
    assert.match(ext, /^\.[a-z0-9]+$/);
    assert.ok(kindOf({ name: 'Document' + ext }), ext);
  }
});

test('Windows preview matches the published checksum, app identity and supported file types', async () => {
  const read = (file, encoding) => readFile(new URL('../' + file, import.meta.url), encoding);
  const manifest = JSON.parse(await read('manifest.webmanifest','utf8'));
  const src = await read('desktop/windows/Browser.cs','utf8');
  const exe = await read('downloads/Fileply.exe');
  const doc = await read('desktop/windows/README.md','utf8');
  const hash = data => createHash('sha256').update(data).digest();
  assert.ok(doc.includes(hash(exe).toString('hex')));
  const id = hash(hash('https://fileply.kr/')).toString('hex').slice(0,32)
    .replace(/./g, c => String.fromCharCode(97 + parseInt(c,16)));
  assert.ok(src.includes('Id = "' + id + '"'));
  const types = src.match(/const string Extensions = "([^"]+)"/)[1];
  assert.deepEqual(types.split(' ').sort(), Object.values(manifest.file_handlers[0].accept).flat().sort());
  assert.ok(exe.includes(Buffer.from(id, 'utf16le')));
  assert.ok(exe.includes(Buffer.from(types, 'utf16le')));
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
