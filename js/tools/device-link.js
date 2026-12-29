import { t, h, fill, row, panel, hint, btn, field, layout, check, canvasVideo } from './_studio.js';
import { lib } from '../core/libs.js';
import { download, safeName, fmtBytes } from '../core/files.js';
import { scanCanvas } from './qr-read.js';
import { fileToCanvas } from '../core/image.js';
import { confirmBox } from '../core/dom.js';
import { uiText } from '../lang.js';
import { transferLimit, canTransfer } from './_video-size.js';

const sharingNotice = uiText('직접 선택한 상대와만 공유하세요. 신체 노출 콘텐츠 공유는 금지됩니다.');
const noRoute = t(
  '두 기기 사이의 연결 경로를 찾지 못했어요. 같은 네트워크에서 기기 간 연결이 허용되는지 확인하고 A에서 새 코드로 다시 시도하세요.',
  'No connection path was found. Check that both devices are on the same network and can reach each other, then retry with a new code from A.',
);
const retryPairing = t(
  '연결하지 못했어요. 두 기기가 같은 네트워크에 있는지 확인하고 A에서 새 코드로 다시 시도하세요.',
  'Could not connect. Check that both devices are on the same network, then retry with a new code from A.',
);
const pairingTimeout = t(
  '연결 시간이 초과됐어요. 두 기기에서 이 화면을 열어 두고 A에서 새 코드로 다시 시도하세요.',
  'Connection timed out. Keep this screen open on both devices and retry with a new code from A.',
);
const hasCandidate = description => /^a=candidate:\S/m.test(description?.sdp || '');

