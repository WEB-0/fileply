import { lib } from '../core/libs.js';
import { english } from '../lang.js';
import { UserError } from '../core/files.js';

const all = (el, name) => Array.from(el.getElementsByTagNameNS('*', name));
const direct = (el, name) => Array.from(el.children).filter((n) => n.localName === name);
const invalid = () =>
  new UserError(
    english
      ? 'Cannot preserve this structure. Try the page image option.'
      : '문서 구조를 읽을 수 없습니다. 쪽 그림 방식으로 저장해 보세요.',
  );

// HWP units are 1/100 pt. Word run sizes are half points.
function wordStyles(header) {
  const index = (name, fn) => new Map(all(header, name).map((node) => [node.getAttribute('id'), fn(node)]));
  const fonts = {};
  for (const face of all(header, 'fontface')) {
    const names = new Map();
    for (const font of direct(face, 'font')) names.set(font.getAttribute('id'), font.getAttribute('face'));
    fonts[face.getAttribute('lang')] = names;
  }
  const chars = index('charPr', (node) => {
    const ref = direct(node, 'fontRef')[0];
    const eastAsia = fonts.HANGUL?.get(ref?.getAttribute('hangul'));
    const ascii = fonts.LATIN?.get(ref?.getAttribute('latin')) || eastAsia;
    const size = Math.round(Number(node.getAttribute('height')) / 50);
    const color = node.getAttribute('textColor');
    const has = (tag) => direct(node, tag).length > 0;
    return {
      font: eastAsia || ascii ? { ascii, hAnsi: ascii, eastAsia } : undefined,
      size: size > 0 && size <= 1638 ? size : undefined,
      bold: has('bold'),
      italics: has('italic'),
      color: /^#[a-f0-9]{6}$/i.test(color) ? color.slice(1) : undefined,
      underline: ['BOTTOM', 'CENTER', 'TOP'].includes(direct(node, 'underline')[0]?.getAttribute('type'))
        ? { type: 'single' }
        : undefined,
      superScript: has('supscript'),
      subScript: has('subscript'),
    };
  });
  const paras = index('paraPr', (node) => {
    const horizontal = direct(node, 'align')[0]?.getAttribute('horizontal');
    const line = all(node, 'lineSpacing').at(-1);
    const pct = Number(line?.getAttribute('value'));
    const breaks = direct(node, 'breakSetting')[0];
    return {
      alignment: {
        LEFT: 'left',
        RIGHT: 'right',
        CENTER: 'center',
        JUSTIFY: 'both',
        DISTRIBUTE: 'distribute',
      }[horizontal],
      spacing:
        line?.getAttribute('type') === 'PERCENT' && pct >= 50 && pct <= 500
          ? { line: Math.round(2.4 * pct), lineRule: 'auto' }
          : undefined,
      keepNext: breaks?.getAttribute('keepWithNext') === '1',
      pageBreakBefore: breaks?.getAttribute('pageBreakBefore') === '1',
    };
  });
  return { chars, paras };
}

