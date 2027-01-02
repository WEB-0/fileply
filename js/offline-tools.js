import { URLS } from './core/libs.js';
import { h, modal } from './core/dom.js';
import { english, localize } from './lang.js';

const t = (ko, en) => (english ? localize(en) : ko);
const tools = (list) => list.split(' ').map((id) => import.meta.resolve('./tools/' + id + '.js'));
const scope = new URL('../', import.meta.url);
const assets = (list) => list.map((path) => new URL(path, scope).href);
const modules = (list) => list.split(' ').map((id) => URLS[id]);

export function bundles() {
  return [
    {
      id: 'pdf',
      label: 'PDF · PowerPoint · Excel',
      mb: 5.2,
      help: t(
        '합치기, 나누기, 페이지 선택 편집, 이미지·Word·PPTX·Excel·TXT 내보내기',
        'Merge, split, organize, export to images, Word, PPTX, Excel and TXT',
      ),
      urls: [
        ...tools(
          'merge split organize _po-analysis _hwp-search pdf-to-image image-to-pdf image-to-hwpx _photo-slides pdf-to-pptx _ppt-edit _ppt-objects _ocr-languages _scan-reader pdf-to-xlsx _excel-values _ruled-grid _scan-table _scan-fills _level-page _ix-common _upright _cv-text _symbols pdf-to-docx pdf-to-text _pdf-text _pdf-pictures _text-export ebook-create _cv-print _batch _batch-limit',
        ),
        import.meta.resolve('./core/pdf-glyphs.js'),
        ...modules('pdfjs pdfjsWorker pdflib jszip pptx xlsx docx'),
        ...['Regular', 'Bold', 'Italic', 'BoldItalic'].map(
          (style) => URLS.pdfjsFonts + 'LiberationSans-' + style + '.ttf',
        ),
      ],
    },
    {
      id: 'word',
      label: 'HWP · HWPX · Word',
      mb: 37.4,
      help: t(
        '한글과 Word 상호 변환, 문서에서 PDF 만들기',
        'Convert between Hangul and Word, create PDFs from documents',
      ),
      urls: [
        ...tools(
          'word-batch _studio doc-to-pdf _cv-print ebook-create hwp-batch hwp-to-pdf _hwp-preview _hwp-review _hwp-word _hwp-search _hwp-text _text-export _batch _batch-limit pdf-to-hwpx _pdf-pictures image-to-pdf image-to-hwpx _cv-text _symbols',
        ),
        import.meta.resolve('./core/pdf-glyphs.js'),
        ...modules('rhwp rhwpWasm mammoth purify jszip docx pdflib fontkit hbSubset fontRegular fontBold'),
      ],
    },
    {
      id: 'ocr',
      label: t('글자 인식 · OCR', 'Text recognition · OCR'),
      mb: 18.6,
      help: t(
        '사진·스캔 PDF에서 한국어와 영어 읽기, 검색 가능한 PDF 만들기. PPTX·Excel 변환에는 PDF 도구도 설치하세요.',
        'Read Korean and English in pictures and scans or create searchable PDFs. Install the PDF tools too for PPTX and Excel export.',
      ),
      urls: [
        ...tools(
          'ocr image-ocr _im-util _ocr-languages _ocr-page _level-page _ix-common _upright _scan-reader _scan-table _scan-fills _ruled-grid _pdf-text _pdf-pictures _cv-text _text-export _cv-print _symbols',
        ),
        ...['pdf-limit', 'pdf-glyphs'].map((name) => import.meta.resolve(`./core/${name}.js`)),
        ...modules('tesseract pdfjs pdfjsWorker pdflib fontkit hbSubset fontRegular'),
        'https://cdn.jsdelivr.net/npm/tesseract.js@v5.1.1/dist/worker.min.js',
        ...['', '-simd'].map(
          (variant) =>
            'https://cdn.jsdelivr.net/npm/tesseract.js-core@v5.1.1/tesseract-core' +
            variant +
            '-lstm.wasm.js',
        ),
        ...['kor', 'eng'].map(
          (lang) =>
            'https://cdn.jsdelivr.net/npm/@tesseract.js-data/' +
            lang +
            '/4.0.0_best_int/' +
            lang +
            '.traineddata.gz',
        ),
      ],
    },
    {
      id: 'raw',
      label: 'RAW · JPEG',
      mb: 1.5,
      help: t(
        'RAW 현상, 16비트 TIFF 저장, 색 보정과 촬영 시각 변경',
        'Develop RAW, export 16-bit TIFF, adjust colors and edit capture times',
      ),
      urls: [
        ...tools('image-adjust _ix-common _camera-preview image-exif _capture-time'),
        import.meta.resolve('./core/task.js'),
        ...assets(['js/core/raw-worker.js']),
        'https://cdn.jsdelivr.net/npm/libraw-wasm@1.6.0/dist/libraw.js',
        'https://cdn.jsdelivr.net/npm/libraw-wasm@1.6.0/dist/libraw.wasm',
      ],
    },
  ];
}

export function offlineTitle() {
  return navigator.onLine ? t('확장 도구 설치', 'Install extra tools') : t('오프라인 도구', 'Offline tools');
}

const keyOf = (pack) => 'fileply-pack@' + scope.pathname + ':' + pack.id;

/**
 * Keep the files stored on this device in step with the site. A changed file has another number in the import map. Some,
 * such as workers, have none and change behind the same address. So whenever the numbers are not those of the last visit,
 * these are asked for again, tools used before get their files with the new number, and installed ones all they lack.
 * Modules from elsewhere can be large. They wait for the button.
 */
