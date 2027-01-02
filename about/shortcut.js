import { tours } from './tours.js?v=3';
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
        <div class="sc-action">${grid}${text('PDF 페이지 선택 편집', 'Organize PDF pages')}${arrow}</div>
      </div>
    </div>
    <div class="sc-ripple"></div>
    ${icon('M3 2v18l5-5 4 8 4-2-4-8h8z','sc-cursor')}
  </div>`;
}

function guide(platform, tour) {
  const mac = platform === 'mac';
  const title = tour?.title ?? (mac ? text('Finder에서 바로 열기', 'Open from Finder')
    : text('파일 탐색기에서 바로 열기', 'Open from File Explorer'));
  const download = mac ? text('Mac 설치 방법 선택', 'Mac install options') : text('Windows 앱 받기', 'Get the Windows app');
  const action = tour || !mobile ? `<a class="all">${tour?.link ?? download}${arrow}</a>` : '';
  const content = document.createElement('div');
  content.className = 'sc-guide';
  content.innerHTML = `<div class="sc-copy">
    <h2 id="sc-heading">${title}</h2>
    <p>${tour?.intro ?? text('먼저 Fileply 앱을 실행해 두세요.', 'Start the Fileply desktop app first.')}</p>
    <ol aria-label="${text('단계를 선택하면 해당 장면이 표시됩니다', 'Select a step to pause on its example')}">${(tour?.steps ?? stepLabels).map((label, i) =>
      `<li><button type="button"><span aria-hidden="true">${i + 1}</span><span>${label}</span></button></li>`).join('')}</ol>
    ${action}
  </div>
  <div class="sc-player" role="group" aria-label="${tour?.title ?? text('단축키 사용 예시', 'Desktop shortcut demo')}">
    ${tour ? tour.film() : illustration(mac)}
    <div class="sc-controls">
      <button type="button"></button>
      <div class="sc-meter"><i></i><input type="range" min="0" value="0" step="0.1" aria-label="${text('영상 위치','Seek video')}"></div>
      <span aria-hidden="true"></span>
    </div>
  </div>`;
  if (action) {
    const target = new URL(document.querySelector('a.primary').href);
    if (tour) target.hash = '/' + tour.tool;
    else target.searchParams.set('install',platform);
    content.querySelector('.sc-copy a').href = target.href;
  }
  panel.append(content);
  const keys = content.querySelector('.sc-keys');
  if (keys) labelShortcut(content).then(() => {
    keys.classList.toggle('sc-shift', content.querySelector('kbd').textContent === 'Shift + /');
  });
  return playback(content, tour);
}

function animateShortcut(get) {
  const files = get('.sc-files'), target = get('.sc-target'), keys = get('.sc-keys');
  const cursor = get('.sc-cursor'), ripple = get('.sc-ripple'), app = get('.sc-app');
  const ease = x => 1 - (1 - x) ** 3;
  return t => {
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
  };
}

// A single clock keeps the pointer, key, captions and progress synchronized
// across pauses, seeks, tab changes and the reduced-motion still frames.
function playback(content, tour) {
  const get = selector => content.querySelector(selector);
  const player = get('.sc-player');
  const steps = [...content.querySelectorAll('li button')];
  const control = get('.sc-controls button'), meter = get('.sc-meter i'), timer = get('.sc-controls span');
  const frames = tour?.frames ?? [1810, 3530, 7000];
  const duration = frames[2];
  const seek = get('.sc-meter input');
  seek.max = duration / 1000;
  const [second, third] = tour?.cuts ?? [2380,4470];
  const animate = tour ? tour.animate(player) : animateShortcut(get);
  let elapsed = 0, start = 0, request, active = -1;
  let playing = false, ratio = 0, userPaused = false, started = false;

  const stamp = ms => '0:' + String(Math.floor(ms/1000)).padStart(2,'0');
  function paint() {
    const index = elapsed < second ? 0 : elapsed < third ? 1 : 2;
    if (active !== index) {
      active = index;
      steps.forEach((button, i) => i === index ? button.setAttribute('aria-current','step') : button.removeAttribute('aria-current'));
    }
    // With motion reduced, show three stills, even after explicit play.
    const t = motion.matches ? frames[index] : elapsed;
    animate(t);
    meter.style.transform = `scaleX(${elapsed / duration})`;
    seek.value = elapsed / 1000;
    const time = stamp(elapsed) + ' / ' + stamp(duration);
    if (timer.textContent !== time) {
      timer.textContent = time;
      seek.setAttribute('aria-valuetext',time);
    }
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
    if (elapsed === duration) {
      elapsed = 0;
      paint();
    }
    userPaused = playing;
    started = true;
    sync();
  };
  function jump(ms) {
    elapsed = ms;
    started = userPaused = true;
    paint();
    sync();
  }
  seek.oninput = () => jump(Math.round(seek.valueAsNumber * 1000));
  steps.forEach((button, i) => button.onclick = () => jump(frames[i]));
  function preference() {
    if (motion.matches) userPaused = true;
    paint();
    sync();
  }
  motion.addEventListener('change', preference);
  document.addEventListener('visibilitychange', sync);
  const observer = new IntersectionObserver(([entry]) => {
    if (!content.isConnected) return;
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

// Mount one player only, including on phones where the desktop shortcut
// needs an explicit operating system choice.
const tabs = [
  ['shortcut', text('단축키','Shortcut'), 'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM6 9h.2M10 9h.2M14 9h.2M18 9h.2M6 12h.2M10 12h.2M14 12h.2M18 12h.2M8 15h8'],
  ['redact',text('개인정보 가리기','Redact PDF'), 'M5 9V3h10l4 4v2M15 3v5h4M5 18v3h14v-3M2 12h20v3H2Z'],
  ['pdf-split',text('PDF 분할','Split PDF'), 'M9 4H4Q2 4 2 6v12q0 2 2 2h5M15 4h5q2 0 2 2v12q0 2-2 2h-5M12 2v2m0 4v2m0 4v2m0 4v2'],
  ['pdf-edit', text('PDF 편집','Edit PDF'), 'M12 4H5Q3 4 3 6v13q0 2 2 2h13q2 0 2-2v-6M9 15l1-4L19 2l3 3-9 9-4 1ZM17 4l3 3'],
  ['compress',text('용량 줄이기','Compress'), 'M4 4l6 6M4 10h6V4M20 4l-6 6M20 10h-6V4M4 20l6-6M4 14h6v6M20 20l-6-6M20 14h-6v6'],
];
root.innerHTML = `<div class="tour-tabs" role="tablist" aria-label="${text('사용 영상 선택','Choose a walkthrough')}">
  ${tabs.map(([id,name,path])=>`<button type="button" data-tour="${id}" id="tour-${id}" role="tab" aria-controls="tour-panel">${icon(path)}${name}</button>`).join('')}
