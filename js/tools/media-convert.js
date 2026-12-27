import { english } from '../lang.js';
import { acceptFor } from '../core/file-actions.js';
import { baseName, UserError } from '../core/files.js';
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
  accept: acceptFor('media-convert'),
  dropHint: english ? 'Short clips and audio · up to 200 MB' : '짧은 영상과 오디오 · 최대 200MB',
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
    if (file.size > 200 * 1024 ** 2)
      throw new UserError(english ? 'File exceeds 200 MB.' : '200MB 이하로 잘라서 넣어 주세요.');
    progress(null, english ? 'Loading media engine…' : '미디어 엔진을 불러오는 중…');
    const { bytes } = await workerTask(
      new URL('./media-worker.js', import.meta.url),
      { file, opts },
      ctx,
      620000,
      (n) => progress(n, english ? 'Converting…' : '변환 중…'),
    );
    return { name: baseName(file.name) + '.' + opts.format, blob: new Blob([bytes], { type: mime[opts.format] }) };
  },
};
