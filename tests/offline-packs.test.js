import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bundles } from '../js/offline-tools.js';

const root = new URL('../', import.meta.url).href;
const read = href => readFileSync(new URL(href), 'utf8');

// A module opens only if every file it imports is available as well.
function withImports(files) {
  const all = new Set(files);
  // The loop also visits files added on the way.
  for (const file of all) {
    for (const [, path] of read(file).matchAll(/^\s*(?:import|export)\b(?:[^'"();=]*\bfrom)?\s*['"](\.\.?\/[^'"]+)['"]/gm)) {
      all.add(new URL(path, file).href);
    }
  }
  return [...all];
}

test('tools saved for offline use include every file they import', () => {
  // Everyone gets the page itself and the basic tools listed in js/offline.js.
  const page = withImports([root + 'js/app.js']);
  const basic = [...read(root + 'js/offline.js').matchAll(/^\s+'\.\/([^']+\.js)',$/gm)].map(([, path]) => root + 'js/' + path);
  assert.ok(basic.length > 5);
  for (const { id, urls } of [{ id: 'basic', urls: basic }, ...bundles()]) {
    const saved = new Set([...page, ...basic, ...urls]);
    const missing = withImports(urls.filter(url => url.startsWith(root))).filter(file => !saved.has(file));
    assert.deepEqual(missing.map(file => file.slice(root.length)), [], id);
  }
});

test('the Word pack replaces previously cached EPUB code when upgrading offline tools', () => {
  const { imports } = JSON.parse(read(root + 'index.html').match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
  const word = bundles().find(pack => pack.id === 'word');
  for (const id of ['ebook-create', 'doc-to-pdf']) {
    const path = 'js/tools/' + id + '.js';
    assert.ok(word.urls.includes(root + path));
    assert.ok(imports['./' + path]?.startsWith('./' + path + '?v='));
  }
});
