import { english } from '../lang.js';
import { lib } from '../core/libs.js';
import { bookAccept } from '../core/file-actions.js';
import { baseName, extOf } from '../core/files.js';
import { esc } from './_cv-print.js';
import { leftOut, noText } from './_cv-text.js';
import { tableCss, tableHtml } from './_text-export.js';

/** Paragraphs of a file, with the tables of Hangul files and PDFs between them. */
async function blocksOf(file, { pages, recognize }, progress, signal) {
  const kind = extOf(file.name);
  const lines = (text) => text.split(/\r\n?|\n/);
  if (kind === 'txt') return { blocks: lines(await file.text()) };
  if (kind === 'docx') {
    const { visibleWord } = await import('./doc-to-pdf.js');
    return { blocks: lines((await (await lib.mammoth()).extractRawText({ arrayBuffer: await visibleWord(file) })).value) };
  }
  if (kind === 'pdf') {
    const [{ openDoc, exportPages }, { isUnread, plainBlocks, readPdf, unread }] = await Promise.all([import('../core/pdf.js'), import('./_pdf-text.js')]);
    const doc = await openDoc(file);
    try {
      const read = await readPdf(doc, exportPages(pages, doc.numPages), { progress, recognize, file, signal });
      return {
        blocks: isUnread(read.pages) ? [] : read.pages.flatMap((page) => plainBlocks(page.blocks)),
        ...unread(read.pages),
      };
    } finally { doc.destroy(); }
  }
  const [{ openHwp }, { readPages }] = await Promise.all([import('./hwp-to-pdf.js'), import('./_hwp-text.js')]);
  const hw = await openHwp(file);
  try { return { blocks: (await readPages(hw, [...Array(hw.count).keys()])).flatMap((page, i) => (i ? ['', ...page] : page)) }; }
  finally { hw.doc.free(); }
}

const xml = (s) => esc(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
const markup = (blocks) =>
  blocks.map((block) => (typeof block === 'string' ? '<p>' + xml(block) + '</p>' : tableHtml(block, markup))).join('');
const html = (title, body, lang) =>
  '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="' +
  lang +
  '"><head><title>' +
  xml(title) +
  '</title>' +
  (body.includes('<table>') ? '<style>' + tableCss + 'td p{margin:0}</style>' : '') +
  '</head><body>' +
  body +
  '</body></html>';

export default {
  help: english ? [
    "File names become chapter titles. Drag the list into reading order.",
    "Choose the title and language, then save as EPUB. Run OCR on scans before adding them.",
  ] : [
    "파일 이름이 각 장의 제목이 됩니다. 목록을 끌어 목차 순서를 정하세요.",
    "제목과 본문 언어를 고르고 EPUB으로 저장하세요. 스캔한 쪽은 먼저 OCR로 글자를 인식하세요.",
  ],
  accept: bookAccept,
  multiple: true,
  dropHint: 'HWP · HWPX · DOCX · TXT (UTF-8) · PDF',
  options: [
    {
      id: 'title',
      type: 'text',
      label: english ? 'Book title' : '책 제목',
      placeholder: english ? 'First file name' : '첫 파일 이름',
    },
    {
      id: 'language',
      type: 'seg',
      label: english ? 'Language' : '본문 언어',
      default: english ? 'en' : 'ko',
      choices: [
        ['ko', '한국어'],
        ['en', 'English'],
      ],
    },
  ],
  note: english
    ? 'Each file becomes a chapter named after the file. Images and layout are omitted, and tables are kept from Hangul and PDF files. Scans need OCR.'
    : '파일 이름은 목차와 각 장의 제목이 됩니다. 본문 글자를 옮기며 표는 한글 문서와 PDF에서 옮깁니다. 스캔한 문서는 먼저 OCR을 실행하세요.',
  action: english ? 'Create EPUB' : '전자책 만들기',
  async run({ files, opts, progress, signal }) {
    const Zip = await lib.jszip(),
      zip = new Zip();
    const title = opts.title.trim() || baseName(files[0].name);
    const lang = opts.language === 'en' ? 'en' : 'ko';
    zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
    zip.file(
      'META-INF/container.xml',
      '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    );
    const toc = [],
      textless = [],
      pictured = [],
      items = [],
      refs = [];
    for (const [i, f] of files.entries()) {
      progress(i / files.length, f.name);
      const read = await blocksOf(f, opts, (done, message) => progress((i + (done || 0)) / files.length, message), signal);
      const chapter = markup(read.blocks);
      if (!chapter.replace(/<[^>]*>/g, '').trim()) throw noText(f.name + (english ? ' — no text.' : ' — 본문을 찾지 못했습니다.'), read.pictured?.length > 0);
      textless.push(...(read.textless ?? []));
      pictured.push(...(read.pictured ?? []));
      const label = baseName(f.name),
        id = 'c' + i,
        href = id + '.xhtml';
      zip.file(href, html(label, '<h1>' + xml(label) + '</h1>' + chapter, lang));
      toc.push('<li><a href="' + href + '">' + xml(label) + '</a></li>');
      items.push('<item id="' + id + '" href="' + href + '" media-type="application/xhtml+xml"/>');
      refs.push('<itemref idref="' + id + '"/>');
    }
    zip.file(
      'toc.xhtml',
      html(title, '<nav epub:type="toc"><h1>' + xml(title) + '</h1><ol>' + toc.join('') + '</ol></nav>', lang),
    );
    const uuid = crypto.randomUUID(),
      now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    zip.file(
      'book.opf',
      '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book">' +
        '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="book">urn:uuid:' +
        uuid +
        '</dc:identifier>' +
        '<dc:title>' +
        xml(title) +
        '</dc:title><dc:language>' +
        lang +
        '</dc:language><meta property="dcterms:modified">' +
        now +
        '</meta></metadata>' +
        '<manifest><item id="nav" href="toc.xhtml" properties="nav" media-type="application/xhtml+xml"/>' +
        items.join('') +
        '</manifest><spine>' +
        refs.join('') +
        '</spine></package>',
    );
    return {
      name: title + '.epub',
      textless,
      pictured,
      // With several books the numbers of the pages would tell nothing.
      note: files.length === 1 ? leftOut(textless, pictured).replace(/^ · /, '') : undefined,
      blob: await zip.generateAsync({ type: 'blob', mimeType: 'application/epub+zip', compression: 'DEFLATE' }),
    };
  },
};
