import { english } from '../lang.js';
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
  help: english ? [
    "Choose files to pack. A number is added to duplicate names.",
    "Choose a format and select Create archive. TAR groups files without compressing them.",
  ] : [
    "묶을 파일을 선택하세요. 이름이 같으면 뒤에 번호를 붙입니다.",
    "압축 형식을 고르고 파일 묶기를 누르세요. TAR는 파일을 압축 없이 묶습니다.",
  ],
  accept: '',
  multiple: true,
  rawFiles: true,
  sortable: false,
  dropHint: english ? 'Any files · 96 MB total' : '모든 파일 · 합계 96MB까지',
  options: [{ id: 'format', type: 'seg', label: english ? 'Archive type' : '압축 형식', choices: archiveFormats }],
  note: english
    ? 'TAR groups files without compression. Duplicate names are numbered.'
    : 'TAR는 용량을 줄이지 않고 파일을 묶습니다. 같은 이름에는 번호가 붙습니다.',
  action: english ? 'Create archive' : '파일 묶기',
  run: (args) => pack(args),
};
