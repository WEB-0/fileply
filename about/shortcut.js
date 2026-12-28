import { mobile, system, labelShortcut } from '../js/platform.js';

const root = document.querySelector('#shortcut');
const ko = document.documentElement.lang === 'ko';
const text = (kr, en) => ko ? kr : en;
const icon = (path, cls = '') => `<svg viewBox="0 0 24 24" class="${cls}" aria-hidden="true"><path d="${path}"/></svg>`;
const file = text('보고서.pdf', 'Report.pdf');
const edit = text('PDF 편집', 'Edit PDF');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const arrow = icon('M4 12h16m-6-6 6 6-6 6');
const windowButtons = '<span class="sc-lights"><i></i><i></i><i></i></span>';
const folder = '<span class="sc-folder"></span>';
const documentIcon = '<span class="sc-page">PDF</span>';
const search = icon('M18 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 6 5 5');
const path = text('문서', 'Documents');
const workspace = icon('M4 4h16l2 10v6H2v-6zM2 14h6l2 3h4l2-3h6');
const grid = icon('M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z');
const star = icon('m12 2 3.1 6.3L22 9.4l-5 4.8 1.2 7-6.2-3.4-6.2 3.4 1.2-7-5-4.8 6.9-1.1z');
const recent = icon('M3 4v6h6M3 10a9 9 0 1 1 2 8m7-11v5l3 2');
const stepLabels = [
  text(`${file}를 한 번 클릭하세요.`, `Click ${file} once.`),
  text('선택한 상태에서 <kbd data-shortcut>/</kbd>를 누르세요.', 'Press <kbd data-shortcut>/</kbd> to open Fileply.'),
  text(`Fileply에서 ‘${edit}’을 선택하세요.`, `Choose “${edit}” in Fileply.`),
];

// The animation is a local illustration. Never listen for the shortcut,
// inspect the visitor's files, or load the workspace in this example.
function illustration(mac) {
  const title = mac
    ? `${windowButtons}${icon('m9 6-6 6 6 6m6-12 6 6-6 6')}<strong>${path}</strong>${search}`
    : `${folder}<strong>${path}</strong>${icon('M5 12h14')}${icon('M5 5h14v14H5z')}${icon('m5 5 14 14M19 5 5 19')}`;
  return `<div class="sc-scene ${mac ? 'sc-mac' : 'sc-win'}" aria-hidden="true">
    <div class="sc-window sc-files">
      <div class="sc-bar">${title}</div>
      <div class="sc-rows">
        <div>${folder}${text('자료', 'Resources')}<small>—</small></div>
        <div class="sc-target">${documentIcon}${file}<small>2.4 MB</small></div>
        <div><span class="sc-pic"></span>${text('풍경.jpg', 'Hills.jpg')}<small>860 KB</small></div>
      </div>
    </div>
    <div class="sc-keys"><span>Shift</span><span>/</span></div>
    <div class="sc-window sc-app">
      <div class="sc-rail">
        <div class="sc-brand"><img alt="" src="../favicon.svg?v=7">Fileply</div>
        <span>${workspace}${text('작업 공간', 'Workspace')}</span>
        <span>${grid}${text('전체 도구', 'All tools')}</span>
        <span>${star}${text('즐겨찾기', 'Favorites')}</span>
        <span>${recent}${text('최근 사용', 'Recent')}</span>
      </div>
      <div class="sc-bar">
        <strong>${text('작업 공간', 'Workspace')}</strong>
        <span>${search}${text('가능한 작업 검색', 'Find a task')}</span>
      </div>
      <div class="sc-tasks">
        <strong>${text('선택한 파일', 'Selected file')}</strong>
        <strong>${text('작업 선택', 'Choose a task')}</strong>
        <div class="sc-selected">${documentIcon}<b>${file}</b><small>2.4 MB</small></div>
        <div class="sc-action">${icon('m4 17-1 4 4-1L20 7q2-2 0-4-2-2-4 0Zm10-11 4 4')}${edit}${arrow}</div>
        <div class="sc-action">${grid}${text('PDF 쪽 정리', 'Organize pages')}${arrow}</div>
      </div>
    </div>
    <div class="sc-ripple"></div>
    ${icon('M3 2v18l5-5 4 8 4-2-4-8h8z','sc-cursor')}
  </div>`;
}

