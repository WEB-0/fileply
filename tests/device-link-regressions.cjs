// Serve the repository on localhost. Requires playwright-core with page.clock.
// node tests/device-link-regressions.cjs http://localhost:4173/ msedge
// Add --require-transfer on a network that permits WebRTC between local peers.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright-core');
const base = new URL(process.argv[2] || 'http://localhost:4173/');
const name = process.argv[3] || (process.platform === 'win32' ? 'msedge' : 'chrome');
let browser;
before(async () => {
  browser = await chromium.launch(path.isAbsolute(name) ? { executablePath:name } : { channel:name });
});
after(async () => browser?.close());

async function pair(t, lang, simulated = false) {
  const page = await browser.newPage({ serviceWorkers:'block' });
  t.after(() => page.close());
  if (simulated) await page.clock.install();
  page.setDefaultTimeout(15000);
  await page.route('**/*', r => new URL(r.request().url()).origin === base.origin ? r.continue() : r.abort());
  await page.goto(new URL('?lang=' + lang, base).href);
  await page.evaluate(async simulated => {
    const { default:tool, localCode } = await import('./js/tools/device-link.js');
    // Model missing candidates and delayed channel events without changing
    // browser settings or relying on a particular network interface.
    if (simulated) {
      window.candidates = [];
      window.peers = [];
      window.RTCPeerConnection = class {
        constructor({ iceServers }) {
          if (iceServers.length) throw Error('Unexpected ICE server');
          this.iceGatheringState = 'complete';
          this.reachable = candidates.shift();
          peers.push(this);
        }
        createDataChannel() {
          return this.channel = { readyState:'connecting', close() { this.readyState = 'closed'; } };
        }
        async setLocalDescription() {
          this.localDescription = {
            type:this.remoteDescription ? 'answer' : 'offer',
            sdp:'m=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n' +
              (this.reachable ? 'a=candidate:1 1 udp 1 192.0.2.1 1234 typ host\r\n' : ''),
          };
        }
        async setRemoteDescription(d) { this.remoteDescription = d; }
        close() { this.closed = true; }
      };
      window.emptyAnswer = async () => {
        const peer = new RTCPeerConnection({ iceServers:[] });
        await peer.setRemoteDescription({ type:'offer' });
        return localCode(peer);
      };
    }
    function mount() {
      const root = document.createElement('div');
      document.body.append(root);
      let cleanup;
      tool.mount(root, { onCleanup:f => { cleanup = f; } });
      const [code, input, text] = root.querySelectorAll('textarea');
      const button = re => [...root.querySelectorAll('button')].find(b => re.test(b.textContent));
      const create = button(/^A ·/), apply = button(/코드 적용|Apply peer/);
      const sendbox = root.querySelector('fieldset');
      return {
        root, code, text, sendbox, button, cleanup,
        start() { create.click(); },
        answer(s) { input.value = s; apply.click(); },
        get status() { return root.querySelector('[role=status]').textContent; },
        get reset() {
          return !create.disabled && !apply.disabled && sendbox.disabled &&
            !code.value && !input.value && !root.querySelector('canvas');
        },
      };
    }
    window.a = mount();
    window.b = mount();
  }, simulated);
  return page;
}

async function exchange(page) {
  await page.evaluate(() => a.start());
  await page.waitForFunction(() => !!a.code.value);
  await page.evaluate(() => b.answer(a.code.value));
  await page.waitForFunction(() => !!b.code.value || /연결 경로|No connection path/.test(b.status));
  if (await page.evaluate(() => !b.code.value)) return false;
  await page.evaluate(() => a.answer(b.code.value));
  return true;
}