</div><div id="tour-panel" role="tabpanel"></div>`;
const panel = root.querySelector('#tour-panel');
const buttons = [...root.querySelectorAll('[role=tab]')];
const language = document.querySelector('a.language');
const demoLink = document.querySelector('a.section-link[href="#shortcut"]');
const initial = mobile || system==='other' ? 'redact' : 'shortcut';
demoLink.hash = initial;
let dispose, selected;
function show(id) {
  if (selected===id) return;
  dispose?.();
  dispose=undefined;
  panel.replaceChildren();
  selected=id;
  for (const tab of buttons) {
    const active = tab.dataset.tour===id;
    tab.tabIndex=active ? 0 : -1;
    tab.setAttribute('aria-selected', String(active));
  }
  panel.setAttribute('aria-labelledby','tour-'+id);
  if (id!=='shortcut') dispose=guide(null,tours[id]);
  else if (system==='mac'||system==='windows') dispose=guide(system);
  else {
    panel.innerHTML=`<div class="sc-picker"><strong>${text('PC 앱 단축키 보기','Desktop shortcut demo')}</strong>
      <button type="button" data-os="mac" aria-pressed="false">Mac</button>
      <button type="button" data-os="windows" aria-pressed="false">Windows</button></div>`;
    const picker=panel.querySelectorAll('button');
    for(const button of picker) button.onclick=()=>{
      const open=button.getAttribute('aria-pressed')==='false';
      dispose?.();
      for(const choice of picker) choice.setAttribute('aria-pressed',String(open&&choice===button));
      dispose=open ? guide(button.dataset.os) : undefined;
    };
  }
}
function choose(tab) {
  const id = tab.dataset.tour;
  show(id);
  // Let visitors share a particular clip without jumping the page on each tab switch.
  history.replaceState(history.state,'','#'+id);
  language.hash=id;
}
buttons.forEach((button,i)=>{
  button.onclick=()=>choose(button);
  button.onkeydown=e=>{
    const next={ArrowLeft:(i+buttons.length-1)%buttons.length,ArrowRight:(i+1)%buttons.length,Home:0,End:buttons.length-1}[e.key];
    if(next===undefined) return;
    e.preventDefault();
    buttons[next].focus();
    choose(buttons[next]);
  };
});
function followLink() {
  const id=location.hash.slice(1);
  if (!tabs.some(([name])=>name===id)) {
    language.hash='';
    if (!selected) show(initial);
    return;
  }
  show(id);
  language.hash=id;
  root.scrollIntoView({block:'start'});
}
root.hidden=false;
followLink();
window.addEventListener('hashchange',followLink);
demoLink.addEventListener('click',()=>{
  if (location.hash===demoLink.hash) followLink();
});
