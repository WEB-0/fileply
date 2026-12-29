// Exercise the exact embedded workspace without installing or updating Fileply.
// Usage: node tests/windows-preview.cjs path/to/Fileply.exe msedge
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { readFileSync, appendFileSync } = require('node:fs');
const { createServer } = require('node:http');
const path = require('node:path');
const Zip = require('jszip');

const exe = path.resolve(process.argv[2] || 'desktop/build/preview/Fileply.exe');
const browser = process.argv[3] || 'msedge';
const failures = [];
async function run(name, ...args) {
  console.log('\nTesting ' + name);
  const child = spawn(process.execPath, [path.join(__dirname, name + '.cjs'), ...args], {
    env:{...process.env, FILEPLY_DESKTOP:'1', FILEPLY_CAD:'1'},
    stdio:'inherit', timeout:300000,
  });
  const [code, signal] = await once(child, 'exit');
  const outcome = code === 0 ? 'Passed' : 'Failed (' + (signal || code) + ')';
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, '| ' + name + ' | ' + outcome + ' |\n');
  if (code !== 0) {
    console.error(name + ' ' + outcome);
    failures.push(name);
  }
}

(async () => {
  const bytes = readFileSync(exe);
  const start = bytes.indexOf(Buffer.from('504b0304', 'hex'));
  assert.ok(start > 4);
  const archive = await Zip.loadAsync(bytes.subarray(start, start + bytes.readUInt32LE(start - 4)), {checkCRC32:true});
  const entries = new Map();
  for (const [name, file] of Object.entries(archive.files)) {
    if (!file.dir) entries.set('/' + name, await file.async('nodebuffer'));
  }
  assert.ok(entries.has('/index.html') && entries.has('/js/app.js'));
  // Reference layouts are synthetic test inputs and never ship in the app.
  entries.set('/tests/hwp-samples.js', readFileSync(path.join(__dirname, 'hwp-samples.js')));
  const mime = {js:'application/javascript',mjs:'application/javascript',html:'text/html',css:'text/css',
    svg:'image/svg+xml',png:'image/png',webp:'image/webp',woff2:'font/woff2',wasm:'application/wasm',
    txt:'text/plain',json:'application/json',webmanifest:'application/manifest+json'};
  const server = createServer((req, res) => {
    const file = req.url.split('?')[0];
    const name = file === '/' ? '/index.html' : file;
    if (req.method !== 'GET' || !entries.has(name)) return res.writeHead(404).end();
    res.writeHead(200, {'content-type':mime[path.extname(name).slice(1)] || 'application/octet-stream'});
    res.end(entries.get(name));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const base = 'http://127.0.0.1:' + server.address().port + '/';
    if (process.env.GITHUB_STEP_SUMMARY)
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, '## Embedded workspace tests in ' + browser +
        '\n\n| Test | Result |\n| --- | --- |\n');
    await run('windows-workspace', browser, exe);
    for (const test of ['hwp-quality','hwp-search','hwp-manage','word-roundtrip','report-merge',
      'document-regressions','pdf-operations','zip-names','image-ai','media-regressions',
      'image-gif','video-gif','model-viewer','model-regressions','viewer-tools','ai-viewer',
      'game-viewer','device-link-regressions','conversion']) {
      await run(test, base, browser);
    }
    if (failures.length) throw Error('Failed checks: ' + failures.join(', '));
    console.log('Embedded workspace checks passed.');
  } finally { server.close(); }
})().catch(error => {console.error(error); process.exitCode = 1;});
