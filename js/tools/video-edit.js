import { largeVideo, warnLarge } from './_video-size.js';
import { clipPreview } from './_clip-preview.js';
import { english } from '../lang.js';
import { UserError, baseName } from '../core/files.js';
const t = (k, e) => (english ? e : k);
export const videoTypes = '.mp4,.mov,.webm,.m4v,.mkv,.ogv,.ts';
export const engine = () =>
  import('https://cdn.jsdelivr.net/npm/mediabunny@1.66.8/dist/bundles/mediabunny.min.mjs');
const num = (id, label, min, max, value, showIf) => ({
  id,
  label,
  min,
  max,
  default: value,
  type: 'number',
  step: ['start','end'].includes(id) ? .01 : 1,
  showIf,
});
const mask = (o) => o.mask;
const formats = { avc: 'mp4', vp8: 'webm', vp9: 'webm', av1: 'webm' };

// Fill a small stationary mark using the nearest unaffected scan lines.
export function repair(g, x, y, w, h) {
  const c = g.canvas;
  x = Math.max(0, Math.floor(x));
  y = Math.max(0, Math.floor(y));
  w = Math.min(c.width - x, Math.ceil(w));
  h = Math.min(c.height - y, Math.ceil(h));
  if (w <= 0 || h <= 0 || (w === c.width && h === c.height)) throw new UserError(t('주변 픽셀이 남도록 가릴 영역을 줄이세요.','Leave pixels around the repair area.'));
  const row = (h < w && h < c.height) || w === c.width;
  const lo = row ? y : x,
    span = row ? h : w,
    hi = lo + span,
    total = row ? c.height : c.width;
  const low = lo ? lo - 1 : hi,
    high = hi < total ? hi : low;
  const sample = (n) => (row ? g.getImageData(x, n, w, 1).data : g.getImageData(n, y, 1, h).data);
  const a = sample(low),
    b = sample(high),
    result = g.createImageData(w, h);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const f = ((row ? j : i) + 1) / (span + 1),
        k = (row ? i : j) * 4,
        offset = (j * w + i) * 4;
      for (let ch = 0; ch < 3; ch++) result.data[offset + ch] = a[k + ch] * (1 - f) + b[k + ch] * f;
      result.data[offset + 3] = 255;
    }
  g.putImageData(result, x, y);
}

function paint(opts) {
  const c = document.createElement('canvas'),
    g = c.getContext('2d');
  return (sample) => {
    const w = sample.displayWidth,
      h = sample.displayHeight;
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    sample.draw(g, 0, 0, w, h);
    if (opts.mask) {
      const x = (w * opts.x) / 100,
        y = (h * opts.y) / 100;
      if (opts.repair) repair(g, x, y, (w * opts.w) / 100, (h * opts.h) / 100);
      else {
        g.fillStyle = opts.color;
        g.fillRect(Math.floor(x), Math.floor(y), Math.ceil((w * opts.w) / 100), Math.ceil((h * opts.h) / 100));
      }
    }
    if (opts.caption) {
      g.font = 'bold ' + Math.max(12, Math.round(h * 0.052)) + 'px sans-serif';
      g.textAlign = 'center';
      g.lineWidth = Math.max(2, h * 0.006);
      g.strokeStyle = '#000';
      g.fillStyle = '#fff';
      g.strokeText(opts.caption, w / 2, h * 0.91, w * 0.94);
      g.fillText(opts.caption, w / 2, h * 0.91, w * 0.94);
    }
    return c;
  };
}

async function destination(M, large, ctx) {
  if (!large) return { target: new M.BufferTarget() };
  if (!navigator.storage?.getDirectory)
    throw new UserError(
      t('대용량 파일은 저장 공간을 제공하는 브라우저에서 열어 주세요.', 'Large exports require browser storage.'),
    );
  const dir = await (
    await navigator.storage.getDirectory()
  ).getDirectoryHandle('pdf-studio-video', { create: true });
  const name = crypto.randomUUID();
  const file = await dir.getFileHandle(name, { create: true });
  const remove = () => dir.removeEntry(name).catch(() => {});
  const release = () => {
    window.removeEventListener('pagehide', release);
    return remove();
  };
  window.addEventListener('pagehide', release, { once: true });
  ctx?.onCleanup?.(release);
  try {
    const writable = await file.createWritable();
    return { target: new M.StreamTarget(writable, { chunked: true }), file, release };
  } catch (e) {
    await release();
    throw e;
  }
}