function guide(platform) {
  const mac = platform === 'mac';
  const title = mac ? text('Finder에서 바로 열기', 'Open from Finder')
    : text('파일 탐색기에서 바로 열기', 'Open from File Explorer');
  const download = mac ? text('Mac 설치 방법 선택', 'Mac install options') : text('Windows 앱 받기', 'Get the Windows app');
  const content = document.createElement('div');
  content.className = 'sc-guide';
  content.innerHTML = `<div class="sc-copy">
    <h2 id="sc-heading">${title}</h2>
    <p>${text('먼저 Fileply 앱을 실행해 두세요.', 'Start the Fileply desktop app first.')}</p>
    <ol aria-label="${text('단계를 선택하면 해당 장면이 표시됩니다', 'Select a step to pause on its example')}">${stepLabels.map((label, i) =>
      `<li><button type="button"><span aria-hidden="true">${i + 1}</span><span>${label}</span></button></li>`).join('')}</ol>
    ${mobile ? '' : `<a class="all" href="../?lang=${ko ? 'ko':'en'}&amp;install=${platform}">${download}${arrow}</a>`}
  </div>
  <div class="sc-player" role="group" aria-label="${text('단축키 사용 예시', 'Desktop shortcut demo')}">
    ${illustration(mac)}
    <div class="sc-controls">
      <button type="button"></button>
      <div class="sc-meter" aria-hidden="true"><i></i></div>
      <span aria-hidden="true"></span>
    </div>
  </div>`;
  root.append(content);
  root.hidden = false;
  const keys = content.querySelector('.sc-keys');
  labelShortcut(content).then(() => {
    keys.classList.toggle('sc-shift', content.querySelector('kbd').textContent === 'Shift + /');
  });
  return playback(content);
}

