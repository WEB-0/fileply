import { english } from '../lang.js';
import { lib } from '../core/libs.js';
import { bookAccept } from '../core/file-actions.js';
import { baseName, extOf, UserError } from '../core/files.js';
import { esc } from './_cv-print.js';

async function textOf(file) {
  const kind = extOf(file.name);
  if (kind === 'txt') return file.text();
  if (kind === 'docx') {
    const { visibleWord } = await import('./doc-to-pdf.js');
    return (await (await lib.mammoth()).extractRawText({ arrayBuffer: await visibleWord(file) })).value;
  }
  const { default: reader } = kind === 'pdf' ? await import('./pdf-to-text.js') : await import('./hwp-to-pdf.js');
  const out = await reader.run({ files: [file], opts: { output: 'txt' }, progress() {} });
  return out.text;
}

const xml = (s) => esc(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
const html = (title, body, lang) =>
  '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="' +
  lang +
  '"><head><title>' +
  xml(title) +
  '</title></head><body>' +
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
    ? 'Each file becomes a text chapter named after the file. Scans need OCR. Images and layout are omitted.'
    : '파일 이름은 목차와 각 장의 제목이 됩니다. 본문 글자만 옮기며 스캔한 문서는 먼저 OCR을 실행하세요.',
  action: english ? 'Create EPUB' : '전자책 만들기',
  async run({ files, opts, progress }) {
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
      items = [],
      refs = [];
    for (const [i, f] of files.entries()) {
      progress(i / files.length, f.name);
      const text = await textOf(f);
      if (!text.trim()) throw new UserError(f.name + (english ? ' — no text.' : ' — 본문을 찾지 못했습니다.'));
      const label = baseName(f.name),
        id = 'c' + i,
        href = id + '.xhtml';
      const body =
        '<h1>' +
        xml(label) +
        '</h1>' +
        text
          .split(/\r\n?|\n/)
          .map((s) => '<p>' + xml(s) + '</p>')
          .join('');
      zip.file(href, html(label, body, lang));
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
      blob: await zip.generateAsync({ type: 'blob', mimeType: 'application/epub+zip', compression: 'DEFLATE' }),
    };
  },
};