async function transfer(page) {
  await page.waitForFunction(() => !a.sendbox.disabled && !b.sendbox.disabled);
  await page.evaluate(() => {
    a.text.value = '시험 전송';
    a.button(/글 보내기|Send text/).click();
    const dt = new DataTransfer();
    const bytes = Uint8Array.from({ length:58000 }, (_, i) => i % 251);
    dt.items.add(new File([bytes], '시험.txt'));
    b.sendbox.querySelector('input[type=file]').files = dt.files;
    b.button(/파일 보내기|Send file/).click();
  });
  await page.waitForFunction(() => b.root.textContent.includes('시험 전송') && a.root.textContent.includes('시험.txt'));
  const [download] = await Promise.all([
    page.waitForEvent('download'), page.evaluate(() => a.button(/시험\.txt/).click()),
  ]);
  const data = await fs.readFile(await download.path());
  assert.equal(data.length, 58000);
  assert.ok(data.every((value, i) => value === i % 251));
}

test('native localhost peers exchange data or explicitly report missing routes', async t => {
  const page = await pair(t, 'ko');
  if (!await exchange(page)) {
    assert.ok(await page.evaluate(() => b.reset));
    assert.match(await page.evaluate(() => b.status), /연결 경로.*다시 시도/);
    assert.ok(!process.argv.includes('--require-transfer'), 'No native WebRTC route on this host');
    t.diagnostic('Browser has no local WebRTC route. Verified recovery only.');
    return;
  }
  await transfer(page);
  t.diagnostic('Native WebRTC text and file received.');
});

test('no candidates on either side clears both failed attempts and allows retry', async t => {
  const page = await pair(t, 'ko', true);
  assert.equal(await exchange(page), false);
  assert.ok(await page.evaluate(() => b.reset && peers[1].closed));
  await page.evaluate(async () => a.answer(await emptyAnswer()));
  await page.waitForFunction(() => a.reset && a.status.includes('연결 경로'));
  assert.ok(await page.evaluate(() => peers[0].closed));
  await page.evaluate(() => a.start());
  await page.waitForFunction(() => !!a.code.value);
  await page.clock.fastForward(121000);
  assert.ok(await page.evaluate(() => a.reset && /시간이 초과.*다시 시도/.test(a.status)));
});

test('a stalled reply times out, a later open channel survives the deadline', async t => {
  const page = await pair(t, 'en', true);
  // A single reachable peer is sufficient to attempt a connection.
  await page.evaluate(() => candidates.push(false, true));
  assert.ok(await exchange(page));
  await page.waitForFunction(() => a.status.startsWith('Connecting'));
  await page.clock.fastForward(31000);
  assert.ok(await page.evaluate(() => a.reset && /timed out.*retry/.test(a.status) && peers[0].closed));
  assert.ok(await page.evaluate(() => !!b.code.value));
  await page.clock.fastForward(90000);
  assert.ok(await page.evaluate(() => b.reset && b.status.includes('retry')));

  await page.evaluate(() => candidates.push(true, false));
  assert.ok(await exchange(page));
  await page.waitForFunction(() => a.status.startsWith('Connecting'));
  await page.evaluate(() => {
    const channel = peers[2].channel;
    channel.readyState = 'open';
    channel.onopen();
    b.cleanup();
  });
  await page.clock.fastForward(121000);
  assert.ok(await page.evaluate(() => !a.sendbox.disabled && a.status === 'Connected.' && !peers[2].closed));
  assert.ok(await page.evaluate(() => b.status === 'Disconnected' && b.reset));
});

test('simulated paired channels preserve text and file chunks beyond the pairing timeout', async t => {
  const page = await pair(t, 'en', true);
  await page.evaluate(() => candidates.push(true, true));
  assert.ok(await exchange(page));
  await page.waitForFunction(() => a.status.startsWith('Connecting'));
  await page.evaluate(() => {
    const { port1, port2 } = new MessageChannel();
    const reply = {};
    peers[1].ondatachannel({ channel:reply });
    for (const [channel, port] of [[peers[0].channel, port1], [reply, port2]]) {
      channel.send = data => port.postMessage(data);
      channel.close = () => port.close();
      channel.readyState = 'open';
      port.onmessage = e => channel.onmessage(e);
      channel.onopen();
    }
  });
  await page.clock.fastForward(121000);
  await transfer(page);
});
