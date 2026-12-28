import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const read = name => readFileSync(new URL('../vendor/photo-ai/'+name, import.meta.url));
const digest = data => createHash('sha256').update(data).digest('hex');

test('bundled web engine and photo models match the upstream release bytes', () => {
  for (const [file, hash] of [
    ['ort-wasm-simd-threaded.mjs','30dd851d9c00622940500f71ddd2ff8820c5cb65270816080175b958705385a8'],
    ['ort.wasm.min.mjs','6ef726f355b791129f7ddf3f62e7877a16b9b777abe87004b8ab306e6b9cf265'],
    ['ort-wasm-simd-threaded.wasm','71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4'],
  ]) assert.equal(digest(read(file)),hash,file);
  for (const [file,hash] of [
    ['sr.json','85f36ff88cc504a24af5e0602148bc56a8aa09a58eca8c0da2756f3e8186035e'],
    ['u2netp.json','309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8'],
  ]) {
    const model = JSON.parse(read(file));
    assert.equal(model.sha256,hash);
    assert.equal(digest(Buffer.from(model.base64,'base64')),hash,file);
  }
});
