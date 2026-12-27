import { t, h, fill, panel, row, layout, btn, check, field, hint } from './_studio.js';
import { lib } from '../core/libs.js';
import { download, extOf, UserError, isImageFile } from '../core/files.js';
import { newCanvas, fileToCanvas, canvasBlob } from '../core/image.js';

async function textOf(file) {
  if (file.size > 40 * 1024 ** 2)
    throw new UserError(t('40MB 이하의 파일을 선택하세요.', 'Choose files under 40 MB.'));
  const ext = extOf(file.name);
  if (ext === 'pdf')
    return (await (await import('./pdf-to-text.js')).default.run({ files: [file], opts: {}, progress() {} })).text;
  if (['hwp', 'hwpx'].includes(ext))
    return (await (await import('./hwp-to-pdf.js')).default.run({ files: [file], opts: { output: 'txt' } })).text;
  if (ext === 'docx')
    return (await (await lib.mammoth()).extractRawText({ arrayBuffer: await file.arrayBuffer() })).value;
  if (['xls', 'xlsx'].includes(ext)) {
    const XLSX = await lib.xlsx(),
      wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    return wb.SheetNames.map((s) => s + '\n' + XLSX.utils.sheet_to_csv(wb.Sheets[s])).join('\n');
  }
  return file.text();
}
export async function compareText(a, b, trim) {
  if (a.length + b.length > 2000000)
    throw new UserError(t('비교할 본문은 200만 자까지입니다.', 'Compare up to two million characters.'));
  const { diffLines } = await import('https://cdn.jsdelivr.net/npm/diff@8.0.2/+esm');
  const lines = diffLines(a.replaceAll('\r\n', '\n'), b.replaceAll('\r\n', '\n'), {
    ignoreWhitespace: trim,
    timeout: 3000,
    maxEditLength: 20000,
  });
  if (!lines) throw new UserError(t('범위를 줄여 주세요.', 'Choose a smaller range.'));
  return lines;
}
export function diffImage(a, b, threshold) {
  const w = Math.max(a.width, b.width),
    h = Math.max(a.height, b.height);
  const out = newCanvas(w, h),
    g = out.getContext('2d', { willReadFrequently: true });
  const data = (c) => {
    g.clearRect(0, 0, w, h);
    g.drawImage(c, 0, 0);
    return g.getImageData(0, 0, w, h);
  };
  const first = data(a),
    d = first.data,
    e = data(b).data;
  let count = 0;
  for (let i = 0; i < d.length; i += 4) {
    const diff = Math.max(...[0, 1, 2, 3].map((j) => Math.abs(d[i + j] - e[i + j])));
    if (diff > threshold) {
      count++;
      d[i] = 234;
      d[i + 1] = 52;
      d[i + 2] = 42;
      d[i + 3] = 255;
    } else d[i + 3] *= 0.25;
  }
  g.putImageData(first, 0, 0);
  return { out, count };
}
export default {
  help: [
    t('글을 붙여넣거나 두 파일을 선택하세요.', 'Paste text or choose two files.'),
    t(
      '문서는 본문을, 사진은 좌측 상단을 맞춘 화소를 비교합니다.',
      'Compares document text or image pixels aligned at the upper left.',
    ),
  ],
  mount(root, ctx) {
    const output = panel(),
      trim = check('앞뒤 공백 무시', 'Ignore surrounding spaces'),
      threshold = h('input', { class: 'inp', type: 'number', min: 0, max: 255, value: 10 });
    let initial = ctx.initialFiles || [];
    const inputs = [0, 1].map((i) => {
      const picker = h('input', { type: 'file', style: { maxWidth: '100%' } }),
        text = h('textarea', {
          class: 'inp',
          rows: 8,
          spellcheck: false,
          placeholder: t('또는 글 붙여넣기', 'Or paste text'),
        });
      const label = h('span', { class: 'diff-initial', hidden: !initial[i], style: { overflowWrap:'anywhere' } }, initial[i]?.name);
      picker.addEventListener('change', () => { label.hidden = !!picker.files.length || !initial[i]; });
      return { picker, label, text, view: panel(field(i ? t('수정본', 'After') : t('원본', 'Before'), picker), label, text) };
    });
    const compare = btn(
      t('비교하기', 'Compare'),
      async () => {
        const files = inputs.map((v, i) => v.picker.files[0] || initial[i]);
        fill(output, '…');
        try {
          if (files.some((f) => f && isImageFile(f))) {
            if (!files.every((f) => f && isImageFile(f)))
              throw Error(t('이미지 두 장을 선택하세요.', 'Choose two images.'));
            const [a, b] = await Promise.all(files.map((f) => fileToCanvas(f, { maxSide: 3600 })));
            const { out, count } = diffImage(a, b, +threshold.value);
            out.style.maxWidth = '100%';
            fill(
              output,
              hint(
                count + t('개 화소가 다릅니다. 최대 변 3600px 기준입니다.', ' changed pixels at up to 3600 px.'),
              ),
              out,
              btn(t('그림 저장', 'Save image'), async () =>
                download(await canvasBlob(out, 'image/png'), 'changes.png'),
              ),
            );
            return;
          }
          const [a, b] = await Promise.all(inputs.map((v, i) => (files[i] ? textOf(files[i]) : v.text.value)));
          const parts = await compareText(a, b, trim.input.checked);
          let added = 0,
            removed = 0,
            patch = '';
          const pre = h('pre', {
            style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: '62vh', overflow: 'auto' },
          });
          for (const p of parts) {
            if (p.added) added += p.count;
            if (p.removed) removed += p.count;
            const marker = p.added ? '+ ' : p.removed ? '- ' : '  ';
            const s = p.value.replace(/^(.+)/gm, marker + '$1') + (p.value.endsWith('\n') ? '' : '\n');
            pre.append(
              h(
                'span',
                { style: { background: p.added ? '#70b88c40' : p.removed ? '#e88b8040' : 'transparent' } },
                s,
              ),
            );
            patch += s;
          }
          fill(
            output,
            row(
              h('strong', null, '+ ' + added + '    − ' + removed),
              btn(t('비교 결과 받기', 'Save report'), () => download(new Blob([patch]), 'changes.txt')),
            ),
            pre,
          );
        } catch (e) {
          fill(output, e.message);
        }
      },
      true,
    );
    const reset = btn(t('비우기', 'Clear'), () => {
      initial = [];
      for (const { picker, label, text } of inputs) {
        label.hidden = true;
        label.textContent = '';
        picker.value = text.value = '';
      }
      fill(output);
    });
    fill(
      root,
      h(
        'div',
        { class: 'form' },
        h(
          'div',
          {
            style: {
              display: 'grid',
              gap: '14px',
              gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,300px),1fr))',
            },
          },
          inputs.map((v) => v.view),
        ),
        hint('PDF · HWP · HWPX · Word · Excel · TXT · JPG · PNG'),
        row(trim.label, field(t('그림 허용 오차', 'Pixel tolerance'), threshold), compare, reset),
        output,
      ),
    );
  },
};