// Work on the normalized package from rhwp, never resolve external relationships.
export async function structuredWord(doc, base) {
  const D = await lib.docx(),
    zip = await (await lib.jszip()).loadAsync(doc.exportHwpx());
  const readXML = async (name) => {
    const file = zip.file(name);
    if (!file || file._data.uncompressedSize > 32 * 1024 ** 2) throw invalid();
    const xml = new DOMParser().parseFromString(await file.async('string'), 'application/xml');
    if (all(xml, 'parsererror').length) throw invalid();
    return xml;
  };
  const { chars, paras } = wordStyles(await readXML('Contents/header.xml'));
  const paths = new Map(
    all(await readXML('Contents/content.hpf'), 'item').map((el) => [
      el.getAttribute('id'),
      el.getAttribute('href'),
    ]),
  );
  const sections = Object.keys(zip.files)
    .filter((n) => /^Contents\/section\d+\.xml$/i.test(n))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  if (!sections.length) throw invalid();
  let omitted = 0;
  async function picture(pic, max) {
    const key = all(pic, 'img')[0]?.getAttribute('binaryItemIDRef'),
      path = paths.get(key);
    if (!/^BinData\/[^/]+\.(png|jpeg|jpg|gif|bmp)$/i.test(path) || !zip.file(path)) return null;
    const data = await zip.file(path).async('uint8array');
    const bitmap = await createImageBitmap(new Blob([data]));
    const size = direct(pic, 'sz')[0];
    const scale = Math.min(
      max / bitmap.width,
      800 / bitmap.height,
      Number(size?.getAttribute('width')) / 75 / bitmap.width || 1,
    );
    const transformation = {
      width: Math.max(1, Math.round(bitmap.width * scale)),
      height: Math.max(1, Math.round(bitmap.height * scale)),
    };
    bitmap.close();
    return new D.ImageRun({
      type: path.split('.').pop().toLowerCase().replace('jpeg', 'jpg'),
      data,
      transformation,
    });
  }
  async function table(tbl, max) {
    const rows = [];
    for (const row of direct(tbl, 'tr')) {
      const children = [];
      for (const cell of direct(row, 'tc')) {
        const span = direct(cell, 'cellSpan')[0];
        const spanOf = (attr) => Math.max(1, Math.min(1000, Number(span?.getAttribute(attr)) || 1));
        const w = Number(direct(cell, 'cellSz')[0]?.getAttribute('width')) / 75 || max;
        const blocks = await paragraphs(direct(cell, 'subList')[0], Math.min(w, max));
        if (!(blocks.at(-1) instanceof D.Paragraph)) blocks.push(new D.Paragraph(''));
        children.push(
          new D.TableCell({ children: blocks, columnSpan: spanOf('colSpan'), rowSpan: spanOf('rowSpan') }),
        );
      }
      rows.push(new D.TableRow({ children }));
    }
    return new D.Table({ rows, width: { type: D.WidthType.PERCENTAGE, size: 100 } });
  }
  async function paragraphs(container, max) {
    const out = [];
    for (const p of direct(container, 'p')) {
      const para = paras.get(p.getAttribute('paraPrIDRef'));
      let runs = [];
      const before = out.length;
      function flush() {
        if (runs.length) {
          out.push(
            new D.Paragraph({
              ...para,
              pageBreakBefore:
                out.length === before && (p.getAttribute('pageBreak') === '1' || para?.pageBreakBefore),
              children: runs,
            }),
          );
          runs = [];
        }
      }
      for (const run of direct(p, 'run'))
        for (const part of run.children) {
          if (part.localName === 'tbl') {
            flush();
            out.push(await table(part, max));
          }
          if (part.localName === 'pic') {
            const image = await picture(part, max).catch(() => null);
            if (image) runs.push(image);
            else omitted++;
          }
          if (part.localName === 't')
            for (const child of part.childNodes) {
              if (child.localName === 'lineBreak') runs.push(new D.TextRun({ break: 1 }));
              else
                runs.push(
                  new D.TextRun({
                    ...chars.get(run.getAttribute('charPrIDRef')),
                    text: child.localName === 'tab' ? '\t' : child.textContent,
                  }),
                );
            }
          if (['rect', 'ellipse', 'container', 'equation', 'ole'].includes(part.localName)) omitted++;
        }
      flush();
      if (out.length === before) out.push(new D.Paragraph({ ...para, children: [] }));
    }
    return out;
  }
  const children = [];
  for (const name of sections)
    children.push(...(await paragraphs((await readXML(name)).documentElement, 590)));
  if (!children.length) throw invalid();
  const result = new D.Document({ creator: 'Fileply', sections: [{ children }] });
  return {
    name: base + '.docx',
    blob: await D.Packer.toBlob(result),
    note: omitted
      ? (english
          ? 'Unsupported objects, try page images: '
          : '지원하지 않는 개체가 있습니다. 쪽 그림 방식 권장 · ') + omitted
      : '',
  };
}
export async function visualWord(base, idx, render) {
  const D = await lib.docx(),
    sections = [];
  for (const i of idx) {
    const canvas = await render(i);
    const scale = Math.min(780 / canvas.width, 1040 / canvas.height),
      width = Math.round(canvas.width * scale),
      height = Math.round(canvas.height * scale);
    const data = await (await new Promise((r) => canvas.toBlob(r))).arrayBuffer();
    canvas.width = canvas.height = 1;
    const img = new D.ImageRun({ data, type: 'png', transformation: { width, height } });
    sections.push({
      properties: {
        page: {
          size: { width: width * 15 + 240, height: height * 15 + 720 },
          margin: { top: 120, bottom: 120, left: 120, right: 120 },
        },
      },
      children: [new D.Paragraph({ children: [img] })],
    });
  }
  return {
    name: base + '.docx',
    blob: await D.Packer.toBlob(new D.Document({ creator: 'Fileply', sections })),
  };
}
