// A browser that stored a file for offline use asks for it again only under another address. So a file that differs from
// the one on the site needs another number: a script in the import map of index.html, a style sheet where it is linked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 2 ** 28, stdio: ['ignore', 'pipe', 'ignore'] });

/** The number behind the address of a file. Style sheets of single tools are linked by their name alone. */
function numberOf(path, text) {
  const name = path.endsWith('.js') && path.startsWith('js/') ? path : path.split('/').pop();
  return text.match(new RegExp('(?<![\\w-])' + name.replaceAll('.', '\\.') + '\\?v=(\\d+)'))?.[1];
}

test('a file that differs from the one on the site has another number', (t) => {
  let site;
  try { site = git('merge-base', 'HEAD', 'origin/main').trim(); } catch { return t.skip('The published version is not known here.'); }
  const linking = ['index.html', 'about', 'js'];
  const before = git('grep', '-hF', '?v=', site, '--', ...linking), now = git('grep', '-hF', '?v=', '--', ...linking);
  // Workers are loaded without the import map. js/offline-tools.js asks for them again when any number has changed.
  const wrong = git('diff', '--name-only', '--diff-filter=M', site, '--', 'js', 'css', 'about').split('\n')
    .filter((path) => /\.(js|css)$/.test(path) && !path.endsWith('worker.js'))
    .filter((path) => !numberOf(path, now) || numberOf(path, now) === numberOf(path, before));
  assert.deepEqual(wrong, [], 'These files were changed without another number in index.html');
});

test('the numbers in the import map belong to files that exist', () => {
  const { imports } = JSON.parse(readFileSync(new URL('index.html', root), 'utf8').match(/<script type="importmap">([^]*?)<\/script>/)[1]);
  for (const [path, address] of Object.entries(imports)) {
    assert.ok(address.startsWith(path + '?v='), path);
    readFileSync(new URL(path, root));
  }
});
