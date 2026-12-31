import { t } from './_studio.js';
import { newPdf, koreanFont, savePdf } from '../core/pdf.js';
import { baseName, UserError } from '../core/files.js';
import { toHtml, visibleWord } from './doc-to-pdf.js';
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
// Match the drawing extents only when Word and the HTML reader agree on the
// number of inline/floating pictures. Word stores distances in EMUs.
async function pictureSizes(file, count) {
  const { lib } = await import('../core/libs.js');
  const zip = await (await lib.jszip()).loadAsync(await visibleWord(file));
  const entry = zip.file('word/document.xml');
  if (!entry || entry._data.uncompressedSize > 16 * 1024 ** 2) return [];
  const xml = new DOMParser().parseFromString(await entry.async('string'), 'application/xml');
  const drawings = [...xml.getElementsByTagNameNS('*', 'drawing')].filter(
    (d) => d.getElementsByTagNameNS('*', 'blip').length,
  );
  if (drawings.length !== count) return [];
  return drawings.map((d) => {
    const size = d.getElementsByTagNameNS('*', 'extent')[0];
    return Number(size?.getAttribute('cx')) / 9525;
  });
}

// Only local raster data is passed to the importer. Normalize orientations
// and unsupported image encodings with the browser's image decoder.
async function embedPictures(fragment, file) {
  const images = [...fragment.content.querySelectorAll('img')];
  if (!images.length) return { kept: 0, omitted: 0 };
  const sizes = await pictureSizes(file, images.length).catch(() => []);
  let kept = 0,
    budget = 48 * 1024 ** 2;
  for (const [i, img] of images.entries()) {
    let bitmap;
    try {
      const src = img.getAttribute('src') || '';
      if (src.length > budget || !/^data:image\/(?:png|jpeg|jpg|gif|webp|bmp);base64,/i.test(src))
        throw Error();
      bitmap = await createImageBitmap(await (await fetch(src)).blob());
      const { width: w, height: h } = bitmap;
      const row = img.closest('tr');
      const max = row ? 490 / Math.max(1, row.cells.length) : 550;
      const width = Math.max(1, Math.min(max, sizes[i] || w, (780 * w) / h));
      const scale = Math.min(1, Math.max(1, width * 2.5) / w, 2400 / Math.max(w, h));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL(/^data:image\/jpe?g;/i.test(src) ? 'image/jpeg' : 'image/png', 0.95);
      canvas.width = canvas.height = 0;
      if (data.length > budget || data === 'data:,') throw Error();
      budget -= data.length;
      img.setAttribute('src', data);
      img.setAttribute('width', String(Math.round(width)));
      img.setAttribute('height', String(Math.max(1, Math.round((width * h) / w))));
      kept++;
    } catch {
      img.replaceWith(document.createTextNode(img.alt || t('[그림]', '[Image]')));
    } finally {
      bitmap?.close();
    }
  }
  return { kept, omitted: images.length - kept };
}

// Use only the sanitized, local document fragment. No remote resources or relationships.
async function hangul(file, format) {
  const { lib } = await import('../core/libs.js');
  const fragment = document.createElement('template');
  fragment.innerHTML = (await toHtml(file)).html;
  const { kept, omitted } = await embedPictures(fragment, file);
  for (const el of fragment.content.querySelectorAll('*')) {
    for (const attr of el.getAttributeNames())
      if (
        !['colspan', 'rowspan'].includes(attr) &&
        !(el.localName === 'img' && ['src', 'height', 'width', 'alt'].includes(attr))
      )
        el.removeAttribute(attr);
  }
  if (!kept && !fragment.content.textContent.trim())
    throw new UserError(t('옮길 본문이 없습니다.', 'No text found.'));
  const { HwpDocument } = await lib.rhwp();
  const doc = HwpDocument.createEmpty();
  try {
    doc.createBlankDocument();
    const result = JSON.parse(doc.pasteHtml(0, 0, 0, fragment.innerHTML));
    if (!result.ok)
      throw new UserError(t('한글 문서를 만들지 못했어요.', 'Could not create a Hangul document.'));
    let bytes = doc.exportHwpx();
    if (format === 'hwp') {
      // Written straight to HWP, a pasted table lacks a part of its record. Read back from HWPX, it is whole.
      const whole = new HwpDocument(bytes);
      try { bytes = whole.exportHwp(); } finally { whole.free(); }
    }
    if (!bytes.length) throw new UserError(t('결과 문서가 비어 있어요.', 'Empty document.'));
    return {
      name: baseName(file.name) + '.' + format,
      bytes,
      note: omitted
        ? t(
            `그림 ${kept}개 포함 · 읽을 수 없는 그림 ${omitted}개는 설명으로 대체`,
            `${kept} pictures · ${omitted} replaced with descriptions`,
          )
        : kept
          ? t(`그림 ${kept}개 포함`, `${kept} pictures included`)
          : '',
    };
  } finally {
    doc.free();
  }
}

export default {
  accept: '.docx,.pdf',
  multiple: true,
  sortable: true,
  rawFiles: true,
  dropHint: 'Word (DOCX) · PDF',
  help: [
    t('Word 문서를 검색 가능한 A4 PDF로 변환합니다.', 'Turn Word files into searchable A4 PDFs.'),
    t(
      '합치기에서는 기존 PDF도 함께 넣을 수 있습니다.',
      'Include PDFs in the merge to keep their existing pages.',
    ),
  ],
  action: t('변환하기', 'Convert'),
  options: [
    {
      id: 'format',
      type: 'seg',
      label: t('저장 형식', 'Output'),
      default: 'pdf',
      choices: [
        ['pdf', 'PDF'],
        ['hwpx', 'HWPX'],
        ['hwp', 'HWP'],
      ],
      hint: t(
        '한글은 DOCX의 본문·강조·표를 편집할 수 있게 옮겨요. 본문과 표 안의 그림도 포함해요. 일부 그림은 설명으로 대체되고 배치가 달라질 수 있어요.',
        'Hangul keeps editable DOCX text, emphasis and basic tables. Embedded pictures are included. Unsupported images become labels and page layout can change.',
      ),
    },
    {
      id: 'merge',
      showIf: (opts) => opts.format === 'pdf',
      type: 'check',
      label: t('한 파일로 합치기', 'Combine into one PDF'),
      default: true,
    },
  ],
  note: t(
    '글자·표·그림을 다시 배치합니다. 원본 글꼴과 페이지 나눔은 달라질 수 있습니다.',
    'Reflows text, tables and images. Fonts and pagination may change.',
  ),
  async run({ files, opts, progress }) {
    if (['hwp', 'hwpx'].includes(opts.format)) {
      if (files.some((f) => !/\.docx$/i.test(f.name)))
        throw new UserError(
          t('한글 변환에는 DOCX 파일만 넣어 주세요.', 'Use DOCX files only for Hangul export.'),
        );
      const results = [];
      for (const [i, file] of files.entries()) {
        progress(i / files.length, file.name);
        results.push(await hangul(file, opts.format));
      }
      return results;
    }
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
