import { t, h, fill, panel, row, layout, btn, check, field, hint } from './_studio.js';
import { lib } from '../core/libs.js';
import { decodeText, download, extOf, readBytes, readWorkbook, UserError, isImageFile } from '../core/files.js';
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
      wb = readWorkbook(XLSX, await readBytes(file));
    return wb.SheetNames.map((s) => s + '\n' + XLSX.utils.sheet_to_csv(wb.Sheets[s])).join('\n');
  }
  const bytes = await readBytes(file);
  try { return decodeText(bytes, { fatal: true }); }
  catch {
    throw new UserError(t('문자 인코딩을 확인할 수 없어요. UTF-8로 저장한 뒤 다시 비교하세요.',
      'Could not decode the text. Save the files as UTF-8 and compare again.'));
  }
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
    const initial = [...(ctx.initialFiles || [])], kept = ctx.modeDrafts?.get(ctx.id);
    if (initial.length === 1 && initial[0] === kept?.after) initial.unshift(null);
    let revision = 0;
    function invalidate() {
      revision++;
      fill(output);
    }
    output.setAttribute('aria-live','polite');
    threshold.required = true;
    if (kept?.threshold) threshold.value = kept.threshold;
    trim.input.checked = !!kept?.trim;
    threshold.addEventListener('input',invalidate);
    trim.input.addEventListener('change',invalidate);
    const inputs = [0, 1].map((i) => {
      const picker = h('input', { type: 'file', style: { maxWidth: '100%' } }),
        text = h('textarea', {
          class: 'inp',
          rows: 8,
          spellcheck: false,
          'aria-label':i ? t('수정본 글','After text') : t('원본 글','Before text'),
          oninput:invalidate,
          placeholder: t('또는 글 붙여넣기', 'Or paste text'),
        });
      const label = h('span', { class: 'diff-initial', hidden: !initial[i], style: { overflowWrap:'anywhere' } }, initial[i]?.name);
      const current = () => picker.files[0] || initial[i];
      const title = i ? t('수정본', 'After') : t('원본', 'Before');
      const toggle = h('button', { class:'btn btn-sm diff-switch', type:'button', onclick() {
        show(!text.hidden);
        if (!text.hidden) text.focus();
      } });
      function show(useFile) {
        const file = current();
        text.hidden = !!(useFile && file);
        toggle.hidden = !file;
        toggle.textContent = text.hidden ? t('글 붙여넣기','Use pasted text') : t('선택한 파일 사용','Use selected file');
        toggle.setAttribute('aria-label', title + ' · ' + toggle.textContent);
        label.hidden = !text.hidden || !!picker.files.length;
        invalidate();
      }
      picker.addEventListener('change', () => show(true));
      text.value = kept?.texts?.[i] ?? '';
      // Text stays in front only if no other file was chosen on the other tab.
      show(!kept?.pasted?.[i] || kept.files?.[i] !== (current() ?? null));
      return {
        text, current, pasted:() => !text.hidden, file:() => text.hidden ? current() : null,
        reset() {
          initial[i] = null;
          label.textContent = picker.value = text.value = '';
          show(false);
        },
        view:panel(field(title, picker), label, toggle, text),
      };
    });
    const compare = btn(
      t('비교하기', 'Compare'),
      async () => {
        const my = ++revision;
        const files = inputs.map(v => v.file());
        if (inputs.some((v, i) => !files[i] && !v.text.value.trim())) {
          fill(output, t('양쪽에 파일을 고르거나 글을 붙여넣으세요.', 'Choose a file or paste text on both sides.'));
          return;
        }
        fill(output, '…');
        try {
          if (files.some((f) => f && isImageFile(f))) {
            if (!files.every((f) => f && isImageFile(f)))
              throw Error(t('이미지 두 장을 선택하세요.', 'Choose two images.'));
            if (!threshold.reportValidity()) { fill(output); return; }
            const [a, b] = await Promise.all(files.map((f) => fileToCanvas(f, { maxSide: 3600 })));
            if (my !== revision) return;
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
          if (my !== revision) return;
          const parts = await compareText(a, b, trim.input.checked);
          if (my !== revision) return;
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
          if (my === revision) fill(output, e.message);
        }
      },
      true,
    );
    const reset = btn(t('비우기', 'Clear'), () => {
      inputs.forEach(input => input.reset());
    });
    ctx.shareForm?.(() => inputs.map(v => v.current()).filter(Boolean), () => ({ after: inputs[1].current() ?? null,
      files: inputs.map(v => v.current() ?? null), texts: inputs.map(v => v.text.value), pasted: inputs.map(v => v.pasted()), trim: trim.input.checked, threshold: threshold.value }));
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
