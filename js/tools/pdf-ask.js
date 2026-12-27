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
      (p) => progress(p, t('의미 검색 중', 'Semantic search')),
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
        placeholder: t('예산은 얼마인가요?', 'What is the budget?'),
        maxLength: 300,
      }),
      ai = h('input', { type: 'checkbox' });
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
            t('AI 의미 검색 · 첫 사용 때 약 120MB 다운로드', 'AI semantic search · about 120 MB on first use'),
          ),
          h(
            'p',
            { class: 'hint' },
            t(
              '원문을 인용합니다. AI는 키워드 순으로 최대 96개 단락을 다시 비교합니다.',
              'Answers quote the PDF. AI compares up to 96 keyword-ranked passages.',
            ),
          ),
          ask,
        ),
        log,
      ),
    );
    if (ctx.initialFiles?.length) select(ctx.initialFiles);
  },
};
