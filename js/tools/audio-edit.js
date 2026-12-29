import { clipPreview } from './_clip-preview.js';
import { english } from '../lang.js';
import { acceptFor } from '../core/file-actions.js';
import { baseName, UserError } from '../core/files.js';
import { workerTask } from '../core/task.js';
const t = (k, e) => (english ? e : k);
const bands = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const slider = (id, label, min, max, value, showIf) => ({
  id,
  type: 'range',
  label,
  min,
  max,
  default: value,
  step: 1,
  showIf,
});
const video = (o) => o.format === 'mp4';
export default {
  accept: acceptFor('media-convert'),
  rawFiles: true,
  preview: args => clipPreview(args),
  dropHint: 'MP3 · WAV · MP4 · WebM · FLAC · AAC',
  action: t('소리 편집하기', 'Process sound'),
  help: [
    t(
      '원하는 구간과 재생 속도를 고르세요. 종료 0은 끝까지입니다.',
      'Select time and speed. End at zero keeps the rest.',
    ),
    t(
      '스테레오의 가운데 소리를 줄이거나 양쪽에 공통된 소리를 모읍니다. 독립 음원 분리는 아닙니다.',
      'Subtract stereo channels to reduce centered sounds or mix to mono to emphasize them. Results depend on the mix.',
    ),
    t('MP4는 영상과 소리의 속도를 함께 바꿉니다.', 'MP4 keeps picture and sound in sync when changing speed.'),
  ],
  options: [
    {
      id: 'format',
      type: 'seg',
      label: t('출력', 'Output'),
      choices: [
        ['wav', 'WAV'],
        ['mp3', 'MP3'],
        ['mp4', 'MP4'],
      ],
    },
    ...['start', 'end'].map((id, i) => ({
      id,
      type: 'number',
      label: i ? t('종료 (초)', 'End (s)') : t('시작 (초)', 'Start (s)'),
      min: 0,
      max: 86400,
      step: 0.01,
      default: 0,
    })),
    ...[
      ['fadeIn', t('페이드 인 길이 (초)', 'Fade in (s)')],
      ['fadeOut', t('페이드 아웃 길이 (초)', 'Fade out (s)')],
      ['fadeStart', t('페이드 아웃 시작 (결과 기준 초)', 'Start fade out (output seconds)')],
    ].map(([id, label]) => ({
      id,
      label,
      type: 'number',
      min: 0,
      max: 86400,
      step: 0.1,
      default: 0,
      showIf: (o) => id !== 'fadeStart' || o.fadeOut > 0,
    })),
    slider('speed', t('속도 (%)', 'Speed (%)'), 50, 200, 100),
    slider('gain', t('음량 (%)', 'Volume (%)'), 0, 500, 100),
    slider('bass', t('저음 (dB)', 'Bass (dB)'), -12, 18, 0),
    {
      id: 'channel',
      type: 'select',
      label: t('스테레오', 'Stereo'),
      choices: [
        ['keep', t('유지', 'Keep')],
        ['side', t('중앙음 줄이기 · 반주', 'Reduce center · karaoke')],
        ['mono', t('좌우 합치기', 'Mono sum')],
        ['left', t('왼쪽만', 'Left only')],
        ['right', t('오른쪽만', 'Right only')],
      ],
    },
    {
      id: 'fx',
      type: 'select',
      label: t('효과', 'Effect'),
      choices: [
        ['off', t('없음', 'None')],
        ['echo', t('메아리', 'Echo')],
        ['radio', t('전화기', 'Telephone')],
        ['tremolo', t('떨림', 'Tremolo')],
        ['reverse', t('거꾸로', 'Reverse')],
      ],
    },
    { id: 'noise', type: 'check', label: t('배경 잡음 줄이기', 'Reduce background noise') },
    {
      id: 'silence',
      type: 'check',
      label: t('무음 구간 지우기', 'Cut silence'),
      showIf: (o) => !(o.replace && o.track && video(o)),
    },
    slider(
      'threshold',
      t('무음 기준 (dB)', 'Silence threshold (dB)'),
      -70,
      -15,
      -40,
      (o) => o.silence && !(o.replace && o.track && video(o)),
    ),
    { id: 'equalize', type: 'check', label: t('10밴드 이퀄라이저', '10-band equalizer') },
    ...bands.map((f) => slider('band' + f, f + ' Hz · dB', -12, 12, 0, (o) => o.equalize)),
    { id: 'track', type: 'file', accept: 'audio/*', label: t('추가 음원 (선택)', 'Mix in audio (optional)') },
    {
      id: 'replace',
      type: 'check',
      label: t('원본 음원 교체 (무음 영상 포함)', 'Replace soundtrack (including silent video)'),
      showIf: (o) => o.track && video(o),
    },
    slider('level', t('추가 음량 (%)', 'Mix level (%)'), 1, 150, 35, (o) => !!o.track),
  ],
  note: t(
    '무음은 기준보다 낮은 구간을 잘라냅니다. 짧은 파일로 먼저 들어 보세요.',
    'Silence removal cuts quiet sections. Preview the result before sharing.',
  ),
  async run({ files: [file], opts: o, ctx, progress }) {
    if (o.end && o.end <= o.start)
      throw new UserError(t('종료는 시작보다 커야 합니다.', 'End must follow start.'));
    const filters = [];
    if (o.channel !== 'keep')
      filters.push(
        'pan=mono|c0=' + { side: '0.5*c0-0.5*c1', mono: '0.5*c0+0.5*c1', left: 'c0', right: 'c1' }[o.channel],
      );
    if (o.noise) filters.push('afftdn=nf=-25');
    if (o.speed !== 100) filters.push('atempo=' + o.speed / 100);
    if (o.bass) filters.push('bass=g=' + o.bass);
    for (const f of bands)
      if (o.equalize && o['band' + f]) filters.push('equalizer=f=' + f + ':t=o:w=1:g=' + o['band' + f]);
    if (o.fx !== 'off')
      filters.push(
        {
          echo: 'aecho=0.8:0.7:180:0.35',
          radio: 'highpass=f=450,lowpass=f=3400',
          tremolo: 'tremolo=f=6:d=0.7',
          reverse: 'areverse',
        }[o.fx],
      );
    if (o.fadeIn > 0) filters.push('afade=t=in:st=0:d=' + o.fadeIn);
    if (o.fadeOut > 0) filters.push('afade=t=out:st=' + o.fadeStart + ':d=' + o.fadeOut);
    filters.push('volume=' + o.gain / 100);
    const { bytes } = await workerTask(
      new URL('./media-worker.js?v=2', import.meta.url),
      { file, opts: { ...o, rate: 192, studio: true, filters: filters.join(','), video: video(o) } },
      ctx,
      1200000,
      (n) => progress(n, t('소리 처리 중', 'Processing audio')),
    );
    return { name: baseName(file.name) + '-mix.' + o.format, bytes };
  },
};
