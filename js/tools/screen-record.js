import { t, h, fill, btn, hint, row, panel, layout, check, canvasVideo, picture, stop } from './_studio.js';
import { download } from '../core/files.js';
export default {
  help: [
    t(
      '화면을 고른 후 미리 보기를 확인하고 녹화를 시작하세요.',
      'Choose a screen, check the preview and start recording.',
    ),
    t('녹화하지 않고도 선택한 탭을 작은 창으로 띄울 수 있습니다.', 'Use picture in picture without recording.'),
  ],
  mount(root, ctx) {
    let streams = [],
      source,
      rec,
      raf,
      ac,
      closed = false,
      version = 0;
    const mic = check('마이크', 'Microphone'),
      cam = check('카메라 겹치기', 'Camera overlay'),
      system = check('탭·시스템 소리 요청', 'Request tab or system audio');
    const view = canvasVideo(),
      message = hint(t('공유할 화면을 먼저 고르세요.', 'Select a screen first.')),
      results = h('div', { class: 'form' });
    const select = btn(t('화면 선택', 'Choose screen'), start, true),
      record = btn(t('녹화 시작', 'Record'), capture, true),
      pip = btn('PiP', () => picture(view)),
      end = btn(t('공유·녹화 종료', 'Stop sharing'), reset);
    function state(busy, ready = false) {
      select.disabled = busy;
      pip.disabled = record.disabled = !ready;
      end.disabled = !busy;
      for (const c of [mic, cam, system]) c.input.disabled = busy;
    }
    function reset() {
      version++;
      if (rec && rec.state !== 'inactive') rec.stop();
      rec = null;
      cancelAnimationFrame(raf);
      streams.forEach(stop);
      streams = [];
      stop(view.srcObject);
      view.srcObject = null;
      ac?.close();
      ac = null;
      source = null;
      state(false);
      message.textContent = t('공유를 종료했습니다.', 'Sharing ended.');
    }
    async function start() {
      if (!navigator.mediaDevices?.getDisplayMedia)
        throw Error(t('화면 공유 지원이 필요합니다.', 'Screen capture is unavailable.'));
      state(true);
      const key = ++version;
      function keep(stream) {
        if (closed || key !== version) {
          stop(stream);
          throw Error('Stopped');
        }
        streams.push(stream);
        return stream;
      }
      try {
        const screen = keep(
          await navigator.mediaDevices.getDisplayMedia({ video: true, audio: system.input.checked }),
        );
        screen.getVideoTracks()[0].onended = reset;
        const extra =
          mic.input.checked || cam.input.checked
            ? keep(
                await navigator.mediaDevices.getUserMedia({ audio: mic.input.checked, video: cam.input.checked }),
              )
            : null;
        source = new MediaStream(screen.getVideoTracks());
        if (cam.input.checked) {
          const v = canvasVideo(),
            p = canvasVideo();
          v.srcObject = screen;
          p.srcObject = extra;
          await Promise.all([v.play(), p.play()]);
          if (key !== version) return;
          const c = document.createElement('canvas');
          c.width = Math.min(v.videoWidth, 1920);
          c.height = Math.round((v.videoHeight * c.width) / v.videoWidth);
          const g = c.getContext('2d');
          const w = c.width * 0.23,
            h = (w * p.videoHeight) / p.videoWidth;
          const draw = () => {
            g.drawImage(v, 0, 0, c.width, c.height);
            g.drawImage(p, c.width - w - 16, c.height - h - 16, w, h);
            raf = requestAnimationFrame(draw);
          };
          draw();
          source = c.captureStream(30);
        }
        const inputs = streams.filter((s) => s.getAudioTracks().length);
        if (inputs.length) {
          ac = new AudioContext();
          const out = ac.createMediaStreamDestination();
          for (const s of inputs) ac.createMediaStreamSource(s).connect(out);
          source.addTrack(out.stream.getAudioTracks()[0]);
          await ac.resume();
        }
        if (key !== version) {
          stop(source);
          return;
        }
        view.srcObject = source;
        await view.play();
        if (key !== version) return;
        state(true, true);
        message.textContent =
          t('공유 중 · 녹화 대기', 'Sharing · ready') +
          ' · ' +
          inputs.length +
          t('개 오디오 입력', ' audio inputs');
      } catch (e) {
        if (key === version) {
          reset();
          throw e;
        }
      }
    }
    function capture() {
      if (!source) return;
      const chunks = [];
      rec = new MediaRecorder(source);
      const type = rec.mimeType || 'video/webm';
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      rec.onstop = () => {
        if (!closed && chunks.length) {
          const blob = new Blob(chunks, { type: chunks[0].type || type });
          const name = 'screen-' + Date.now() + (blob.type.includes('mp4') ? '.mp4' : '.webm');
          results.prepend(
            btn(
              t('녹화 저장', 'Save recording') + ' · ' + (blob.size / 1048576).toFixed(1) + ' MB',
              () => download(blob, name),
              true,
            ),
          );
        }
      };
      rec.start(1000);
      record.disabled = true;
      message.textContent = t('● 녹화 중', '● Recording');
    }
    state(false);
    fill(
      root,
      layout(
        panel(view, message, row(record, pip, end), results),
        panel(
          system.label,
          mic.label,
          cam.label,
          select,
          hint(
            t(
              '선택 후에도 녹화 시작을 눌러야 저장됩니다. 도구를 떠나기 전에 녹화를 종료하고 저장하세요.',
              'Recording starts only when you press Record. Stop and save before leaving.',
            ),
          ),
        ),
      ),
    );
    ctx.onCleanup(() => {
      closed = true;
      reset();
    });
  },
};
