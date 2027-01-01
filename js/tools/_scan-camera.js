import { english, localize, uiText } from '../lang.js';
// 문서 스캔의 카메라 화면 — 한 장씩 찍어 사진 파일로 넘깁니다.
import { h, fill, icon, toast } from '../core/dom.js';
import { ACCEPT, filterAccept, padNum } from '../core/files.js';
import { encode, newCanvas, scaleCanvas } from '../core/image.js';
import { shelf } from '../core/shelf.js';

const shots = new WeakSet();
let taken = 0;
/** 이 화면에서 찍은 사진인지. 고른 사진과 달리 파일 이름이 뜻을 갖지 않습니다. */
export const isShot = file => shots.has(file);
export const today = () => { const d = new Date(); return `${d.getFullYear()}${padNum(d.getMonth() + 1, 12)}${padNum(d.getDate(), 31)}`; };

function camMessage(e) {
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') return uiText('카메라 사용이 허용되지 않았습니다. 주소창의 카메라 표시를 눌러 허용하거나, ‘사진 파일로 넣기’를 써 주세요.');
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return uiText('쓸 수 있는 카메라를 찾지 못했습니다. ‘사진 파일로 넣기’를 써 주세요.');
  if (n === 'NotReadableError' || n === 'AbortError') return uiText('다른 프로그램이 카메라를 쓰고 있어 켤 수 없습니다. 그 프로그램을 닫고 다시 눌러 주세요.');
  return uiText('카메라를 켜지 못했습니다. ‘사진 파일로 넣기’를 써 주세요.');
}

/**
 * 카메라를 켜고, 끝낼 때까지 찍은 사진을 모읍니다. one: 한 장만 찍습니다(다시 찍기).
 * → { el, done: Promise<File[]>, take(files), close() }   take: 카메라 대신 쓸 사진 파일
 */
