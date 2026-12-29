import { english } from '../lang.js';
import { acceptFor } from '../core/file-actions.js';
import { baseName, UserError } from '../core/files.js';
import { largeVideo, warnLarge } from './_video-size.js';
import { workerTask } from '../core/task.js';

const audio = ['mp3', 'm4a', 'wav', 'flac', 'ogg'];
const video = ['mp4', 'webm', 'gif'];
const isAudio = (o) => audio.includes(o.format);
const mime = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  gif: 'image/gif',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
};

export default {
  help: english ? [
    "Choose MP4 or WebM for a short video. GIF is silent at 12 frames per second.",
    "To extract a soundtrack or convert an audio file, choose an audio format such as MP3.",
    "Stay on this tool while it runs. The first conversion downloads the engine.",
  ] : [
    "짧은 영상을 넣고 MP4 또는 WebM을 고르세요. GIF는 초당 12장의 무음 영상입니다.",
    "소리만 필요하면 MP3 등 오디오 형식을 고르세요. 오디오 파일도 다른 음성 형식으로 바꿀 수 있습니다.",
    "변환하는 동안 이 도구를 열어 두세요. 처음에는 엔진을 내려받습니다.",
  ],
  rawFiles: true,
  accept: acceptFor('media-convert'),
  dropHint: english ? 'Video and audio' : '영상과 오디오',
  action: english ? 'Convert file' : '미디어 변환',
  options: [
    {
      id: 'format',
      type: 'select',
      label: english ? 'Output' : '저장 형식',
      default: 'mp3',
      choices: [...video, ...audio].map((f) => [
        f,
        { mp4: 'MP4 · H.264', webm: 'WebM · VP8', gif: 'GIF · 12 fps' }[f] || f.toUpperCase(),
      ]),
    },
    {
      id: 'size',
      type: 'select',
      label: english ? 'Maximum width' : '최대 너비',
      default: 1280,
      choices: [480, 720, 1280, 1920].map((n) => [n, n + ' px']),
      showIf: (o) => !isAudio(o),
    },
    {
      id: 'mute',
      type: 'check',
      label: english ? 'Remove audio' : '소리 제거',
      showIf: (o) => ['mp4', 'webm'].includes(o.format),
    },
    {
      id: 'rate',
      type: 'seg',
      label: english ? 'Audio bitrate (kbps)' : '음질 (kbps)',
      default: 192,
      choices: [96, 128, 192, 256].map((n) => [n, String(n)]),
      showIf: (o) => ['mp3', 'm4a', 'ogg'].includes(o.format),
    },
  ],
  note: english
    ? 'Choose an audio format to extract sound. GIF is silent. The first conversion loads about 31 MB. Leaving this tool stops conversion.'
    : '소리만 추출하려면 오디오 형식을 선택하세요. GIF는 무음입니다. 처음에 엔진 약 31MB를 받고 다른 도구로 이동하면 변환이 멈춥니다.',
  async run({ files: [file], opts, ctx, progress }) {
    if (largeVideo(file) && ['mp4','webm'].includes(opts.format)) {
      const { transcode } = await import('./video-edit.js');
      return transcode({ files:[file], opts:{...opts,codec:opts.format==='mp4'?'avc':'vp8'}, ctx, progress });
    }
    if (largeVideo(file)) await warnLarge(file);
    progress(null, english ? 'Loading media engine…' : '미디어 엔진을 불러오는 중…');
    const { bytes } = await workerTask(
      new URL('./media-worker.js?v=2', import.meta.url),
      { file, opts },
      ctx,
      620000,
      (n) => progress(n, english ? 'Converting…' : '변환 중…'),
    );
    return { name: baseName(file.name) + '.' + opts.format, blob: new Blob([bytes], { type: mime[opts.format] }) };
  },
};
