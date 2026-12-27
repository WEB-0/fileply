import { english } from '../lang.js';
import { acceptFor } from '../core/file-actions.js';
import { baseName, extOf, UserError } from '../core/files.js';
import { workerTask } from '../core/task.js';

export default {
  accept: acceptFor('model-convert'),
  dropHint: 'STEP · IGES · BREP · STL · OBJ · PLY',
  action: english ? 'Convert model' : '모델 변환',
  options: [
    { id: 'format', type: 'seg', label: english ? 'Output' : '저장 형식', choices: [['stl','STL'], ['obj','OBJ'], ['ply','PLY']] },
  ],
  note: english ? 'Triangle surfaces only. Materials and design history are lost. CAD dimensions use mm. Check the scale before printing.' :
    '삼각형 표면만 저장합니다. 색·재질·설계 이력은 빠지며 CAD는 mm 기준입니다. 출력 전 크기를 확인하세요.',
  async run({ files: [file], opts, ctx }) {
    if (file.size > 64 * 1024 ** 2) throw new UserError(english ? 'Choose a model up to 64 MB.' : '64MB 이하의 모델을 선택하세요.');
    const { blob, count } = await workerTask(new URL('./model-worker.js', import.meta.url),
      { file, ext: extOf(file.name), format: opts.format }, ctx);
    return { name: baseName(file.name) + '.' + opts.format, blob, note: count.toLocaleString() + (english ? ' triangles' : '개 삼각형') };
  },
};
