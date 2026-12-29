import { h, btn, hint, row, t } from './_studio.js';
import { localize } from '../lang.js';
import { videoGifAccept } from '../core/file-actions.js';
import { filterAccept } from '../core/files.js';

const sessions = new WeakMap();
const clock = (s) => Math.floor(s / 60) + ':' + (s % 60).toFixed(2).padStart(5, '0');

// Keep one decoder while the user adjusts options. Never start playback implicitly.
export function clipPreview({ files: [file], ctx, opts, setOption, getOptions }, render) {
  const previous = sessions.get(ctx);
  if (previous?.file === file) {
    previous.update(opts, render);
    return previous.root;
  }
  previous?.stop();
  const url = URL.createObjectURL(file);
  const media = h(render ? 'video' : 'audio', {
    playsInline: true,
    controls: true,
    preload: 'metadata',
    style: { width: '100%', maxHeight: '280px', borderRadius: '8px' },
  });
  const info = hint('…'),
    picture = h('div'),
    seek = h('input', {
      type: 'range',
      min: 0,
      max: 1,
      step: 0.01,
      value: 0,
      'aria-label': t('미리 보기 위치', 'Playhead'),
      style: { width: '100%' },
    });
  let current = opts,
    draw = render,
    closed = false;
  function mark(key) {
    if (!Number.isFinite(media.duration)) return;
    setOption(key, Number(media.currentTime.toFixed(2)));
  }
  // Only the original clip travels to the GIF tool. Never drop a visual edit.
  const canTransfer = o => !o.mask && !o.caption && !o.split;
  const gif = render && ctx.tool?.('video-gif') && filterAccept([file], videoGifAccept).length
    ? btn(t('이 구간을 GIF로', localize('Make GIF from clip')), () => {
        const options = getOptions();
        if (!canTransfer(options)) return;
        const range = { start: options.start, end: options.end };
        ctx.go('video-gif', [file], new Map([['video-gif', range]]));
      })
    : null;
  if (gif) gif.hidden = !canTransfer(current);
  const root = h(
    'div',
    { class: 'form', style: { width: '100%', minWidth: 0 } },
    media,
    info,
    seek,
    row(
      btn(t('여기서 시작', 'Set start'), () => mark('start')),
      btn(t('여기서 종료', 'Set end'), () => mark('end')),
      btn(t('전체 구간', 'Reset range'), () => {
        setOption('start', 0);
        setOption('end', 0);
      }),
      gif,
    ),
    picture,
    hint(
      render
        ? t(
            '원본에서 시점을 고르면 아래에 문구와 가림 결과를 표시합니다.',
            'Seek in the source to preview the overlay below.',
          )
        : t(
            '원본 소리로 구간을 확인합니다. 효과는 저장할 때 적용합니다.',
            'Listen to the source to select a region. Effects apply on export.',
          ),
    ),
  );
  function refresh() {
    if (gif) gif.hidden = !canTransfer(current) || !!media.error;
    if (closed || !Number.isFinite(media.duration)) return;
    seek.max = media.duration;
    seek.value = media.currentTime;
    info.textContent =
      clock(media.currentTime) +
      ' / ' +
      clock(media.duration) +
      '   ·   ' +
      clock(current.start) +
      ' – ' +
      clock(current.end || media.duration);
    if (draw && (current.caption || current.mask) && media.videoWidth && media.readyState >= 2) {
      const k = Math.min(1, 800 / media.videoWidth, 640 / media.videoHeight);
      const frame = draw({
        displayWidth: Math.round(media.videoWidth * k),
        displayHeight: Math.round(media.videoHeight * k),
        draw: (g, x, y, w, h) => g.drawImage(media, x, y, w, h),
      });
      if (frame !== picture.firstChild) picture.replaceChildren(frame);
    } else picture.replaceChildren();
  }
  function stop() {
    if (closed) return;
    closed = true;
    media.pause();
    media.removeAttribute('src');
    media.load();
    URL.revokeObjectURL(url);
    sessions.delete(ctx);
  }
  sessions.set(ctx, {
    file,
    root,
    stop,
    update: (o, r) => {
      current = o;
      draw = r;
      refresh();
    },
  });
  ctx.onCleanup(stop);
  media.onloadedmetadata = media.onloadeddata = media.onseeked = media.ontimeupdate = refresh;
  media.onerror = () => {
    if (gif) gif.hidden = true;
    if (!closed)
      info.textContent = t(
        '이 브라우저에서 원본 미리 보기를 지원하지 않습니다.',
        'Source preview unavailable in this browser.',
      );
  };
  seek.oninput = () => {
    media.currentTime = Number(seek.value);
  };
  media.src = url;
  return root;
}
