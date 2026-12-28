import { english } from '../lang.js';
import { workerTask } from '../core/task.js';
import { acceptFor } from '../core/file-actions.js';
import { baseName, UserError } from '../core/files.js';
const t = (k, e) => (english ? e : k);
const timestamp = (s, vtt) => {
  const ms = Math.round(Math.max(0, s) * 1000);
  const h = Math.floor(ms / 3600000);
  return (
    String(h).padStart(2, '0') +
    ':' +
    new Date(ms).toISOString().slice(14, 19) +
    (vtt ? '.' : ',') +
    String(ms % 1000).padStart(3, '0')
  );
};
export function subtitles(chunks, duration, vtt) {
  return (
    (vtt ? 'WEBVTT\n\n' : '') +
    chunks
      .filter((c) => c.text.trim())
      .map((c, i) => {
        const a = c.timestamp[0] ?? 0,
          b = c.timestamp[1] ?? duration;
        return (
          i +
          1 +
          '\n' +
          timestamp(a, vtt) +
          ' --> ' +
          timestamp(Math.min(duration, b), vtt) +
          '\n' +
          c.text.trim().replace(/[<>]/g, '') +
          '\n'
        );
      })
      .join('\n')
  );
}
export default {
  accept: acceptFor('media-convert'),
  rawFiles: true,
  dropHint: t(
    'MP4 · WAV · MP3 · WebM ｜ 처음 자막을 만들 때 음성 인식 파일 약 44MB 다운로드',
    'MP4 · WAV · MP3 · WebM · First transcription downloads about 44 MB of speech data',
  ),
  help: [
    t('녹음이나 동영상을 선택하고 말하는 언어를 지정하세요.', 'Choose a recording and its spoken language.'),
    t(
      'Whisper Tiny가 사용자의 기기에서 음성을 인식합니다. 시간과 내용은 확인하세요.',
      'Whisper Tiny runs on device. Review timestamps and wording.',
    ),
  ],
  action: t('자막 만들기', 'Transcribe'),
  options: [
    {
      id: 'language',
      type: 'select',
      label: t('언어', 'Language'),
      default: english ? 'english' : 'korean',
      choices: [
        ['korean', '한국어'],
        ['english', 'English'],
        ['japanese', '日本語'],
        ['chinese', '中文'],
        ['spanish', 'Español'],
        ['hindi', 'हिन्दी'],
      ],
    },
    {
      id: 'format',
      type: 'seg',
      label: t('저장 형식', 'Format'),
      choices: [
        ['srt', 'SRT'],
        ['vtt', 'WebVTT'],
      ],
    },
  ],
  note: t(
    '처음 자막을 만들 때 브라우저가 음성 인식 파일을 약 44MB 받습니다. 캐시가 남아 있으면 다시 사용합니다. 녹음과 영상은 사용자의 기기에서만 처리합니다.',
    'The first transcription downloads about 44 MB of speech data. The browser reuses cached files. Audio and video stay on this device.',
  ),
  async run({ files: [file], opts, progress, ctx }) {
    const decoder = new OfflineAudioContext(1, 1, 16000);
    const data = await decoder.decodeAudioData(await file.arrayBuffer());
    const audio = new Float32Array(data.length);
    for (let n = 0; n < data.numberOfChannels; n++) {
      const ch = data.getChannelData(n);
      for (let i = 0; i < ch.length; i++) audio[i] += ch[i] / data.numberOfChannels;
    }
    const { chunks } = await workerTask(
      new URL('./local-model-worker.js', import.meta.url),
      { audio, language: opts.language },
      ctx,
      1800000,
      (p) => progress(p, p <= 0.5 ? t('음성 인식 파일 준비 중', 'Preparing speech data') : t('자막 만드는 중', 'Transcribing')),
    );
    if (!chunks?.some((c) => c.text.trim()))
      throw new UserError(t('말소리를 찾지 못했습니다.', 'No speech detected.'));
    return {
      name: baseName(file.name) + '.' + opts.format,
      text: subtitles(chunks, data.duration, opts.format === 'vtt'),
    };
  },
};
