import { lib } from '../core/libs.js';
import { esc, frameHtml } from './_cv-print.js';

// Text only. Treat document content as literal data even when opened in
// a Markdown reader that allows embedded HTML.
export async function exportText(base, pages, format) {
  const name = base + '.' + format;
  const clean = pages.map(s => s.replace(/[\u0000-\u0008\u000b-\u000c\u000e-\u001f\ufffe\uffff]/g, ''));
  if (format === 'txt') return { name, text: clean.join('\n\n') + '\n' };
  if (format === 'html') {
    const body = clean.map(p => '<section>' + esc(p) + '</section>').join('\n');
    const css = 'body{max-width:47em;margin:3em auto;padding:0 1em;font:17px/1.75 system-ui}' +
      'section{white-space:pre-wrap;overflow-wrap:anywhere}section+section{break-before:page;border-top:1px solid #ccc;margin-top:2em;padding-top:2em}';
    return { name, text: frameHtml({ title: base, css, body }) };
  }
  if (format === 'md') {
    const blocks = clean.map(p => p.split('\n').map(line =>
      line.replace(/[!-/:-@[-^`{-~]/g, ch => '\\' + ch).replace(/_/g, '\\_')).join('  \n'));
    return { name, text: blocks.join('\n\n---\n\n') + '\n' };
  }
  const D = await lib.docx();
  const children = clean.flatMap((page, i) => page.split('\n').map((text, j) =>
    new D.Paragraph({ text, pageBreakBefore: i > 0 && j === 0 })));
  const doc = new D.Document({ creator: 'PDF Studio', sections: [{ children }] });
  return { name, blob: await D.Packer.toBlob(doc) };
}
