import { bookInput } from '../core/file-actions.js';
import { english } from '../lang.js';
import { lib } from '../core/libs.js';
import { UserError } from '../core/files.js';
import { otherBook, writeBook } from './_ebook-read.js';

const invalid = () =>
  new UserError(
    english
      ? 'Choose a valid, unencrypted book with text chapters (up to 50 MB).'
      : '본문이 있는 50MB 이하의 암호화되지 않은 전자책을 선택하세요.',
  );
const elements = (doc, tag) => Array.from(doc.getElementsByTagNameNS('*', tag));

function chapter(doc) {
  const body = elements(doc, 'body')[0];
  if (!body) throw invalid();
  for (const name of ['script', 'style', 'noscript', 'nav', 'iframe', 'object'])
    for (const el of elements(body, name)) el.remove();
  for (const el of elements(body, '*')) {
    if (/^(p|br|h[1-6]|li|div|tr|blockquote|section)$/i.test(el.localName)) el.after('\n');
    if (el.localName === 'td') el.after('\t');
  }
  return body.textContent
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export default {
  help: english ? [
    "Add an unencrypted EPUB, FB2 or MOBI and choose a text format.",
    "Choose Word to edit or HTML to read in a browser. Images are omitted.",
  ] : [
    "암호화되지 않은 EPUB·FB2·MOBI를 넣고 원하는 본문 형식을 선택하세요.",
    "편집에는 Word, 브라우저에서 읽을 때는 HTML을 사용하세요. 원본 그림은 빠집니다.",
  ],
  ...bookInput,
  dropHint: 'EPUB · FictionBook (FB2) · MOBI 6',
  options: [
    {
      id: 'format',
      type: 'select',
      label: english ? 'Output' : '저장 형식',
      choices: [
        ['docx', 'Word (DOCX)'],
        ['txt', 'TXT'], ['fb2','FictionBook (FB2)'], ['epub','EPUB'],
        ['md', 'Markdown'],
        ['html', 'HTML'],
      ],
    },
  ],
  note: english
    ? 'Text only, in reading order. Encrypted books are unsupported.'
    : '읽는 순서대로 글자만 추출합니다. 암호화된 책은 지원하지 않습니다.',
  action: english ? 'Export text' : '본문 저장',
  async run({ files: [file], opts, progress }) {
    if (file.size > 50 * 1024 ** 2) throw invalid();
    if (!/\.epub$/i.test(file.name)) {
      const pages=await otherBook(file,invalid);
      return writeBook(file,pages,opts.format,progress);
    }
    const zip = await (await lib.jszip()).loadAsync(file);
    if (zip.file('META-INF/encryption.xml')) throw invalid();
    let remaining = 32 * 1024 ** 2;
    async function xml(name) {
      const entry = zip.file(name);
      if (!entry || (remaining -= entry._data.uncompressedSize) < 0) throw invalid();
      const text = await entry.async('string');
      if (/<!ENTITY/i.test(text)) throw invalid();
      const doc = new DOMParser().parseFromString(text.replaceAll('&nbsp;', '&#160;'), 'application/xml');
      if (elements(doc, 'parsererror').length) throw invalid();
      return doc;
    }
    const container = await xml('META-INF/container.xml');
    const path = elements(container, 'rootfile')[0]?.getAttribute('full-path');
    if (!path) throw invalid();
    const pkg = await xml(path),
      items = new Map();
    for (const item of elements(pkg, 'item')) items.set(item.getAttribute('id'), item);
    const refs = elements(pkg, 'itemref').filter((ref) => ref.getAttribute('linear') !== 'no');
    if (refs.length > 1500) throw invalid();
    const pages = [];
    for (const [i, ref] of refs.entries()) {
      progress(i / refs.length, i + 1 + ' / ' + refs.length);
      const item = items.get(ref.getAttribute('idref'));
      if (!item) throw invalid();
      if (item.getAttribute('media-type') !== 'application/xhtml+xml') continue;
      const url = new URL(item.getAttribute('href'), 'https://epub.invalid/' + path);
      if (url.origin !== 'https://epub.invalid') throw invalid();
      const text = chapter(await xml(decodeURIComponent(url.pathname.slice(1))));
      if (text) pages.push(text);
    }
    if (!pages.length) throw invalid();
    return writeBook(file,pages,opts.format,progress);
  },
};