export async function transcode({ files: [file], opts: o, ctx, progress }) {
  if (largeVideo(file)) await warnLarge(file);
  const M = await engine(),
    input = new M.Input({ source: new M.BlobSource(file), formats: M.ALL_FORMATS });
  const codec = o.codec || 'avc',
    ext = formats[codec],
    out = [];
  let active,
    closed = false;
  ctx?.onCleanup?.(() => {
    closed = true;
    if (active?.state === 'executing') active.cancel().catch(() => {});
  });
  try {
    const track = await input.getPrimaryVideoTrack(),
      audio = await input.getPrimaryAudioTrack();
    if (!track) throw new UserError(t('동영상 트랙이 필요합니다.', 'Choose a file with video.'));
    const duration = await input.computeDuration(),
      start = o.start || 0,
      end = o.end ? Math.min(duration, o.end) : duration;
    if (!(end > start)) throw new UserError(t('시작과 종료 시간을 확인하세요.', 'Check start and end times.'));
    const step = o.split ? o.seconds : end - start;
    const count = Math.ceil((end - start) / step);
    if (!Number.isFinite(count) || count > 240 || count < 1)
      throw new UserError(t('구간을 조정해 240개 이하로 나눠 주세요.', 'Select a range with up to 240 clips.'));
    const width = Math.max(2, Math.floor(Math.min(await track.getDisplayWidth(), o.size) / 2) * 2);
    let stream = largeVideo(file) || duration > 300;
    if (stream && !largeVideo(file)) await warnLarge(file);
    for (let i = 0; i < count; i++) {
      if (closed) throw Error();
      let dest;
      try {
        dest = await destination(M, stream, ctx);
      } catch (error) {
        if (!stream || i || closed) throw error;
        await warnLarge(file, true);
        stream = false;
        dest = await destination(M, false, ctx);
      }
      try {
        const output = new M.Output({
          format: ext === 'mp4' ? new M.Mp4OutputFormat({ fastStart: false }) : new M.WebMOutputFormat(),
          target: dest.target,
        });
        const begin = start + i * step;
        active = await M.Conversion.init({
          input,
          output,
          tracks: 'primary',
          tags: {},
          trim: { start: begin, end: Math.min(begin + step, end) },
          video: {
            codec,
            width,
            bitrate: (o.bitrate || 2500) * 1000,
            frameRate: o.fps || undefined,
            forceTranscode: true,
            process: o.mask || o.caption ? paint(o) : undefined,
          },
          audio: o.mute ? { discard: true } : { codec: ext === 'mp4' ? 'aac' : 'opus', bitrate: 128000 },
        });
        if (
          !active.isValid ||
          !active.utilizedTracks.includes(track) ||
          (!o.mute && audio && !active.utilizedTracks.includes(audio))
        )
          throw Error();
        active.onProgress = (p) => progress((i + p) / count, i + 1 + ' / ' + count);
        if (closed) throw Error();
        await active.execute();
        const blob = dest.file
          ? await dest.file.getFile()
          : new Blob([dest.target.buffer], { type: 'video/' + ext });
        if (!blob.size) throw Error();
        out.push({
          name: baseName(file.name) + (o.split ? '-' + String(i + 1).padStart(3, '0') : '') + '.' + ext,
          blob,
        });
      } catch (e) {
        await dest.release?.();
        throw e;
      }
    }
    return out;
  } catch (e) {
    if (e instanceof UserError || e?.name === 'AbortError') throw e;
    throw new UserError(
      t(
        '저장 공간과 코덱을 확인하세요. WebM·VP8 또는 음소거로 시도해 보세요.',
        'Check storage and codec support. Try VP8 or mute the audio.',
      ),
    );
  } finally {
    input.dispose();
  }
}
export default {
  accept: videoTypes,
  preview: args => clipPreview(args,paint(args.opts)),
  rawFiles: true,
  dropHint: 'MP4 · MOV · WebM · MKV',
  help: [
    t(
      '시간은 초 단위입니다. 끝까지 사용하려면 종료를 0으로 두세요.',
      'Enter seconds. Leave the end at zero for the full clip.',
    ),
    t(
      '상태 영상은 30초씩 분할합니다. 마지막 조각도 포함합니다.',
      'Split status videos into 30-second clips including the final remainder.',
    ),
    t(
      '가릴 곳을 단색으로 덮거나 단순한 배경의 주변 색으로 채울 수 있습니다.',
      'Mask a fixed rectangle throughout your own footage.',
    ),
  ],
  action: t('영상 내보내기', 'Export video'),
  options: [
    {
      id: 'codec',
      type: 'select',
      label: t('저장 형식', 'Codec'),
      choices: [
        ['avc', 'MP4 · H.264'],
        ['vp8', 'WebM · VP8'],
        ['vp9', 'WebM · VP9'],
        ['av1', 'WebM · AV1'],
      ],
    },
    num('size', t('최대 너비 (px)', 'Maximum width (px)'), 16, 7680, 1920),
    num('bitrate', t('영상 비트 전송률 (kbps)', 'Bitrate (kbps)'), 100, 80000, 2500),
    {
      id: 'fps',
      type: 'select',
      label: t('초당 프레임', 'Frames per second'),
      choices: [0, 12, 24, 25, 30, 50, 60, 90, 120].map((n) => [n, n ? String(n) : t('원본', 'Original')]),
    },
    num('start', t('시작 (초)', 'Start (s)'), 0, 86400, 0),
    num('end', t('종료 (0은 끝까지)', 'End (0 for full clip)'), 0, 86400, 0),
    { id: 'split', type: 'check', label: t('여러 조각으로 나누기', 'Split into clips') },
    num('seconds', t('조각 길이 (초)', 'Clip length (s)'), 1, 3600, 30, (o) => o.split),
    { id: 'mute', type: 'check', label: t('소리 없애기', 'Mute') },
    { id: 'caption', type: 'text', label: t('하단 문구 (선택)', 'Bottom caption (optional)') },
    { id: 'mask', type: 'check', label: t('로고·날짜 영역 가리기', 'Cover a logo or date') },
    num('x', t('왼쪽부터 (%)', 'Left (%)'), 0, 99, 75, mask),
    num('y', t('위부터 (%)', 'Top (%)'), 0, 99, 0, mask),
    num('w', t('너비 (%)', 'Width (%)'), 1, 100, 25, mask),
    num('h', t('높이 (%)', 'Height (%)'), 1, 100, 15, mask),
    {
      id: 'repair',
      type: 'check',
      label: t('주변 색으로 채우기 (단순 배경)', 'Interpolate nearby colors (plain backgrounds)'),
      showIf: mask,
    },
    {
      id: 'color',
      type: 'color',
      label: t('가림색', 'Mask color'),
      default: '#000000',
      showIf: (o) => o.mask && !o.repair,
    },
  ],
  note: t(
    '코덱은 기기 지원에 따라 다릅니다. 큰 결과는 도구를 떠나기 전에 저장하세요.',
    'Codecs depend on your device. Download large exports before leaving.',
  ),
  run: transcode,
};