export function openCamera({ one = false } = {}) {
  const pages = [];                    // [{ file: Promise<File>, thumb }]
  const cam = { stream: null, state: 'off', devices: [], deviceId: null, token: 0, error: '' };
  let finish;
  const done = new Promise(resolve => { finish = resolve; });
  const el = h('div', { class: 'panel vw-cam' });

  const video = h('video', { playsInline: true, muted: true, autoplay: true });
  video.setAttribute('playsinline', '');
  const videoWrap = h('div', { class: 'vw-cam-video' }, video);
  const fileInp = h('input', { type: 'file', accept: 'image/*', multiple: !one, hidden: true, onchange: () => { const fs = [...fileInp.files]; fileInp.value = ''; if (take(fs)) shelf.remember(fs); } });
  fileInp.setAttribute('capture', 'environment');   // 휴대폰에서는 카메라 앱이 바로 열립니다.
  const touch = matchMedia('(pointer:coarse)').matches;
  const button = (label, symbol, onclick, cls = 'btn') => h('button', { class: cls, type: 'button', onclick }, symbol && icon(symbol), label);
  const strip = h('div', { class: 'ix-strip' });
  const shutter = button(touch ? english ? localize('Capture') : '촬영' : uiText('촬영 (Space)'), 'camera', grab, 'btn btn-primary btn-lg');
  shutter.addEventListener('keydown', e => { if (e.repeat) e.preventDefault(); });   // 누르고 있어도 한 장만
  const pick = button(uiText('사진 파일로 넣기'), 'image', () => fileInp.click());
  const leave = button('', null, () => close());

  function stop() {
    cam.token++;
    cam.stream?.getTracks().forEach(t => t.stop());
    cam.stream = video.srcObject = null;
    cam.state = 'off';
  }
  async function close(more = []) {
    stop();
    document.removeEventListener('keydown', onKey);
    finish([...await Promise.all(pages.map(p => p.file)), ...more]);
  }
  function take(files) {
    files = filterAccept(files, ACCEPT.image);
    if (!files.length) { toast(uiText('사진(이미지) 파일만 넣을 수 있습니다.'), 'warn'); return false; }
    close(files);
    return true;
  }

  async function start(deviceId) {
    stop();
    cam.error = '';
    if (!navigator.mediaDevices?.getUserMedia) {
      cam.error = uiText('이 브라우저(또는 주소)에서는 카메라를 바로 쓸 수 없습니다. ‘사진 파일로 넣기’를 써 주세요.');
      return render();
    }
    const my = ++cam.token;
    cam.state = 'starting';
    render();
    try {
      const which = deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } };
      const stream = await navigator.mediaDevices.getUserMedia({ video: { ...which, width: { ideal: 2560 }, height: { ideal: 1440 } }, audio: false });
      if (my !== cam.token) { stream.getTracks().forEach(t => t.stop()); return; }
      cam.stream = stream;
      video.srcObject = stream;
      video.play().catch(() => {});
      cam.deviceId = (stream.getVideoTracks()[0]?.getSettings() || {}).deviceId || deviceId || null;
      try { cam.devices = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput'); } catch { cam.devices = []; }
      if (my !== cam.token) return;
      cam.state = 'on';
    } catch (e) {
      if (my !== cam.token) return;
      console.warn(e);
      cam.state = 'off';
      cam.error = camMessage(e);
    }
    render();
  }
  function switchCamera() {
    const k = cam.devices.findIndex(d => d.deviceId === cam.deviceId);
    start(cam.devices[(k + 1) % cam.devices.length].deviceId);
  }
  function grab() {
    if (cam.state !== 'on' || !video.videoWidth) return toast(uiText('카메라 화면이 아직 준비되지 않았습니다.'), 'warn');
    const c = newCanvas(video.videoWidth, video.videoHeight);
    c.getContext('2d').drawImage(video, 0, 0);
    videoWrap.classList.remove('flash'); void videoWrap.offsetWidth; videoWrap.classList.add('flash');
    const name = uiText`스캔_${today()}_${padNum(++taken, 99)}.jpg`;
    const file = encode(c, 'jpg', 0.95).then(blob => {
      const shot = new File([blob], name, { type: 'image/jpeg' });
      shots.add(shot);
      return shot;
    });
    pages.push({ file, thumb: scaleCanvas(c, c.width * 108 / c.height, 108) });
    if (one) close(); else count();
  }
  // Space·Enter 로 촬영(단추나 입력 칸에 있을 때는 제외)
  function onKey(e) {
    if (cam.state !== 'on' || !videoWrap.isConnected || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key !== ' ' && e.key !== 'Enter') return;
    const t = e.target;
    if (t && (/^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(t.tagName) || t.isContentEditable) || document.querySelector('.modal-back')) return;
    e.preventDefault();
    grab();
  }

  function count() {
    const n = pages.length;
    fill(strip, pages.map((p, i) => h('div', { class: 'ix-th' }, h('span', { class: 'ix-th-b' }, p.thumb),
      h('button', { type: 'button', class: 'ix-th-x', 'aria-label': uiText('이 이미지 빼기'), onclick: () => { pages.splice(i, 1); count(); } }, '×'))));
    strip.hidden = !n;
    fill(leave, n ? icon('check') : null, n ? uiText`완료 (${n}장)` : cam.state === 'on' ? uiText('카메라 끄기') : uiText('그만두기'));
  }
  function render() {
    const phone = touch ? h('p', { class: 'muted small' }, uiText('휴대폰·태블릿에서는 ‘사진 파일로 넣기’를 누르면 카메라 앱이 바로 열립니다.')) : null;
    count();
    if (cam.state === 'on') {
      fill(el, h('div', { class: 'vw-cam-live' }, videoWrap,
        h('div', { class: 'row' }, shutter, cam.devices.length > 1 ? button(uiText('카메라 바꾸기'), 'swap', switchCamera) : null, pick,
          h('span', { class: 'grow' }), leave), strip, phone), fileInp);
      shutter.focus({ preventScroll: true });
      return;
    }
    const starting = cam.state === 'starting';
    fill(el, h('div', { class: 'vw-cam-start' }, icon('camera'),
      h('h3', null, starting ? uiText('카메라를 켜는 중…') : uiText('문서를 카메라로 찍어 보세요')),
      h('p', cam.error ? { class: 'note warn', role: 'alert' } : { class: 'muted' }, cam.error || uiText('권한을 묻는 창이 뜨면 ‘허용’을 눌러 주세요.')),
      h('div', { class: 'row', style: { justifyContent: 'center' } },
        starting ? null : button(uiText('카메라 켜기'), 'camera', () => start(), 'btn btn-primary'), pick, leave),
      starting ? null : phone), strip, fileInp);
  }
  document.addEventListener('keydown', onKey);
  start();
  return { el, done, take, close };
}
