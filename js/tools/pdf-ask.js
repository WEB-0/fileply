import { english } from '../lang.js';
import { openDoc, pageText } from '../core/pdf.js';
import { UserError, baseName, describeError } from '../core/files.js';
import { workerTask } from '../core/task.js';
import { h, fill } from '../core/dom.js';
import { dropzone } from '../core/ui.js';
const t = (k, e) => (english ? e : k);
const saved = new WeakMap();
async function read(file, progress) {
  if (saved.has(file)) return saved.get(file);
  const doc = await openDoc(file),
    chunks = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      progress(n / doc.numPages, n + ' / ' + doc.numPages);
      const s = (await pageText(doc, n)).replace(/\s+/g, ' ').trim();
      for (let i = 0; i < s.length; i += 310) chunks.push({ page: n, text: s.slice(i, i + 380) });
    }
  } finally {
    doc.destroy();
  }
  if (!chunks.length)
    throw new UserError(t('스캔한 문서는 OCR을 먼저 실행하세요.', 'Use OCR on a scanned PDF first.'));
  saved.set(file, chunks);
  return chunks;
}
export async function answer({ files: [file], opts, ctx, progress }) {
  const question = opts.question?.trim(),
    words = question?.toLowerCase().match(/[\p{L}\p{N}]+/gu);
  if (!words?.length) throw new UserError(t('질문을 입력하세요.', 'Enter a question.'));
  const terms = [
    ...new Set(words.map((s) => s.replace(/(?<=[가-힣]{2})(은|는|을|를|이|가|인가요|에서|의)$/u, ''))),
  ].slice(0, 24);
  const parts = (await read(file, progress))
    .map((p) => {
      const line = p.text.toLowerCase();
      const rank = (line.includes(question.toLowerCase()) ? 4 : 0) + terms.reduce((n, s) => n + (line.includes(s) ? 1 : 0), 0);
      return { ...p, rank };
    })
    .sort((a, b) => b.rank - a.rank);
  let matches = parts.filter((x) => x.rank);
  if (opts.ai) {
    const pool = parts.slice(0, 96);
    const { scores } = await workerTask(
      new URL('./local-model-worker.js', import.meta.url),
      { question, texts: pool.map((p) => p.text) },
      ctx,
      600000,
      (p) => progress(p, p <= 0.5 ? t('문장 비교 파일 준비 중', 'Preparing language data') : t('문장 비교 중', 'Comparing passages')),
    );
    matches = pool.map((x, i) => ({ ...x, score: scores[i] })).sort((a, b) => b.score - a.score);
  }
  const result = matches
    .slice(0, 4)
    .map((p) => '[' + t(p.page + '쪽', 'p. ' + p.page) + '] ' + p.text)
    .join('\n\n');
  return {
    name: baseName(file.name) + '-quotes.txt',
    text: result || t('일치하는 문장이 없습니다.', 'No matching passage.'),
  };
}
export default {
  help: [
    t(
      'AI 검색은 단어가 많이 일치하는 순서로 최대 96개 단락을 골라 질문과 뜻이 가까운 순으로 정렬합니다.',
      'AI ranks up to 96 keyword-selected passages by how closely their meaning matches the question.',
    ),
    t(
      '문서에서 답이 나올 만한 문장을 인용하고 원본 쪽 번호를 표시합니다.',
      'Look up passages and cite original page numbers.',
    ),
    t('선택한 파일과 질문은 이 탭에만 보관합니다.', 'Files and questions stay in this tab.'),
  ],
  run: answer,
  mount(root, ctx) {
    let file,
      version = 0;
    const log = h('div', { class: 'form', 'aria-live': 'polite' }),
      status = h('p', { class: 'hint' }),
      question = h('input', {
        class: 'inp',
        'aria-label': t('PDF에 대한 질문','Question about this PDF'),
        placeholder: t('예산은 얼마인가요?', 'What is the budget?'),
        maxLength: 300,
      }),
      ai = h('input', { type: 'checkbox', 'aria-describedby': 'search-mode' });
    const hint = h('p', { class: 'hint', id: 'search-mode', role: 'status' });
    function describeMode() {
      hint.textContent = ai.checked
        ? t(
            '처음 찾을 때 브라우저가 문장 비교용 파일을 약 135MB 받습니다. 캐시가 남아 있으면 다시 사용합니다. PDF와 질문은 사용자의 기기에서만 처리합니다.',
            'Your first AI search downloads about 135 MB of language data. The browser reuses cached files. Your PDF and question stay on this device.',
          )
        : t(
            '기본 검색은 AI 파일을 받지 않고 질문에 쓴 단어가 있는 원문과 쪽 번호를 보여줍니다.',
            'Basic search quotes passages containing your keywords and shows page numbers. It downloads no AI model.',
          );
    }
    ai.onchange = describeMode;
    describeMode();
    const ask = h(
      'button',
      { class: 'btn btn-primary', type: 'submit', disabled: true },
      t('원문에서 찾기', 'Find evidence'),
    );
    function select(files) {
      file = files[0];
      version++;
      status.textContent = file.name;
      ask.disabled = false;
      fill(log);
    }
    async function send(e) {
      e.preventDefault();
      if (!file || ask.disabled) return;
      const key = version,
        q = question.value;
      ask.disabled = true;
      try {
        const result = await answer({
          files: [file],
          opts: { question: q, ai: ai.checked },
          ctx,
          progress: (p, s) => {
            if (key === version) status.textContent = s;
          },
        });
        if (key !== version) return;
        log.prepend(
          h(
            'article',
            { class: 'panel', style: { padding: '18px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } },
            h('strong', null, q),
            h('p', null, result.text),
          ),
        );
        question.value = '';
        status.textContent = file.name;
      } catch (err) {
        if (key === version) status.textContent = describeError(err);
      } finally {
        if (key === version) ask.disabled = false;
      }
    }
    fill(
      root,
      h(
        'div',
        { class: 'form' },
        dropzone({ accept: '.pdf', compact: true, onFiles: select }),
        h(
          'form',
          { class: 'form', onsubmit: send },
          status,
          question,
          h(
            'label',
            null,
            ai,
            ' ',
            t('AI로 뜻이 비슷한 문장도 찾기', 'Include passages with a similar meaning using AI'),
          ),
          hint,
          ask,
        ),
        log,
      ),
    );
    if (ctx.initialFiles?.length) select(ctx.initialFiles);
  },
};
