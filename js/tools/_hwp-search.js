import { english } from '../lang.js';
import { koreanFont } from '../core/pdf.js';
import { tick } from '../core/files.js';

export const searchOption = {
  id:'searchable', type:'check', default:false,
  label:english ? 'Add searchable text to PDF' : 'PDF에 검색·복사용 글자 넣기',
  hint:english
    ? 'Adds a font (first download about 3 MB). Unverified pages stay images. Check the reading order before sharing. Leave off for redacted documents.'
    : '처음에 글꼴 약 3MB를 받습니다. 위치를 확인할 수 없는 쪽은 그림으로 남아요. 복사 순서를 확인하고 가림 처리한 문서에는 사용하지 마세요.',
};

export function mergeSearchOption(enabled) {
  return {
    ...searchOption,
    label:english ? 'Keep searchable Hangul text' : '한글 문서에 검색·복사용 글자 넣기',
    showIf:(opts,files) => enabled(opts) && files.some(f => /\.hwpx?$/i.test(f.name)),
  };
}

// Only simple text and tables. Never recover hidden paragraphs from the file.
// Unsupported drawing layers may cover text, even if it has layout coordinates.
const supported = new Set(['Page','PageBg','Header','Body','Column','TextLine','TextRun','Footer',
  'Table','Cell','Line','FnMarker','FootnoteArea']);
function plain(node, painted) {
  if (!supported.has(node.type)) return false;
  if (node.type === 'TextRun' && node.text?.trim()) painted.push(node);
  return !node.children || node.children.every(child => plain(child, painted));
}

// The layout API may contain original characters even where rhwp paints a
// substitution. Require agreement with the rendered runs before reading ink.
function matches(run, painted) {
  if (run.displayText != null || run.displayCharX != null) return false;
  if (!painted || run.text !== painted.text) return false;
  return ['x','y','w','h'].every(key => Math.abs(run[key]-painted.bbox?.[key]) <= 0.25);
}

// Read one narrow strip per run. Check for visible ink in every non-space
// character box before copying any text from this page to the PDF.
function visible(ctx, run, sx, sy) {
  const { x,y,w,h,text,fontSize,charX } = run;
  const chars = [...text];
  if (!Array.isArray(charX) || charX.length !== chars.length+1 ||
      ![x,y,w,h,fontSize,...charX].every(Number.isFinite) ||
      x < 0 || y < 0 || w <= 0 || fontSize < 3 || h < fontSize*0.7 || h > fontSize*1.4 ||
      x+w > ctx.canvas.width/sx || y+h > ctx.canvas.height/sy ||
      Math.abs(charX[0]) > 0.1 || Math.abs(charX.at(-1)-w)>0.5 ||
      !/^#[0-9a-f]{6}$/i.test(run.textColor) || run.textColor.toLowerCase()==='#ffffff') return false;
  const left = Math.floor(x*sx), top = Math.floor(y*sy);
  const strip = ctx.getImageData(left,top,Math.ceil((x+w)*sx)-left,Math.ceil((y+h)*sy)-top);
  return chars.every((ch,k)=>{
    if (charX[k+1] <= charX[k]) return false;
    if (ch === ' ') return true;
    const start = Math.floor((x+charX[k])*sx)-left, end = Math.ceil((x+charX[k+1])*sx)-left;
    for (let py=0;py<strip.height;py++) for (let px=start;px<Math.min(strip.width,end);px++) {
      const i = 4*(strip.width*py+px);
      if (strip.data[i]<200 || strip.data[i+1]<200 || strip.data[i+2]<200) return true;
    }
    return false;
  });
}

export function pageRuns(hw, i, canvas) {
  try {
    const painted = [];
    if (!plain(JSON.parse(hw.doc.getPageRenderTree(i)),painted)) return [];
    const {w,h} = hw.sizes[i];
    const {runs} = JSON.parse(hw.doc.getPageTextLayout(i));
    const ctx = canvas.getContext('2d');
    const kept = [];
    for (const r of runs) {
      if (!r.text.trim()) continue;
      if (!matches(r,painted[kept.length])) return [];
      if (!/^[\p{L}\p{N}\p{P}\p{S} ]+$/u.test(r.text) ||
          !visible(ctx,r,canvas.width/w,canvas.height/h)) return [];
      kept.push({text:r.text, x:r.x, y:r.y, w:r.w, size:r.fontSize});
    }
    return kept.length === painted.length ? kept : [];
  } catch { return []; }
}

function addLayer(page, runs, font, alphabet) {
  const L = window.PDFLib;
  const lines = [];
  for (const {text,x,y,w,size} of runs) {
    if ([...text].some(c=>!alphabet.has(c.codePointAt(0)))) return false;
    const width = font.widthOfTextAtSize(text,size);
    const stretch = w/width;
    if (!(stretch>=0.5 && stretch<=2)) return false;
    lines.push(L.setCharacterSqueeze(100*stretch),
      L.setTextMatrix(0.75*size,0,0,0.75*size,x*0.75,page.getHeight()-(y+0.85*size)*0.75),
      L.showText(font.encodeText(text)));
  }
  const key = page.node.newFontDictionary(font.name,font.ref);
  page.pushOperators(L.pushGraphicsState(), L.beginText(), L.setFontAndSize(key,1),
    L.setTextRenderingMode(L.TextRenderingMode.Invisible), ...lines, L.endText(), L.popGraphicsState());
  return true;
}

export async function addSearch(pdf, layers, progress, offset = 0) {
  const chars = new Set();
  for (const runs of layers) for (const r of runs) for (const ch of r.text) chars.add(ch);
  let font, alphabet;
  if (chars.size) {
    progress(null,english ? 'Preparing the search font…' : '검색용 글꼴을 준비하는 중…');
    try {
      font = await koreanFont(pdf,[...chars].join(''));
      alphabet = new Set(font.getCharacterSet());
    } catch { font = null; }
  }
  const images = [];
  for (const [i,runs] of layers.entries()) {
    let placed = false;
    if (font && runs.length) {
      try { placed = addLayer(pdf.getPage(offset+i),runs,font,alphabet); }
      catch { /* Unsupported glyphs leave the whole page image-only. */ }
    }
    if (!placed) images.push(offset+i+1);
    if (i%8===7) await tick();
  }
  return images;
}
