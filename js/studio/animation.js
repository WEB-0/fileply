import { h } from '../core/dom.js';
import { AnimationMixer } from './three.js';

const labels = {
  ko:{play:'애니메이션 재생', pause:'애니메이션 일시 정지', rest:'기본 자세로', clip:'애니메이션 선택', time:'재생 위치', speed:'재생 속도'},
  en:{play:'Play animation', pause:'Pause animation', rest:'Restore rest pose', clip:'Select animation', time:'Playback position', speed:'Playback speed'},
  ja:{play:'アニメーションを再生', pause:'アニメーションを一時停止', rest:'元の姿勢に戻す', clip:'アニメーションを選択', time:'再生位置', speed:'再生速度'},
  'zh-CN':{play:'播放动画', pause:'暂停动画', rest:'恢复初始姿势', clip:'选择动画', time:'播放位置', speed:'播放速度'},
  'zh-TW':{play:'播放動畫', pause:'暫停動畫', rest:'恢復初始姿勢', clip:'選擇動畫', time:'播放位置', speed:'播放速度'},
};

function clock(seconds) {
  const tenths = Math.round(seconds * 10);
  return Math.floor(tenths / 600) + ':' + (tenths % 600 / 10).toFixed(1).padStart(4,'0');
}

export function animationPlayer({button, request, locale, beforePlay}) {
  const l = labels[locale] ?? labels.en;
  let model, mixer, action, clip, previous, frame = null;
  const select = (cls, title) => h('select', {class:cls, title, 'aria-label':title});
  const clips = select('mv-clip', l.clip);
  const speed = select('mv-speed', l.speed);
  for (const n of [.25,.5,1,1.5,2]) speed.append(h('option', {value:n}, n + '×'));
  const play = button(l.play, 'play', toggle);
  const reset = button(l.rest, 'undo', stop);
  const timeline = h('input', {class:'mv-timeline', type:'range', min:0, step:'any',
    title:l.time, 'aria-label':l.time});
  const readout = h('span', {class:'mv-clock'});
  const element = h('div', {class:'mv-animation', hidden:true},
    play, reset, clips, timeline, readout, speed);

  function display() {
    const time = action?.time ?? 0;
    timeline.value = time;
    const label = clock(time) + ' / ' + clock(clip.duration);
    if (readout.textContent !== label) {
      timeline.setAttribute('aria-valuetext', label);
      readout.textContent = label;
    }
  }
  function icon(playing) {
    play.title = playing ? l.pause : l.play;
    play.setAttribute('aria-label', play.title);
    play.firstElementChild.innerHTML = playing
      ? '<path d="M8 5v14M16 5v14" stroke-width="4"/>'
      : '<path d="M6 4l13 8-13 8Z" fill="currentColor"/>';
  }
  function tick(time) {
    // Clamp the elapsed time on returning to a backgrounded tab.
    const elapsed = Math.max(0, Math.min(.1, (time - previous) / 1000));
    previous = time;
    mixer.update(elapsed * Number(speed.value));
    display();
    frame = requestAnimationFrame(tick);
    request();
  }
  function start() {
    if (action) return;
    beforePlay?.();
    mixer ??= new AnimationMixer(model);
    action = mixer.clipAction(clip).play();
  }
  function pause() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    icon(false);
  }
  function toggle() {
    if (frame !== null) return pause();
    start();
    previous = performance.now();
    icon(true);
    frame = requestAnimationFrame(tick);
  }
  function stop() {
    if (!action) return;
    pause();
    // The first keyframe can differ from the original mesh and bone pose.
    // Deactivate the action to restore all of Three's saved property bindings.
    mixer.stopAllAction();
    action = null;
    model.updateMatrixWorld(true);
    display();
    request();
  }
  function choose() {
    const running = frame !== null;
    stop();
    clip = model.animations[clips.selectedIndex];
    timeline.max = clip.duration;
    display();
    if (running) toggle();
  }
  clips.onchange = choose;
  timeline.oninput = () => {
    pause();
    start();
    // Assigning the local action time also supports the exact last frame.
    // Advancing a looping mixer by a full duration would wrap back to zero.
    action.time = timeline.valueAsNumber;
    mixer.update(0);
    display();
    request();
  };
  // Sample a loop without advancing the live timeline. Preserve a paused
  // preview (including its exact frame) after exporting.
  async function capture(render) {
    const playing = frame !== null, time = action?.time ?? 0;
    pause();
    start();
    const seek = seconds => {
      action.time = seconds;
      mixer.update(0);
    };
    try {
      return await render(seek);
    } finally {
      if (action) {
        seek(time);
        if (playing) toggle();
        request();
      }
    }
  }
  function dispose() {
    stop();
    mixer?.uncacheRoot(model);
    mixer = model = clip = null;
    clips.replaceChildren();
    element.hidden = true;
  }
  function show(info) {
    dispose();
    if (!info.model.animations?.length) return;
    model = info.model;
    model.animations.forEach(({name}, i) => clips.append(h('option', {value:i}, name || String(i + 1))));
    speed.value = '1';
    icon(false);
    choose();
    element.hidden = false;
  }
  return {element, show, stop, dispose, capture, play() { if (clip && frame === null) toggle(); }};
}
