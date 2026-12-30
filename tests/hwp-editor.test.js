import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';

const root = new URL('../hwp-editor/', import.meta.url);
const list = async folder => (await readdir(new URL(folder, root), { recursive: true, withFileTypes: true }))
  .filter(entry => entry.isFile()).map(entry => entry.name);

test('bundled Hangul editor loads one verified engine', async () => {
  const files = await list('');
  assert.deepEqual(files.filter(name => /\.wasm$|canvaskit|service-?worker|^sw\.js$/i.test(name)), []);
  const scripts = await Promise.all((await list('assets/')).filter(name => name.endsWith('.js'))
    .map(name => readFile(new URL('assets/' + name, root), 'utf8')));
  const engines = new Set(scripts.flatMap(text => text.match(/https:\/\/[^"'`]+\.wasm/g) ?? []));
  assert.deepEqual([...engines], ['https://cdn.jsdelivr.net/npm/@rhwp/core@0.9.3/rhwp_bg.wasm']);
  for (const text of scripts) if (text.includes('rhwp_bg.wasm')) assert.match(text, /sha256-9FQLbV3p\+89HF0\/w\/4DdEE5nGEjB9x7TLdKhDD0i8AM=/);
});

test('bundled editor fonts match their license list', async () => {
  const { fonts } = JSON.parse(await readFile(new URL('fonts/licenses/font-notices.json', root), 'utf8'));
  const licenses = await list('fonts/licenses/');
  for (const name of (await readdir(new URL('fonts/', root))).filter(name => name.endsWith('.woff2'))) {
    const font = fonts.find(entry => entry.file === name);
    assert.ok(font, name);
    assert.equal(createHash('sha256').update(await readFile(new URL('fonts/' + name, root))).digest('hex'), font.sha256, name);
    for (const file of font.licenseFiles) assert.ok(licenses.includes(file), name + ' ' + file);
  }
});
