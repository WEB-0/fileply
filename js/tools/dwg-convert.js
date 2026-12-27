import { english } from '../lang.js';
import { acceptFor } from '../core/file-actions.js';
import { baseName, UserError } from '../core/files.js';
import { workerTask } from '../core/task.js';
import drawing from './drawing-convert.js';

export default {
  accept: acceptFor('dwg-convert'),
  dropHint: 'AutoCAD · DWG',
  help: english ? [
    'Choose a DWG drawing up to 16 MB. External references are not loaded.',
    'Choose DXF for editing. SVG, PNG and PDF only show the extracted lines.',
  ] : [
    '16MB 이하의 DWG 파일을 고르세요. 외부 참조 파일은 불러오지 않습니다.',
    '다시 편집하려면 DXF로 저장하세요. SVG·PNG·PDF에는 선 도면만 담깁니다.',
  ],
  options: [{ id: 'format', type: 'select', label: english ? 'Output' : '저장 형식',
    choices: [['dxf', 'DXF'], ['svg', 'SVG'], ['png', 'PNG'], ['pdf', 'PDF']] }],
  action: english ? 'Convert DWG' : '도면 변환',
  note: english ? 'Check dimensions and objects against the original. Image and PDF outputs show linework only.' :
    '치수와 객체는 원본과 대조하세요. 그림과 PDF에는 선 도면만 표시됩니다.',
  async run(args) {
    const file = args.files[0];
    if (file.size > 16 * 1024 ** 2) throw new UserError(english ? 'Choose a DWG up to 16 MB.' : '16MB 이하의 DWG를 선택하세요.');
    const { bytes } = await workerTask(new URL('./dwg-worker.js', import.meta.url), file, args.ctx);
    const name = baseName(file.name) + '.dxf';
    if (args.opts.format === 'dxf') return { name, bytes };
    return drawing.run({ ...args, files: [new File([bytes], name)] });
  },
};
