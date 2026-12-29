import { uiText } from '../lang.js';
// 편집기: 얹은 것들을 실제 PDF에 그려 넣습니다.
import { loadPdf, savePdf, inView, koreanFont, drawTextAt, color } from '../core/pdf.js';
import { writeFields } from './_ed-forms.js';
import { dropUnusedObjects } from './_po-text.js';
import { tick } from '../core/files.js';
import { LH, pathOf, arrowParts, markPath, markWidth } from './_ed-geom.js';

/**
 * exportEdited({ file, pages, sizes, images, baseline, roster, progress }) → Uint8Array
 *  pages[i]: i번째 쪽에 얹은 것 목록   sizes[i]: { W, H } 화면에서 쓴 쪽 크기
 *  images: Map(키 → { bytes, kind: 'png' | 'jpg' })   baseline: { regular, bold } 첫 줄 기준선 위치(글자 크기의 배수)
 */
export async function exportEdited({ file, pages, sizes, images, baseline, roster = false, progress = () => {} }) {
  const doc = await loadPdf(file);
  const L = window.PDFLib;
  const all = pages.flat();
  const textOf = bold => all.filter(o => o.type === 'text' && !!o.bold === bold).map(o => o.text).join('');
  const tr = textOf(false), tb = textOf(true);
  const fonts = {
    regular: tr ? await koreanFont(doc, tr, 'regular') : null,
    bold: tb ? await koreanFont(doc, tb, 'bold') : null,
  };
  const embedded = new Map();
  const imageOf = async key => {
    if (!embedded.has(key)) {
      const im = images.get(key);
      embedded.set(key, im.kind === 'jpg' ? await doc.embedJpg(im.bytes) : await doc.embedPng(im.bytes));
    }
    return embedded.get(key);
  };
  const pdfPages = doc.getPages();
  const todo = pages.map((list, i) => [i, list]).filter(([i, list]) => list && list.length && pdfPages[i]);

  for (let k = 0; k < todo.length; k++) {
    const [i, list] = todo[k];
    progress(k / todo.length, uiText`${k + 1} / ${todo.length}쪽 저장 중`);
    const page = pdfPages[i];
    await inView(page, async v => {
      // 화면에서 잰 크기와 다르면(드문 경우) 비율로 맞춥니다.
      const sz = sizes[i] || { W: v.W, H: v.H };
      const sx = v.W / sz.W, sy = v.H / sz.H;
      page.pushOperators(L.concatTransformationMatrix(sx, 0, 0, sy, 0, 0), L.setLineJoin(L.LineJoinStyle.Round));
      const H = sz.H;
      const svg = (d, opt) => page.drawSvgPath(d, { x: 0, y: H, ...opt });
      for (const o of list) {
        const opacity = o.opacity ?? 1;
        if (o.type === 'text') {
          const font = fonts[o.bold ? 'bold' : 'regular'];
          const asc = font.heightAtSize(o.size, { descender: false });
          const bl = baseline[o.bold ? 'bold' : 'regular'];
          const align = o.align === 'right' ? 'r' : o.align === 'center' ? 'c' : 'l';
          const x = o.x + (align==='r'?o.w:align==='c'?o.w/2:0);
          const y = H - (o.y + bl * o.size);
          drawTextAt(page, o.text, {x, y:y+asc, font, size:o.size, anchor:align+'t', opacity, hex:o.color, lineGap:LH});
          if (o.underline) o.text.split('\n').forEach((line,i)=>{
            if (!line) return;
            const w = font.widthOfTextAtSize(line,o.size);
            const left = x-(align==='r'?w:align==='c'?w/2:0);
            const bottom = y-(i*LH+.11)*o.size;
            page.drawLine({start:{x:left,y:bottom},end:{x:left+w,y:bottom},color:color(o.color),thickness:o.size*.06,opacity});
          });
        } else if (o.type === 'pen') {
          svg(pathOf(o.pts), {
            borderColor: color(o.color), borderWidth: o.width,
            borderLineCap: o.straight ? L.LineCapStyle.Butt : L.LineCapStyle.Round,
            borderOpacity: opacity * (o.hl ? .4 : 1), ...(o.hl ? {blendMode:L.BlendMode.Multiply} : {}),
          });
        } else if (o.type === 'rect' || o.type === 'cover') {
          const fillHex = o.fill;
          page.drawRectangle({opacity,borderOpacity:opacity,
            x: o.x, y: H - o.y - o.h, width: o.w, height: o.h,
            color: fillHex ? color(fillHex) : undefined,
            borderColor: o.type === 'rect' ? color(o.color) : undefined,
            borderWidth: o.type === 'rect' ? o.width : 0,
          });
        } else if (o.type === 'ellipse') {
          page.drawEllipse({opacity,borderOpacity:opacity,
            x: o.x + o.w / 2, y: H - o.y - o.h / 2, xScale: o.w / 2, yScale: o.h / 2,
            color: o.fill ? color(o.fill) : undefined, borderColor: color(o.color), borderWidth: o.width,
          });
        } else if (o.type === 'line' || o.type === 'arrow') {
          let ex = o.x2, ey = o.y2;
          if (o.type === 'arrow') {
            const a = arrowParts(o);
            ex = a.ex; ey = a.ey;
            svg(a.head, { color: color(o.color), opacity });
          }
          page.drawLine({opacity,
            start: { x: o.x1, y: H - o.y1 }, end: { x: ex, y: H - ey }, thickness: o.width, color: color(o.color),
            lineCap: o.type === 'arrow' ? L.LineCapStyle.Butt : L.LineCapStyle.Round,
          });
        } else if (o.type === 'mark') {
          const w = markWidth(o);
          if (o.kind === 'circle') {
            page.drawEllipse({borderOpacity:opacity, x: o.x + o.w / 2, y: H - o.y - o.h / 2, xScale: (o.w - w) / 2, yScale: (o.h - w) / 2, borderColor: color(o.color), borderWidth: w });
          } else svg(markPath(o), { borderOpacity:opacity, borderColor: color(o.color), borderWidth: w, borderLineCap: L.LineCapStyle.Round });
        } else if (o.type === 'image') {
          page.drawImage(await imageOf(o.img), { opacity, x: o.x, y: H - o.y - o.h, width: o.w, height: o.h });
        }
      }
    });
    await tick();
  }
  await writeFields(doc, pages, sizes, { roster });
  if (roster && all.some(o => o.type === 'field' && o.existing)) {
    // Replacing a widget appearance leaves the original text in orphan streams.
    // Finish embedding new resources before walking the live PDF references.
    await doc.flush();
    dropUnusedObjects(doc.context);
  }
  progress(1, uiText('저장 중'));
  return savePdf(doc, {updateFieldAppearances:false});
}