// A single clock keeps the pointer, key, captions and progress synchronized
// across pauses, seeks, tab changes and the reduced-motion still frames.
function playback(content) {
  const get = selector => content.querySelector(selector);
  const player = get('.sc-player');
  const steps = [...content.querySelectorAll('li button')];
  const files = get('.sc-files'), target = get('.sc-target'), keys = get('.sc-keys');
  const cursor = get('.sc-cursor'), ripple = get('.sc-ripple'), app = get('.sc-app');
  const control = get('.sc-controls button'), meter = get('.sc-meter i'), timer = get('.sc-controls span');
  const duration = 7000, frames = [1810, 3530, duration];
  const ease = x => 1 - (1 - x) ** 3;
  let elapsed = 0, start = 0, request, active = -1;
  let playing = false, ratio = 0, userPaused = false, started = false;

  function paint() {
    const index = elapsed < 2380 ? 0 : elapsed < 4470 ? 1 : 2;
    if (active !== index) {
      active = index;
      steps.forEach((button, i) => i === index ? button.setAttribute('aria-current','step') : button.removeAttribute('aria-current'));
    }
    // With motion reduced, show three stills, even after explicit play.
    const t = motion.matches ? frames[index] : elapsed;
    const part = (from, to) => Math.min(1, Math.max(0, (t - from) / (to - from)));
    const move = ease(part(300, 1140)), click = part(1040, 1180) - part(1180, 1380);
    const pulse = part(1180, 1770), enter = ease(part(2380, 2970)), exit = part(4100, 4470);
    const press = part(3200, 3380) - ease(part(3570, 3980));
    const open = ease(part(4470, 5090)), reach = ease(part(5210, 6260));

    target.classList.toggle('sc-chosen', t >= 1180);
    cursor.style.left = (76 - 36 * move + 38 * reach) + '%';
    cursor.style.top = (79 - 26 * move - 8 * Math.sin(move * Math.PI) - 3 * reach + 5 * Math.sin(reach * Math.PI)) + '%';
    cursor.style.opacity = 1 - enter + exit;
    cursor.style.transform = `scale(${1 - click * .22})`;
    ripple.style.opacity = (pulse > 0 ? 1 - pulse : 0);
    ripple.style.transform = `translate(-50%,-50%) scale(${.18 + ease(pulse)})`;
    keys.style.opacity = Math.min(1, 2 * enter) - exit;
    keys.style.transform = `translate(-50%,${100 * (1 - enter) + 48 * exit + 7 * press}%) scale(${.7 + .3 * enter - .07 * press})`;
    keys.style.setProperty('--press', press);
    files.style.transform = `translateY(${-5 * open}%) scale(${1 - .06 * open})`;
    files.style.opacity = 1 - .48 * open;
    app.style.opacity = open;
    app.style.transform = `translateY(${14 * (1 - open)}%) scale(${.82 + .18 * open})`;
    meter.style.transform = `scaleX(${elapsed / duration})`;
    const time = `0:0${Math.floor(elapsed / 1000)} / 0:07`;
    if (timer.textContent !== time) timer.textContent = time;
  }

  function tick(now) {
    elapsed = Math.min(duration, Math.max(0, now - start));
    paint();
    if (elapsed < duration) request = requestAnimationFrame(tick);
    else sync();
  }
  function sync() {
    cancelAnimationFrame(request);
    const ended = elapsed === duration;
    playing = !document.hidden && !ended && !userPaused && (started ? ratio > 0 : ratio >= .55 && !motion.matches);
    const [symbol, label] = ended ? ['M4 4v6h6M4 10a9 9 0 1 1 2 9', text('다시 보기', 'Replay')]
      : playing ? ['M8 5v14M16 5v14', text('일시 정지','Pause')]
      : ['M6 4v16l14-8z', started ? text('계속 보기','Resume') : text('재생','Play')];
    control.innerHTML = icon(symbol) + label;
    if (playing) {
      started = true;
      start = performance.now() - elapsed;
      request = requestAnimationFrame(tick);
    }
  }
  control.onclick = () => {
    if (elapsed === duration) elapsed = 0;
    userPaused = playing;
    started = true;
    sync();
  };
  steps.forEach((button, i) => button.onclick = () => {
    elapsed = frames[i];
    started = userPaused = true;
    paint();
    sync();
  });
  function preference() {
    if (motion.matches) userPaused = true;
    paint();
    sync();
  }
  motion.addEventListener('change', preference);
  document.addEventListener('visibilitychange', sync);
  const observer = new IntersectionObserver(([entry]) => {
    ratio = entry.intersectionRatio;
    sync();
  }, { threshold: [0, .01, .55] });
  paint();
  sync();
  observer.observe(player);
  return () => {
    observer.disconnect();
    cancelAnimationFrame(request);
    document.removeEventListener('visibilitychange', sync);
    motion.removeEventListener('change', preference);
    content.remove();
  };
}

if (system === 'mac' || system === 'windows') guide(system);
else {
  root.innerHTML = `<div class="sc-picker"><strong id="sc-picker-title">${text('PC 앱 단축키 보기', 'Desktop shortcut demo')}</strong>
    <button type="button" data-os="mac" aria-pressed="false">Mac</button>
    <button type="button" data-os="windows" aria-pressed="false">Windows</button></div>`;
  root.setAttribute('aria-labelledby', 'sc-picker-title');
  root.hidden = false;
  let clear;
  const buttons = root.querySelectorAll('button');
  for (const button of buttons) button.onclick = () => {
    const show = button.getAttribute('aria-pressed') === 'false';
    clear?.();
    for (const choice of buttons) choice.setAttribute('aria-pressed', String(show && choice === button));
    clear = show ? guide(button.dataset.os) : null;
  };
}

// Native fragment navigation can run before the module reveals this section.
if (location.hash === '#shortcut') root.scrollIntoView({ block:'start' });