function confirmVideo(name, size, sending) {
  return confirmBox(sending ? t('큰 영상 보내기', 'Send large video') : t('큰 영상 받기', 'Receive large video'),
    name + ' · ' + fmtBytes(size) + ' — ' +
    t('전송 중 두 기기의 탭을 열어 두세요. 받는 기기의 메모리가 부족하면 탭이 닫힐 수 있습니다.',
      'Keep both tabs open. The receiving tab may close if it runs out of memory.'),
    sending ? t('보내기', 'Send') : t('받기', 'Receive'));
}
async function encode(description) {
  const stream = new Blob([JSON.stringify(description)]).stream().pipeThrough(new CompressionStream('deflate'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  return 'PS1.' + btoa(String.fromCharCode(...bytes));
}
async function decode(code) {
  if (!code.startsWith('PS1.') || code.length > 10000)
    throw Error(t('연결 코드를 확인하세요.', 'Check the pairing code.'));
  const bytes = Uint8Array.from(atob(code.slice(4)), (c) => c.charCodeAt(0));
  const data = JSON.parse(
    await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).text(),
  );
  if (
    !['offer', 'answer'].includes(data.type) ||
    typeof data.sdp !== 'string' ||
    data.sdp.length > 16000 ||
    !data.sdp.includes('m=application ') ||
    /m=(audio|video) /.test(data.sdp)
  )
    throw Error('SDP');
  return data;
}
export async function localCode(pc) {
  await pc.setLocalDescription();
  if (pc.iceGatheringState !== 'complete')
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 3500);
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState === 'complete') {
          clearTimeout(timer);
          resolve();
        }
      };
    });
  return encode(pc.localDescription);
}
async function qr(code) {
  const qr = (await lib.qrcode())(0, 'L');
  qr.addData(code, 'Byte');
  qr.make();
  const n = qr.getModuleCount(),
    canvas = h('canvas', {
      width: (n + 8) * 5,
      height: (n + 8) * 5,
      style: { width: 'min(100%,400px)', margin: 'auto' },
    });
  const g = canvas.getContext('2d');
  g.fillStyle = 'white';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = 'black';
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) if (qr.isDark(r, c)) g.fillRect((c + 4) * 5, (r + 4) * 5, 5, 5);
  return canvas;
}
export default {
  help: [
    t(
      '같은 네트워크의 두 기기에서 이 도구를 여세요. A에서 코드를 만들어 B에 입력하고 B의 응답 코드를 A에 입력하세요.',
      'On the same network create a code on A and enter it on B. Return the response from B to A.',
    ),
    t('연결 후 선택한 파일 또는 직접 입력한 글만 보냅니다.', 'Send selected files or text only after connecting.'),
    sharingNotice,
  ],
  mount(root, ctx) {
    let pc, channel, recv, url, recognition, pending, offer, pairingTimer;
    const state = hint(t('연결 전', 'Disconnected')),
      notice = hint(sharingNotice),
      code = h('textarea', { class: 'inp', rows: 3, readOnly: true }),
      input = h('textarea', { class: 'inp', rows: 3 }),
      qrbox = h('div'),
      messages = h('div', { class: 'form' }),
      sendbox = h('fieldset', {
        disabled: true,
        class: 'form',
        style: { border: 'none', minWidth: 0, padding: 0 },
      }),
      text = h('textarea', { class: 'inp', rows: 3, maxLength: 8000 }),
      file = h('input', { type: 'file', 'aria-label':t('보낼 파일','File to send'), style: { width: '100%' } }),
      view = canvasVideo();
    state.setAttribute('role', 'status');
    const remote = check('상대 기기의 재생 제어 허용', 'Allow peer playback controls');
    view.controls = true;
    view.muted = false;
    view.hidden = true;
    const scan = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
    scan.onchange = async () => {
      try {
        const hits = await scanCanvas(await fileToCanvas(scan.files[0]));
        input.value = hits.find((s) => s.startsWith('PS1.')) || '';
        if (!input.value) throw Error();
      } catch {
        state.textContent = t('코드를 다시 촬영해 주세요.', 'Try a clearer QR image.');
      } finally {
        scan.value = '';
      }
    };
    function close() {
      clearTimeout(pairingTimer);
      recognition?.abort();
      if (channel) {
        channel.onopen = channel.onclose = channel.onmessage = null;
        channel.close();
      }
      if (pc) {
        pc.ondatachannel = pc.onconnectionstatechange = null;
        pc.close();
      }
      pending?.(false);
      pc = channel = recv = offer = null;
      code.value = input.value = '';
      fill(qrbox);
      sendbox.disabled = true;
      state.before(notice);
      remote.input.checked = false;
      state.textContent = t('연결 종료', 'Disconnected');
      create.disabled = false;
      apply.disabled = false;
    }
    function retry(link, message = retryPairing) {
      if (pc !== link) return;
      close();
      state.textContent = message;
    }
    function waitForPeer(link, answerApplied = false) {
      clearTimeout(pairingTimer);
      // One peer with a candidate can still initiate connectivity checks.
      // Without a candidate on either side, neither can start the exchange.
      const local = hasCandidate(link.localDescription);
      if (link.remoteDescription && !local && !hasCandidate(link.remoteDescription)) {
        retry(link, noRoute);
        return false;
      }
      // Leave extra time to manually copy or scan a reply on A.
      if (link.remoteDescription || !local)
        pairingTimer = setTimeout(() => retry(link, pairingTimeout), answerApplied ? 30000 : 120000);
      return true;
    }
    function send(msg) {
      channel.send(JSON.stringify(msg));
    }
    function receive(e) {
      if (typeof e.data !== 'string') {
        if (!recv || recv.offset + e.data.byteLength > recv.size) throw Error();
        if (!e.data.byteLength) throw Error();
        recv.parts.push(e.data);
        if (recv.parts.length === 256) {
          recv.blocks.push(new Blob(recv.parts));
          recv.parts.length = 0;
        }
        recv.offset += e.data.byteLength;
        return;
      }
      const m = JSON.parse(e.data);
      if (m.kind === 'video-reply') {
        pending?.(m.accept === true);
        return;
      }
      if (m.kind === 'file' || m.kind === 'video-offer') {
        const name = safeName(String(m.name).slice(0, 200));
        const large = m.size > transferLimit;
        if (recv || offer || !canTransfer(name, m.size) || large !== (m.kind === 'video-offer')) throw Error();
        const transfer = { name, parts: [], blocks: [], offset: 0, size: m.size };
        if (!large) { recv = transfer; return; }
        // Never buffer a large transfer before the receiving device opts in.
        offer = transfer;
        confirmVideo(name, m.size, false).then(accept => {
          if (offer !== transfer) return;
          offer = null;
          if (accept) recv = transfer;
          send({ kind: 'video-reply', accept });
        }).catch(close);
        return;
      }
      if (m.kind === 'done') {
        if (!recv || recv.offset !== recv.size) throw Error();
        const { parts, blocks, name, size } = recv;
        recv = null;
        const blob = new Blob([...blocks, ...parts]);
        const line = row(btn(name + ' · ' + fmtBytes(size), () => download(blob, name), true));
        if (/\.(mp4|mp3|ogg|webm|wav|mov|m4a)$/i.test(name))
          line.append(
            btn(t('이 화면에서 열기', 'Open in player'), () => {
              if (url) URL.revokeObjectURL(url);
              view.src = url = URL.createObjectURL(blob);
              view.hidden = false;
            }),
          );
        messages.prepend(line);
        return;
      }
      if (m.kind === 'text') {
        const s = String(m.text).slice(0, 8000);
        messages.prepend(
          panel(
            h('p', { style: { whiteSpace: 'pre-wrap' } }, s),
            btn(t('복사', 'Copy'), () => navigator.clipboard.writeText(s)),
          ),
        );
        return;
      }
      if (m.kind === 'player' && remote.input.checked && view.readyState) {
        if (m.key === 'play') {
          if (view.paused) view.play().catch(() => {});
          else view.pause();
        }
        if (m.key === 'mute') view.muted = !view.muted;
        if (m.key === 'left' || m.key === 'right')
          view.currentTime = Math.max(0, view.currentTime + (m.key === 'left' ? -10 : 10));
        if (m.key === 'up' || m.key === 'down')
          view.volume = Math.max(0, Math.min(1, view.volume + (m.key === 'up' ? 0.1 : -0.1)));
      }
    }
    function bind(c) {
      channel = c;
      c.binaryType = 'arraybuffer';
      c.onclose = () => {
        if (channel !== c) return;
        if (sendbox.disabled) retry(pc);
        else close();
      };
      c.onmessage = (e) => {
        try {
          receive(e);
        } catch {
          close();
        }
      };
      c.onopen = () => {
        clearTimeout(pairingTimer);
        state.textContent = t('두 기기가 연결됐습니다.', 'Connected.');
        sendbox.before(notice);
        sendbox.disabled = false;
        code.value = input.value = '';
        fill(qrbox);
        apply.disabled = true;
      };
    }
    function init() {
      const link = new RTCPeerConnection({ iceServers: [] });
      pc = link;
      state.textContent = t('연결 코드를 준비하는 중…', 'Preparing a pairing code…');
      create.disabled = true;
      apply.disabled = true;
      pc.ondatachannel = (e) => bind(e.channel);
      pc.onconnectionstatechange = () => {
        if (link.connectionState === 'failed') retry(link);
      };
      return link;
    }
    async function display(link) {
      const s = await localCode(link);
      if (link !== pc || channel?.readyState === 'open') return;
      if (!waitForPeer(link)) return;
      apply.disabled = !!link.remoteDescription;
      code.value = s;
      state.textContent = t('이 코드를 상대 기기에 입력하세요.', 'Enter this code on the other device.');
      try {
        const canvas = await qr(s);
        if (code.value === s) fill(qrbox, canvas);
      } catch {}
    }
    const create = btn(
      t('A · 연결 코드 만들기', 'A · Create code'),
      async () => {
        const link = init();
        try {
          bind(link.createDataChannel('transfer'));
          await display(link);
        } catch { retry(link); }
      },
      true,
    );
    const apply = btn(
      t('상대 코드 적용', 'Apply peer code'),
      async () => {
        const current = pc, entered = input.value.trim();
        const d = await decode(entered);
        if (current !== pc || apply.disabled || input.value.trim() !== entered) return;
        if ((pc ? 'answer' : 'offer') !== d.type)
          throw Error(t('기기 순서를 확인하세요.', 'Check which device created the code.'));
        const link = pc || init();
        apply.disabled = true;
        try {
          await link.setRemoteDescription(d);
          if (pc !== link || channel?.readyState === 'open') return;
          input.value = '';
          if (d.type === 'offer') await display(link);
          else if (waitForPeer(link, true)) {
            code.value = '';
            fill(qrbox);
            state.textContent = t('상대 기기에 연결하는 중…', 'Connecting to the other device…');
          }
        } catch { retry(link); }
      },
      true,
    );
    const upload = btn(t('파일 보내기', 'Send file'), async () => {
      const f = file.files[0],
        link = channel;
      if (!f || !canTransfer(f.name, f.size)) throw Error(t('영상은 512MB, 그 외 파일은 128MiB까지 보낼 수 있어요.', 'Choose video up to 512 MB or other files up to 128 MiB.'));
      upload.disabled = true;
      try {
        if (f.size > transferLimit) {
          if (!await confirmVideo(f.name, f.size, true) || channel !== link) return;
          state.textContent = t('상대 기기의 확인을 기다립니다.', 'Waiting for the receiving device.');
          send({ kind: 'video-offer', name: f.name, size: f.size });
          const accepted = await new Promise(resolve => {
            const timer = setTimeout(close, 90000);
            pending = ok => { clearTimeout(timer); pending = null; resolve(ok); };
          });
          if (link !== channel) return;
          if (!accepted) { state.textContent = t('전송 취소', 'Transfer declined'); return; }
        } else send({ kind: 'file', name: f.name, size: f.size });
        for (let pos = 0; pos < f.size; pos += 16384) {
          while (link.bufferedAmount > 524288 && link.readyState === 'open')
            await new Promise((r) => setTimeout(r, 20));
          if (link !== channel || link.readyState !== 'open') throw Error('Disconnected');
          link.send(await f.slice(pos, pos + 16384).arrayBuffer());
          state.textContent = Math.round((100 * Math.min(f.size, pos + 16384)) / f.size) + '%';
        }
        send({ kind: 'done' });
      } finally {
        upload.disabled = false;
      }
    });
    const command = (key) => send({ kind: 'player', key });
    const pad = h(
      'button',
      {
        type: 'button',
        class: 'btn',
        style: { width: '100%', height: '100px', touchAction: 'none', whiteSpace: 'normal' },
      },
      t('방향키 또는 밀기 · 탭으로 재생', 'Arrows or swipe · tap to play'),
    );
    let origin;
    pad.onpointerdown = (e) => {
      origin = [e.clientX, e.clientY];
      pad.setPointerCapture(e.pointerId);
    };
    pad.onpointerup = (e) => {
      if (!origin || channel?.readyState !== 'open') return;
      const x = e.clientX - origin[0],
        y = e.clientY - origin[1];
      origin = null;
      command(
        Math.max(Math.abs(x), Math.abs(y)) < 22
          ? 'play'
          : Math.abs(x) > Math.abs(y)
            ? x > 0
              ? 'right'
              : 'left'
            : y > 0
              ? 'down'
              : 'up',
      );
    };
    pad.onkeydown = (e) => {
      const key = {
        ArrowUp: 'up',
        ArrowDown: 'down',
        ArrowRight: 'right',
        ArrowLeft: 'left',
        Enter: 'play',
        ' ': 'play',
        m: 'mute',
      }[e.key];
      if (key) {
        e.preventDefault();
        command(key);
      }
    };
    const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
    const voice = btn(t('기기 내 음성 명령', 'On-device voice control'), async () => {
      const lang = t('ko-KR', 'en-US');
      if ((await Speech.available({ langs: [lang], processLocally: true })) !== 'available')
        throw Error(
          t(
            '브라우저에 이 언어의 로컬 음성 팩이 필요합니다.',
            'Install the local speech pack for this language in your browser.',
          ),
        );
      if (channel?.readyState !== 'open') return;
      recognition = new Speech();
      recognition.processLocally = true;
      recognition.lang = lang;
      recognition.onerror = () => {
        state.textContent = t('음성을 인식하지 못했습니다.', 'Speech unavailable.');
      };
      recognition.onresult = (e) => {
        const s = e.results[0][0].transcript.toLowerCase();
        const key = /음소거|mute/.test(s)
          ? 'mute'
          : /앞으로|forward/.test(s)
            ? 'right'
            : /뒤로|back/.test(s)
              ? 'left'
              : /크게|louder/.test(s)
                ? 'up'
                : /작게|quieter/.test(s)
                  ? 'down'
                  : /재생|정지|play|pause/.test(s)
                    ? 'play'
                    : null;
        if (key && channel?.readyState === 'open') command(key);
      };
      recognition.start();
    });
    const controls = row(
      ...[
        ['left', '−10s'],
        ['play', '▶ / Ⅱ'],
        ['right', '+10s'],
        ['down', 'Vol −'],
        ['up', 'Vol +'],
        ['mute', t('음소거', 'Mute')],
      ].map(([key, label]) => btn(label, () => send({ kind: 'player', key }))),
    );
    fill(
      sendbox,
      file,
      upload,
      field(t('보낼 글', 'Text to send'), text),
      row(
        btn(t('붙여넣기', 'Paste'), async () => {
          text.value = (await navigator.clipboard.readText()).slice(0, 8000);
        }),
        btn(
          t('글 보내기', 'Send text'),
          () => {
            if (text.value) send({ kind: 'text', text: text.value.slice(0, 8000) });
          },
          true,
        ),
      ),
      remote.label,
      controls,
      pad,
      Speech?.available && 'processLocally' in Speech.prototype ? voice : null,
      hint(
        t('리모컨은 이 도구에서 연 수신 영상만 제어합니다.', 'Only controls received media opened in this tool.'),
      ),
    );
    fill(
      root,
      layout(
        panel(
          hint(
            t(
              '같은 네트워크에서 사용하세요. A의 코드를 B가 적용한 후 B의 응답을 A가 적용합니다. 코드는 두 기기 사이에서만 교환하세요.',
              'On one network, apply A’s code on B, then apply B’s reply on A. Keep codes private.',
            ),
          ),
          notice,
          state,
          row(create, btn(t('연결 종료', 'Disconnect'), close)),
          qrbox,
          field(t('내 코드', 'My code'), code),
          btn(t('코드 복사', 'Copy code'), () => navigator.clipboard.writeText(code.value)),
          field(t('상대 코드', 'Peer code'), input),
          row(
            apply,
            scan,
            btn(t('QR 촬영·읽기', 'Read QR image'), () => scan.click()),
          ),
        ),
        panel(
          sendbox,
          hint(
            t(
              '영상은 512MB, 그 외 파일은 128MiB까지. 큰 영상은 두 기기에서 확인하세요. 받은 미디어를 이 창에서 열면 상대가 재생을 제어할 수 있습니다. 제어는 선택 사항입니다.',
              'Video up to 512 MB with confirmation on both devices over 128 MiB. Other files up to 128 MiB. Optionally allow playback controls for received media opened here.',
            ),
          ),
          view,
          messages,
        ),
      ),
    );
    ctx.onCleanup(() => {
      close();
      view.pause();
      if (url) URL.revokeObjectURL(url);
    });
  },
};