export async function refreshStored() {
  const list = document.querySelector('script[type="importmap"]').textContent;
  const edition = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(list))).join();
  const at = (path) => new URL(path, scope).href, plain = (url) => url.split('?')[0], mark = at('edition');
  const now = new Map(Object.values(JSON.parse(list).imports).map((path) => [at(plain(path)), at(path)]));
  // The page itself is stored at every visit, and the large engines of the photo tools whenever one of these runs.
  const own = (url) => url.startsWith(scope.href) && !url.startsWith(at('vendor/')) && ![mark, at('index.html')].includes(url);
  const packs = new Map(bundles().map((pack) => [keyOf(pack), pack.urls]));
  for (const key of await caches.keys()) {
    const urls = packs.get(key);
    if (!urls && !key.startsWith('fileply-' + scope.pathname + '-')) continue;
    const cache = await caches.open(key), stored = (await cache.keys()).map(({ url }) => url).filter(own);
    if (!stored.length || (await (await cache.match(mark))?.text()) === edition) continue;
    const wanted = new Set(urls ? urls.filter(own) : stored.map((url) => now.get(plain(url)) ?? url)), current = new Set(wanted);
    for (const url of stored) if (url !== plain(url)) wanted.delete(url);
    await Promise.all([...wanted].map(async (url) => {
      const answer = await fetch(url, { credentials: 'omit', cache: 'no-cache' });
      if (answer.ok) await cache.put(url, answer);
      // One file that the site no longer has must not keep the others from being renewed.
      else if (answer.status === 404) await cache.delete(url);
      else throw Error(url);
    }));
    for (const url of stored) if (!current.has(url)) await cache.delete(url);
    await cache.put(mark, new Response(edition));
  }
}

// Cache separate optional groups. The only keys used here are predefined static
// files. No open document, user-selected path or arbitrary URL is accepted.
export function offlinePanel() {
  const el = h(
    'div',
    { class: 'offline-options' },
    h(
      'p',
      null,
      t(
        '인터넷 없이 쓸 도구를 미리 설치하세요. 기본 사진 변환과 크기·용량 조절 기능은 자동으로 준비돼요.',
        'Install the tools you want to use offline. Basic photo conversion, resizing and compression are set up automatically.',
      ),
    ),
  );
  for (const pack of bundles()) {
    const key = keyOf(pack);
    const state = h('small', { role: 'status' });
    const button = h('button', {
      type: 'button',
      class: 'btn btn-sm',
      disabled: true,
      dataset: { pack: pack.id },
    });
    const remove = h('button', { type: 'button', class: 'text-button', hidden: true }, t('삭제', 'Remove'));
    let working = false;
    async function update() {
      try {
        const existing = (await caches.has(key)) ? await (await caches.open(key)).keys() : [];
        const saved = new Set(existing.map((r) => r.url));
        const done = pack.urls.filter((url) => saved.has(url)).length;
        const ready = done === pack.urls.length;
        button.disabled = ready || working;
        button.textContent = ready ? t('설치됨', 'Installed') : t('설치', 'Install');
        button.dataset.ready = String(ready);
        remove.hidden = !saved.size;
        state.textContent = ready
          ? t('연결 없이 사용할 수 있어요.', 'Available offline.')
          : done
            ? t('새 버전을 받으세요.', 'Update available.')
            : t('온라인에서 사용 중', 'Online only');
      } catch {
        state.textContent = t('브라우저 저장 공간을 확인하세요.', 'Check browser storage.');
      }
    }
    button.onclick = async () => {
      if (working) return;
      working = button.disabled = true;
      remove.hidden = true;
      state.textContent = t('도구를 내려받는 중…', 'Downloading tools…');
      try {
        const cache = await caches.open(key);
        // addAll commits only if every request succeeded.
        await cache.addAll(
          pack.urls.map((url) => new Request(url, { credentials: 'omit', cache: 'reload' })),
        );
        const current = new Set(pack.urls);
        for (const r of await cache.keys()) if (!current.has(r.url)) await cache.delete(r);
        working = false;
        await update();
      } catch {
        working = false;
        await update();
        state.textContent = t(
          '설치하지 못했어요. 인터넷 연결과 여유 공간을 확인하세요.',
          'Could not install. Check your connection and free space.',
        );
      }
    };
    remove.onclick = async () => {
      if (working) return;
      working = true;
      button.disabled = remove.disabled = true;
      try {
        await caches.delete(key);
        working = false;
        await update();
      } catch {
        working = false;
        state.textContent = t('도구를 삭제하지 못했어요.', 'Could not remove these tools.');
      } finally {
        remove.disabled = false;
      }
    };
    el.append(
      h(
        'section',
        null,
        h('strong', null, pack.label),
        h('small', null, t(`약 ${pack.mb} MB`, `About ${pack.mb} MB`)),
        h('p', null, pack.help),
        h('div', null, button, remove, state),
      ),
    );
    update();
  }
  el.append(
    h(
      'p',
      null,
      t(
        '도구와 글꼴, 글자 인식 자료만 저장해요. 작업 파일은 저장하지 않아요. 브라우저가 저장 공간을 정리하면 다시 받아야 해요. AI 모델, 암호화된 PDF와 일부 특수 글꼴은 인터넷이 필요할 수 있어요.',
        'Only tools, fonts and OCR data are saved. Your files stay out of the cache. If your browser clears storage, save the tools again. AI models, protected PDFs and some fonts may need a connection.',
      ),
    ),
  );
  modal({
    title: offlineTitle(),
    body: el,
    actions: [{ label: t('닫기', 'Close'), value: true, primary: true }],
  });
}
