import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bundles } from '../js/offline-tools.js';
import { TOOLS } from '../js/registry.js';

const root = new URL('../', import.meta.url).href;
const read = href => readFileSync(new URL(href), 'utf8');

const now = /^\s*(?:import|export)\b(?:[^'"();=]*\bfrom)?\s*['"](\.\.?\/[^'"]+)['"]/gm, later = /\bimport\(\s*['"](\.\.?\/[^'"]+)['"]\s*\)/g;
// Everyone gets the page itself and the basic tools listed in js/offline.js.
const basic = [...read(root + 'js/offline.js').matchAll(/^\s+'\.\/([^']+\.js)',$/gm)].map(([, path]) => root + 'js/' + path);

// A module opens only if every file it imports is available as well.
function withImports(files) {
  const all = new Set(files);
  // The loop also visits files added on the way.
  for (const file of all) {
    for (const [, path] of read(file).matchAll(now)) {
      all.add(new URL(path, file).href);
    }
  }
  return [...all];
}

test('tools saved for offline use include every file they import', () => {
  const page = withImports([root + 'js/app.js']);
  assert.ok(basic.length > 5);
  for (const { id, urls } of [{ id: 'basic', urls: basic }, ...bundles()]) {
    const saved = new Set([...page, ...basic, ...urls]);
    const missing = withImports(urls.filter(url => url.startsWith(root))).filter(file => !saved.has(file));
    assert.deepEqual(missing.map(file => file.slice(root.length)), [], id);
  }
});

test('what a saved tool loads later is saved with it', () => {
  const page = withImports([root + 'js/app.js']), short = file => file.slice(root.length + 'js/'.length);
  // These belong to another pack, or need the network anyway.
  const elsewhere = {
    basic:['sample.js', 'dev.js', 'tools/share-check.js', 'tools/hwp-to-pdf.js', 'tools/_ocr-languages.js', 'tools/ebook-create.js'],
    pdf:['tools/hwp-to-pdf.js', 'tools/doc-to-pdf.js', 'tools/_hwp-text.js'],
    word:['tools/_pdf-text.js'],
  };
  for (const { id, urls } of [{ id:'basic', urls:[...page, ...basic] }, ...bundles()]) {
    const saved = new Set([...page, ...basic, ...urls]), files = urls.filter(url => url.startsWith(root) && url.endsWith('.js'));
    const missing = files.flatMap(file => [...read(file).matchAll(later)].map(([, path]) => new URL(path, file).href)).filter(file => !saved.has(file));
    assert.deepEqual([...new Set(missing.map(short))].sort(), (elsewhere[id] ?? []).sort(), id);
  }
});

test('a tool that is saved for offline use has the module behind it', () => {
  // Merged tools open one module under several names.
  for (const { id, urls } of bundles()) for (const tool of TOOLS) {
    if (urls.includes(`${root}js/tools/${tool.id}.js`)) assert.ok(urls.includes(`${root}js/tools/${tool.mod ?? tool.id}.js`), `${id}: ${tool.id} opens ${tool.mod}`);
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
