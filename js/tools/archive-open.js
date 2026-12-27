import { english } from '../lang.js';
import { acceptFor } from '../core/file-actions.js';
import { archiveFormats, pack } from './archive-create.js';

export default {
  help: english ? [
    "Choose a single unencrypted archive.",
    "Separate files are numbered when names overlap. Repack as ZIP, 7Z or TAR to keep directories.",
  ] : [
    "암호 없는 압축 파일 하나를 고르세요.",
    "개별 파일로 풀면 같은 이름에 번호가 붙습니다. 폴더가 필요하면 ZIP·7Z·TAR 중 하나로 다시 묶으세요.",
  ],
  accept: acceptFor('archive-open'),
  dropHint: 'ZIP · 7Z · RAR · TAR',
  options: [
    {
      id: 'format',
      type: 'select',
      label: english ? 'Output' : '저장 방식',
      choices: [['extract', english ? 'Separate files' : '개별 파일로 풀기'], ...archiveFormats],
    },
  ],
  note: english
    ? 'Keep folders by choosing an archive format. Up to 96 MB input, 128 MB unpacked and 1,000 entries. No encrypted or split archives.'
    : '폴더를 유지하려면 압축 형식을 고르세요. 입력 96MB, 풀어서 128MB, 1,000개까지입니다. 암호·분할 압축은 지원하지 않습니다.',
  action: english ? 'Process archive' : '압축 파일 처리',
  run: (args) => pack(args, true),
};
