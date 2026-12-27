import { english } from '../lang.js';
import { baseName, extOf, UserError } from '../core/files.js';
import { exportText } from './_text-export.js';
import { esc } from './_cv-print.js';

export async function otherBook(file, invalid) {
  if (extOf(file.name) === 'fb2') {
    const text = await file.text();
    if (/<!ENTITY/i.test(text)) throw invalid();
    const xml = new DOMParser().parseFromString(text, 'application/xml');
    if (xml.querySelector('parsererror')) throw invalid();
    return Array.from(xml.getElementsByTagNameNS('*', 'body'), (body) =>
      Array.from(body.getElementsByTagNameNS('*', 'p'), (p) => p.textContent).join('\n'),
    ).filter(Boolean);
  }
  const bytes = new Uint8Array(await file.arrayBuffer()),
    view = new DataView(bytes.buffer);
  if (bytes.length < 100 || new TextDecoder().decode(bytes.slice(60, 68)) !== 'BOOKMOBI') throw invalid();
  const offset = view.getUint32(78);
  if (offset + 16 > bytes.length || view.getUint16(offset + 12) !== 0) throw invalid();
  const { initMobiFile } = await import('https://cdn.jsdelivr.net/npm/@lingo-reader/mobi-parser@0.4.7/+esm');
  const book = await initMobiFile(bytes);
  try {
    return book
      .getSpine()
      .map(({ text }) => {
        const template = document.createElement('template');
        template.innerHTML = text;
        template.content.querySelectorAll('script,style,noscript').forEach((el) => el.remove());
        template.content.querySelectorAll('p,h1,h2,h3,li,br,div').forEach((el) => el.after('\n'));
        return template.content.textContent.trim();
      })
      .filter(Boolean);
  } finally {
    book.destroy();
  }
}
export async function writeBook(file, pages, format, progress) {
  if (!pages.length) throw new UserError(english ? 'No text found.' : '본문을 찾지 못했습니다.');
  const base = baseName(file.name);
  if (format === 'epub') {
    const tool = (await import('./ebook-create.js')).default;
    return tool.run({
      files: pages.map((s, i) => new File([s], i + 1 + '.txt')),
      opts: { title: base, language: english ? 'en' : 'ko' },
      progress,
    });
  }
  if (format === 'fb2') {
    const body = pages
      .map(
        (s) =>
          '<section>' +
          s
            .split('\n')
            .map((p) => '<p>' + esc(p) + '</p>')
            .join('') +
          '</section>',
      )
      .join('');
    const header =
      '<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info><genre>other</genre><author><nickname>PDF Studio</nickname></author><book-title>' +
      esc(base) +
      '</book-title><lang>und</lang></title-info><document-info><author><nickname>PDF Studio</nickname></author><date>' +
      new Date().toISOString().slice(0, 10) +
      '</date><id>' +
      crypto.randomUUID() +
      '</id><version>1.0</version></document-info></description>';
    return { name: base + '.fb2', text: header + '<body>' + body + '</body></FictionBook>' };
  }
  return exportText(base, pages, format);
}
