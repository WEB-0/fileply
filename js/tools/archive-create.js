import { streamZip, chooseZip, deflateAvailable } from '../core/disk-zip.js';
import { english, localize } from '../lang.js';
import { baseName, outputNames, UserError } from '../core/files.js';
import { workerTask } from '../core/task.js';

export const archiveFormats = [
  ['zip', 'ZIP'],
  ['7z', '7Z'],
  ['tar', 'TAR'],
];
export async function pack({ files, opts, ctx }, open = false) {
  if (files.length > 1000 || files.reduce((sum, f) => sum + f.size, 0) > 96 * 1024 ** 2)
    throw new UserError(
      english ? 'Use up to 1,000 files and 96 MB total.' : '파일 1,000개, 합계 96MB까지만 넣어 주세요.',
    );
  const { outputs, blob } = await workerTask(
    new URL('./archive-worker.js', import.meta.url),
    { files, open, names: outputNames(files), format: opts.format },
    ctx,
  );
  if (outputs) return outputs;
  return { name: baseName(files[0].name) + '.' + opts.format, blob };
}

export default {
  help: english
    ? [
        'Choose files to pack. A number is added to duplicate names.',
        'Choose a format and select Create archive. TAR groups files without compressing them.',
      ]
    : [
        '묶을 파일을 선택하세요. 이름이 같으면 뒤에 번호를 붙입니다.',
        '압축 형식을 고르고 파일 묶기를 누르세요. TAR는 파일을 압축 없이 묶습니다.',
      ],
  accept: '',
  multiple: true,
  rawFiles: true,
  sortable: false,
  dropHint: english
    ? localize('Any files · 96 MB total for in-memory archives')
    : '모든 파일 · 일반 압축은 합계 96MB까지',
  canStop: true,
  async saveDirect({ files, opts, progress, ctx, signal }) {
    if (opts.format !== 'disk') return false;
    const handle = await chooseZip(baseName(files[0].name) + '.zip');
    await streamZip(
      files.map((blob) => ({ name: blob.name, blob })),
      handle,
      {
        progress,
        signal,
        compress: !!opts.deflate && deflateAvailable(),
        active: () => ctx.active !== false,
      },
    );
    return true;
  },
  options: [
    {
      id: 'format',
      type: 'seg',
      label: english ? localize('Archive type') : '압축 형식',
      choices: [
        ...archiveFormats,
        ...(typeof globalThis.showSaveFilePicker === 'function'
          ? [['disk', english ? localize('ZIP to disk') : '대용량 ZIP']]
          : []),
      ],
    },
    ...(deflateAvailable()
      ? [
          {
            id: 'deflate',
            type: 'check',
            default: false,
            showIf: (o) => o.format === 'disk',
            label: english ? localize('Compress while writing') : '저장하면서 압축하기',
            hint: english
              ? localize('Useful for documents and text. Photos and video may take longer with little reduction.')
              : '문서·텍스트에 적합해요. 사진·영상은 시간이 더 걸리고 용량이 거의 줄지 않을 수 있어요.',
          },
        ]
      : []),
  ],
  note:
    typeof globalThis.showSaveFilePicker === 'function'
      ? english
        ? localize('ZIP to disk saves up to 10,000 files with optional compression. Pick a new name. Standard ZIP, TAR and 7Z accept 96 MB total.')
        : '대용량 ZIP은 파일 1만 개까지 디스크에 바로 저장해요. 새 파일명을 선택하세요. 일반 ZIP·TAR·7Z는 총 96MB까지예요.'
      : english
        ? 'TAR groups files without compression. Duplicate names are numbered.'
        : 'TAR는 용량을 줄이지 않고 파일을 묶습니다. 같은 이름에는 번호가 붙습니다.',
  action: english ? localize('Create archive') : '파일 묶기',
  run: (args) => pack(args),
};
