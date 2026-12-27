import { t } from './_studio.js';
import { newPdf, koreanFont, savePdf } from '../core/pdf.js';
import { baseName, UserError } from '../core/files.js';
import { toHtml } from './doc-to-pdf.js';
import { fileToCanvas, encode } from '../core/image.js';

async function append(pdf, file) {
  const section = document.createElement('template');
  section.innerHTML = (await toHtml(file)).html;
  const font = await koreanFont(pdf, section.content.textContent);
  const margin = 44,
    width = 595 - margin * 2;
  let page, y;
  function reserve(n) {
    if (!page || y - n < margin) {
      page = pdf.addPage([595, 842]);
      y = 798;
    }
  }
  function wrap(s, size, w) {
    const lines = [];
    let current = '',
      used = 0;
    for (const c of s.replace(/\s+/g, ' ').trim()) {
      const advance = font.widthOfTextAtSize(c, size);
      if (used + advance > w) {
        lines.push(current);
        current = '';
        used = 0;
      }
      current += c;
      used += advance;
    }
    if (current) lines.push(current);
    return lines;
  }
  function write(s, size) {
    for (const line of wrap(s, size, width)) {
      reserve(size * 1.5);
      y -= size * 1.5;
      page.drawText(line, { x: margin, y, font, size });
    }
  }
  async function image(img) {
    const src = img.getAttribute('src');
    if (!/^data:image\/(png|jpe?g|gif|webp|bmp);base64,/i.test(src || '')) return;
    const blob = await (await fetch(src)).blob();
    const c = await fileToCanvas(new File([blob], 'picture.' + blob.type.split('/')[1], { type: blob.type }));
    const embed = await pdf.embedPng(await (await encode(c, 'png')).arrayBuffer());
    const k = Math.min(width / c.width, 690 / c.height, 0.75);
    reserve(c.height * k + 8);
    y -= c.height * k + 5;
    page.drawImage(embed, { x: margin, y, width: c.width * k, height: c.height * k });
  }
  for (const el of section.content.children) {
    if (el.localName === 'table') {
      for (const row of el.rows) {
        if (!row.cells.length) continue;
        const w = width / row.cells.length,
          lines = Array.from(row.cells, (c) => wrap(c.textContent, 10, w - 8));
        const count = Math.max(1, ...lines.map((a) => a.length));
        for (let j = 0; j < count; j += 44) {
          const height = Math.min(44, count - j) * 15 + 8;
          reserve(height);
          lines.forEach((col, i) => {
            const x = margin + w * i;
            page.drawRectangle({ x, y: y - height, width: w, height, borderWidth: 0.6 });
            col
              .slice(j, j + 44)
              .forEach((text, n) => page.drawText(text, { x: x + 4, y: y - 15 - n * 15, font, size: 10 }));
          });
          y -= height;
        }
      }
    } else if (el.matches('ul,ol')) {
      for (const li of el.children) write('• ' + li.textContent, 11);
    } else write(el.innerText || el.textContent, /^h[1-6]$/.test(el.localName) ? 16 : 11);
    for (const pic of el.querySelectorAll('img')) await image(pic);
    if (page) y -= 8;
  }
  if (!page) throw new UserError(t('옮길 본문을 찾지 못했습니다.', 'No supported content found.'));
}
export default {
  accept: '.docx,.pdf',
  multiple: true,
  sortable: true,
  rawFiles: true,
  dropHint: 'Word (DOCX) · PDF',
  help: [
    t('Word 문서를 검색 가능한 A4 PDF로 변환합니다.', 'Turn Word files into searchable A4 PDFs.'),
    t('합치기에서는 기존 PDF도 함께 넣을 수 있습니다.', 'Include PDFs in the merge to keep their existing pages.'),
  ],
  action: t('PDF로 변환', 'Create PDFs'),
  options: [{ id: 'merge', type: 'check', label: t('한 파일로 합치기', 'Combine into one PDF'), default: true }],
  note: t(
    '글자·표·그림을 다시 배치합니다. 원본 글꼴과 페이지 나눔은 달라질 수 있습니다.',
    'Reflows text, tables and images. Fonts and pagination may change.',
  ),
  async run({ files, opts, progress }) {
    const combined = opts.merge ? await newPdf() : null,
      out = [];
    for (const [i, file] of files.entries()) {
      progress(i / files.length, file.name);
      const pdf = combined || (await newPdf());
      if (/\.pdf$/i.test(file.name)) {
        const { loadPdf } = await import('../core/pdf.js');
        const src = await loadPdf(file);
        for (const page of await pdf.copyPages(src, src.getPageIndices())) pdf.addPage(page);
      } else await append(pdf, file);
      if (!combined) out.push({ name: baseName(file.name) + '.pdf', bytes: await savePdf(pdf) });
    }
    return combined ? { name: baseName(files[0].name) + '-all.pdf', bytes: await savePdf(combined) } : out;
  },
};
