import { english } from '../lang.js';
import { acceptFor } from '../core/file-actions.js';
import { archiveFormats, pack } from './archive-create.js';

export default {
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
