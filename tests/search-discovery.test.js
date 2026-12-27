import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { SITE } from '../js/registry.js';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const base = 'https://' + read('CNAME').trim() + '/';

test('the public sitemap lists canonical pages with distinct titles and descriptions', () => {
  const robots = read('robots.txt');
  assert.match(robots, /^User-agent: \*\s+Allow: \/$/m);
  assert.ok(robots.split(/\r?\n/).includes('Sitemap: ' + base + 'sitemap.xml'));
  const urls = Array.from(read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g), m => m[1]);
  const paths = ['', 'about/', 'about/ko.html', 'stamp/'];
  assert.deepEqual(urls.sort(), paths.map(path => base + path).sort());
  const titles = new Set();
  const descriptions = new Set();
  for (const path of paths) {
    const html = read(path.endsWith('/') || !path ? path + 'index.html' : path);
    const head = html.split('</head>')[0];
    assert.ok(head.includes('<link rel="canonical" href="' + base + path + '"'), path);
    assert.ok(head.includes('property="og:url" content="' + base + path + '"'), path);
    assert.doesNotMatch(head, /noindex/i);
    const title = head.match(/<title>([^<]+)<\/title>/)?.[1];
    const description = head.match(/name="description" content="([^"]+)"/)?.[1];
    assert.ok(title?.includes(SITE.name) && description, path);
    titles.add(title);
    descriptions.add(description);
  }
  assert.equal(titles.size, paths.length);
  assert.equal(descriptions.size, paths.length);
});

test('home metadata matches the site name and the title after startup', () => {
  const head = read('index.html').split('</head>')[0];
  const data = JSON.parse(head.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(data['@type'], 'WebSite');
  assert.equal(data.name, SITE.name);
  assert.equal(data.url, base);
  assert.ok(head.includes('<title>' + SITE.name + ' — ' + SITE.tagline + '</title>'));
  for (const provider of ['google', 'naver']) {
    assert.ok(head.includes('name="' + provider + '-site-verification"'));
  }
});
