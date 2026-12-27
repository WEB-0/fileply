import { english } from '../lang.js';
import { acceptFor } from '../core/file-actions.js';
import { baseName, extOf, UserError } from '../core/files.js';
import { workerTask } from '../core/task.js';

export default {
  accept: acceptFor('model-convert'),
  help: english
    ? [
        'Choose a CAD file or a model made of triangles. Use a self-contained GLB or a single-model 3MF.',
        'STL, OBJ and PLY coordinates are treated as millimetres. GLB stores metres. Verify dimensions and orientation in the target app.',
      ]
    : [
        '설계 파일이나 삼각형으로 된 모델을 고르세요. GLB는 리소스가 내장된 파일, 3MF는 단일 모델을 지원합니다.',
        'STL·OBJ·PLY의 좌표는 mm, GLB는 m로 간주합니다. 출력 전 대상 프로그램에서 크기와 방향을 확인하세요.',
      ],
  dropHint: 'STEP · IGES · BREP · STL · OBJ · PLY · GLB · 3MF',
  action: english ? 'Convert model' : '모델 변환',
  options: [
    {
      id: 'format',
      type: 'select',
      label: english ? 'Output' : '저장 형식',
      choices: [
        ['stl', 'STL'],
        ['obj', 'OBJ'],
        ['ply', 'PLY'],
        ['glb', 'GLB'],
        ['3mf', '3MF'],
      ],
    },
  ],
  note: english
    ? 'Triangle surfaces only. Materials and design history are lost. CAD dimensions use mm. Check the scale before printing.'
    : '삼각형 표면만 저장합니다. 색·재질·설계 이력은 빠지며 CAD는 mm 기준입니다. 출력 전 크기를 확인하세요.',
  async run({ files: [file], opts, ctx }) {
    if (file.size > 64 * 1024 ** 2)
      throw new UserError(english ? 'Choose a model up to 64 MB.' : '64MB 이하의 모델을 선택하세요.');
    const ext = extOf(file.name);
    const meshes = ext === '3mf' ? await (await import('./_3mf.js')).read3MF(file) : null;
    const { blob, count } = await workerTask(
      new URL('./model-worker.js', import.meta.url),
      { file, ext, meshes, format: opts.format },
      ctx,
    );
    return {
      name: baseName(file.name) + '.' + opts.format,
      blob,
      note: count.toLocaleString() + (english ? ' triangles' : '개 삼각형'),
    };
  },
};
