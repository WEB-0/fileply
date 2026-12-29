// Rebuild only pages with corrected OCR. Render without annotations so form widgets,
// links and comments remain separate, and keep the original page dictionary and references.
import { color, embedCanvas, inView, koreanFont, loadPdf, renderPage, savePdf } from '../core/pdf.js';
import { UserError, tick } from '../core/files.js';
import { dropUnusedObjects } from './_po-text.js';
import { layerFont } from './_ocr-languages.js';
import { t } from './_ed-frame.js';

function baseline(line, size) {
  return line.y + line.h * .5 + size * .35;
}

export function correctionPreview(scan, edits, svg, ctx, family) {
  if (!edits || !scan) return [];
  const nodes = [];
  for (const line of scan.lines) {
    const edit = edits[line.id];
    if (!edit) continue;
    const {x,y,w,h,fill} = line;
    nodes.push(svg('rect',{x,y,width:w,height:h,fill,'pointer-events':'none'}));
    if (!edit.text) continue;
    const weight = edit.bold ? 700 : 400;
    ctx.font = weight + ' 100px ' + family;
    const size = Math.min(line.size, w * 100 / Math.max(1,ctx.measureText(edit.text).width));
    nodes.push(svg('text',{x,y:baseline(line,size),class:'ed-t','font-size':size,fill:edit.color,
      'font-weight':weight,'pointer-events':'none'},edit.text));
  }
  return nodes;
}

async function restoreText(pdf, page, scan) {
  const L = window.PDFLib, fonts = new Map();
  const {lines,edits,H,lang} = scan;
  const needed = new Map();
  for (const line of lines) {
    const edit = edits[line.id], key = edit?.bold ? 'bold' : 'regular';
    needed.set(key, (needed.get(key) || '') + (edit?.text ?? line.value));
  }
  for (const [key,text] of needed) {
    if (!text) continue;
    const font = ['jpn','chi_sim','chi_tra'].includes(lang) ?
      await layerFont(pdf,text,lang) : await koreanFont(pdf,text,key);
    fonts.set(key,{ font, ref:page.node.newFontDictionary(font.name,font.ref), chars:new Set(font.getCharacterSet()) });
  }
  for (const line of lines) {
    const edit = edits[line.id], raw = edit?.text ?? line.value;
    if (!raw) continue;
    const {font,ref,chars} = fonts.get(edit?.bold ? 'bold' : 'regular');
    const text = [...raw].filter(c=>chars.has(c.codePointAt(0))).join('');
    if (edit && text !== raw) throw new UserError(t('지원하지 않는 글자가 있습니다. 수정한 줄의 글자를 확인하세요.',
      'An edited line contains unsupported characters.')+' '+raw.slice(0,36));
    if (!text) continue;
    const ratio = line.w / Math.max(.01,font.widthOfTextAtSize(text,line.size));
    const size = line.size * (edit ? Math.min(1,ratio) : 1);
    if (edit) {
      if (size < 3) throw new UserError(t('원래 줄에 맞게 문구를 줄여 주세요.','Please shorten the replacement to fit.')+' '+text.slice(0,36));
      page.drawText(text,{font,size,color:color(edit.color),x:line.x,y:H-baseline(line,size)});
    } else {
      // Invisible recognition for untouched lines, once only. Do not duplicate corrected text.
      page.pushOperators(L.pushGraphicsState(),L.beginText(),
        L.setTextRenderingMode(L.TextRenderingMode.Invisible),L.setFontAndSize(ref,size),
        L.setCharacterSqueeze(Math.max(10,Math.min(1000,ratio*100))),
        L.setTextMatrix(1,0,0,1,line.x,H-baseline(line,size)),L.showText(font.encodeText(text)),
        L.endText(),L.popGraphicsState());
    }
  }
}

export async function writeScans(file, original, scans, progress) {
  if (!scans.length) return file;
  const pdf = await loadPdf(file), { PDFName, concatTransformationMatrix } = window.PDFLib;
  for (const [index,scan] of scans.entries()) {
    const { n,W,H,lines,edits } = scan;
    progress(index/scans.length,t('스캔 수정본 만드는 중 ','Updating scan ')+n);
    const page = pdf.getPage(n-1);
    const compact = matchMedia('(pointer:coarse)').matches || navigator.deviceMemory <= 4;
    const canvas = await renderPage(original,n,{scale:Math.min(300/72,9000/Math.max(W,H)),
      annotationMode:window.pdfjsLib.AnnotationMode.DISABLE,maxPixels:compact ? 8e6 : 12e6});
    try {
      const ctx = canvas.getContext('2d'), scale = canvas._pt.scale;
      for (const line of lines) {
        if (!edits[line.id]) continue;
        const {x,y,w,h} = line;
        ctx.fillStyle = line.fill;
        const left = Math.floor(x*scale), top = Math.floor(y*scale);
        ctx.fillRect(left,top,Math.ceil((x+w)*scale)-left,Math.ceil((y+h)*scale)-top);
      }
      const image = await embedCanvas(pdf,canvas,{format:'jpeg',quality:.97});
      // Replace references instead of mutating resources shared with other pages.
      page.node.set(PDFName.of('Contents'),pdf.context.obj([]));
      page.node.set(PDFName.of('Resources'),pdf.context.obj({}));
      await inView(page,async v=>{
        page.pushOperators(concatTransformationMatrix(v.W/W,0,0,v.H/H,0,0));
        page.drawImage(image,{x:0,y:0,width:W,height:H});
        await restoreText(pdf,page,scan);
      });
    } finally { canvas.width = canvas.height = 0; }
    await tick();
  }
  await pdf.flush();
  dropUnusedObjects(pdf.context);
  const bytes = await savePdf(pdf,{updateFieldAppearances:false});
  return new File([bytes],file.name,{type:'application/pdf'});
}
