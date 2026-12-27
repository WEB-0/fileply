import { t, h, fill, btn, hint, row, panel, layout, field, slider, canvasVideo, picture } from './_studio.js';
import { dropzone } from '../core/ui.js';
import { acceptFor } from '../core/file-actions.js';
import { download, baseName } from '../core/files.js';
export default {
  help: [
    t('여러 영상과 음원을 골라 순서대로 재생하세요.', 'Choose several files to play in order.'),
    t(
      '플레이어에 포커스를 두면 방향키로 이동하고 휠로 음량을 조절합니다.',
      'Focus the player to seek with arrows or change volume with the wheel.',
    ),
  ],
  mount(root, ctx) {
    const video = canvasVideo(),
      list = h('div', { class: 'form' }),
      label = h('strong'),
      gain = slider(0, 300, 100),
      speed = slider(0.25, 3, 1, 0.05),
      bass = slider(-12, 12, 0),
      treble = slider(-12, 12, 0);
    const frequencies = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
    const bands = frequencies.map(() => slider(-12, 12, 0));
    const filters = [];
    const wave = h('canvas', { width: 600, height: 76, style: { width: '100%' } });
    video.controls = true;
    video.muted = false;
    video.tabIndex = 0;
    let url = '',
      files = [],
      index = 0,
      graph,
      amp,
      eq,
      high,
      anim;
    function audio() {
      if (graph) return graph.resume();
      graph = new AudioContext();
      amp = graph.createGain();
      eq = graph.createBiquadFilter();
      eq.type = 'lowshelf';
      eq.frequency.value = 180;
      high = graph.createBiquadFilter();
      high.type = 'highshelf';
      high.frequency.value = 4000;
      const meter = graph.createAnalyser();
      meter.fftSize = 256;
      let stage = graph.createMediaElementSource(video).connect(eq).connect(high);
      for (const frequency of frequencies) {
        const filter = graph.createBiquadFilter();
        filter.type = 'peaking';
        filter.frequency.value = frequency;
        filter.Q.value = 1.4;
        filters.push(filter);
        stage = stage.connect(filter);
      }
      stage.connect(amp).connect(meter).connect(graph.destination);
      const g = wave.getContext('2d'),
        data = new Uint8Array(meter.frequencyBinCount);
      const draw = () => {
        meter.getByteFrequencyData(data);
        g.clearRect(0, 0, 600, 76);
        g.fillStyle = '#818184';
        for (let i = 0; i < 100; i++) {
          const n = data[i] / 3.6;
          g.fillRect(i * 6, 75 - n, 4, 1 + n);
        }
        anim = requestAnimationFrame(draw);
      };
      draw();
      adjust();
      return graph.resume();
    }
    function adjust() {
      video.playbackRate = +speed.value;
      if (amp) {
        amp.gain.value = gain.value / 100;
        eq.gain.value = +bass.value;
        high.gain.value = +treble.value;
        filters.forEach((f, i) => (f.gain.value = +bands[i].value));
      }
      amount.textContent = gain.value + '% · ' + Number(speed.value).toFixed(2) + '×';
    }
    const amount = hint('');
    adjust();
    for (const s of [gain, speed, bass, treble, ...bands]) s.oninput = adjust;
    video.onplay = () => audio().catch(() => {});
    video.onwheel = (e) => {
      if (document.activeElement !== video) return;
      e.preventDefault();
      gain.value = Number(gain.value) - 5 * Math.sign(e.deltaY);
      adjust();
    };
    function shift(n) {
      if (video.readyState) video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + n));
    }
    video.onkeydown = (e) => {
      if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        gain.value = Number(gain.value) + (e.key === 'ArrowUp' ? 5 : -5);
        adjust();
      }
      if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        shift(e.key === 'ArrowLeft' ? -5 : 5);
      }
    };
    function choose(i, play = true) {
      if (!files.length) return;
      index = (i + files.length) % files.length;
      if (url) URL.revokeObjectURL(url);
      const f = files[index];
      url = URL.createObjectURL(f);
      label.textContent = f.name;
      video.src = url;
      adjust();
      Array.from(list.children).forEach((b, j) => b.classList.toggle('btn-primary', index === j));
      if (play) video.play().catch(() => {});
    }
    function load(fs) {
      files = fs;
      fill(list, ...fs.map((f, i) => btn(i + 1 + ' · ' + f.name, () => choose(i))));
      choose(0, false);
    }
    video.onended = () => {
      if (index + 1 < files.length) choose(index + 1);
    };
    const next = btn(t('다음', 'Next'), () => choose(index + 1)),
      prev = btn(t('이전', 'Previous'), () => choose(index - 1));
    const snap = btn(t('화면 저장', 'Snapshot'), () => {
      if (!video.videoWidth) return;
      const c = document.createElement('canvas');
      c.width = video.videoWidth;
      c.height = video.videoHeight;
      c.getContext('2d').drawImage(video, 0, 0);
      c.toBlob((b) => download(b, baseName(files[index].name) + '-' + video.currentTime.toFixed(2) + '.png'));
    });
    const cast = btn(t('TV로 재생', 'Cast'), () => {
      if (video.webkitShowPlaybackTargetPicker) return video.webkitShowPlaybackTargetPicker();
      if (video.remote) return video.remote.prompt();
      throw Error(t('지원되는 기기가 필요합니다.', 'Remote playback unavailable.'));
    });
    fill(
      root,
      layout(
        panel(
          dropzone({ accept: acceptFor('media-convert'), multiple: true, onFiles: load, compact: true }),
          label,
          video,
          wave,
          row(
            prev,
            btn('−5s', () => shift(-5)),
            btn('+5s', () => shift(5)),
            next,
          ),
          row(
            btn('PiP', () => picture(video)),
            snap,
            cast,
          ),
        ),
        panel(
          amount,
          field(t('음량', 'Volume'), gain),
          field(t('속도', 'Speed'), speed),
          field(t('저음', 'Bass'), bass),
          field(t('고음', 'Treble'), treble),
          h(
            'details',
            null,
            h('summary', null, t('10밴드 EQ', '10-band EQ')),
            bands.map((s, i) => field(frequencies[i] + ' Hz', s)),
            btn(t('EQ 초기화', 'Reset EQ'), () => {
              for (const s of [...bands, bass, treble]) s.value = 0;
              adjust();
            }),
          ),

          hint(t('큰 음량은 왜곡될 수 있습니다.', 'High gain may distort sound.')),
          list,
        ),
      ),
    );
    if (ctx.initialFiles?.length) load(ctx.initialFiles);
    ctx.onCleanup(() => {
      video.pause();
      cancelAnimationFrame(anim);
      graph?.close();
      if (url) URL.revokeObjectURL(url);
    });
  },
};
