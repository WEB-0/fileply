import { hasModel } from './_ocr-languages.js';
import { scanReader,recognitionField } from './_scan-reader.js';
import { scanTable } from './_scan-table.js';
import { editableLayer,scannedLayer } from './_ppt-edit.js';
import { fillIn, scanOf } from './_pdf-pictures.js';
import { plainText } from './_symbols.js';
import { english, uiText, localize } from '../lang.js';
const t = (ko, en) => english ? localize(en) : ko;
import { baseName, UserError, tick, MIME } from '../core/files.js';
import { openDoc, renderPage, pageText, exportPages } from '../core/pdf.js';
import { newCanvas } from '../core/image.js';
import { lib } from '../core/libs.js';

// 슬라이드 크기(inch). 'page' 는 PDF 첫 쪽의 크기를 그대로 씁니다.
const SLIDE = { wide: [13.333, 7.5], std: [10, 7.5] };

async function slideSize(doc, kind, firstPage, rotation) {
  if (SLIDE[kind]) return SLIDE[kind];
  const p = await doc.getPage(firstPage);
  const v = p.getViewport({ scale: 1, rotation });
  // 파워포인트가 받는 크기(1~56inch) 안으로 맞춥니다.
  let w = v.width / 72, h = v.height / 72;
  const k = Math.min(1, 56 / Math.max(w, h)) * Math.max(1, 1 / Math.min(w, h));
  return [w * k, h * k];
}

/** 쪽(pw×ph)을 슬라이드(sw×sh) 안에 비율을 지켜 가운데로 놓을 자리 */
function fitBox(pw, ph, sw, sh) {
  const k = Math.min(sw / pw, sh / ph);
  const w = pw * k, h = ph * k;
  return { x: (sw - w) / 2, y: (sh - h) / 2, w, h };
}

export default {
  action: uiText('PPT로 바꾸기'),
  help: [
    uiText('PDF를 넣습니다.'),
    uiText('슬라이드 크기와 선명도를 고릅니다. 화면에 띄울 거라면 16:9 를 권합니다.'),
    uiText('‘PPT로 바꾸기’를 누르면 쪽마다 슬라이드 한 장이 만들어집니다.'),
  ],
  options: [
    { id: 'mode', type: 'seg', label: t('슬라이드 내용', 'Slide content'), default: 'editable',
      choices: [['editable', t('글자 편집', 'Editable text')], ['picture', t('원본 모양 유지', 'Page images')]] },
    {id:'objects',type:'check',default:true,showIf:opts=>opts.mode==='editable',label:t('그림·도형·표 따로 편집','Separate pictures, shapes and tables'),hint:t('병합 셀과 단색 배경이 있는 표도 옮겨요. 겹친 그림은 한 장으로 묶고, 복잡한 배경은 그대로 둬요.','Supports merged cells and solid fills. Overlapping graphics move as one picture. Complex backgrounds stay in place.')},
    {...recognitionField,showIf:opts=>opts.mode==='editable'},
    { id: 'size', type: 'select', label: uiText('슬라이드 크기'), default: 'page', choices: [['page', uiText('PDF 쪽 비율 그대로')], ['wide', uiText('16:9 (와이드)')], ['std', uiText('4:3 (표준)')]], hint: uiText('쪽과 슬라이드의 비율이 다르면 흰 여백을 두고 가운데에 놓습니다.') },
    { id: 'dpi', type: 'seg', label: uiText('선명도'), default: 150, choices: [[150, uiText('보통')], [220, uiText('선명하게')]], hint: uiText('‘선명하게’는 파일이 두 배쯤 커집니다.') },
    { id: 'pages', type: 'pages', label: uiText('바꿀 쪽') },
    { id: 'notes', type: 'check', label: uiText('글자를 슬라이드 노트에도 넣기'), hint: uiText('쪽의 글자를 발표자 노트에 넣어 두어 검색하거나 복사할 수 있게 합니다.'), default: true },
  ],
  note: t('회전된 글자도 글상자로 옮겨요. 스캔 인식을 켜면 밝은 단색 배경에서 인식한 글자도 편집할 수 있어요. 인식이 어려운 부분은 그림으로 남아요.', 'Rotated text is editable. Enable OCR for scans on plain light backgrounds. Uncertain regions remain images.'),
  // 첫 슬라이드가 어떻게 보일지
  async preview({ files, opts }) {
    const doc = await openDoc(files[0]);
    try {
      const first = exportPages(opts.pages, doc.numPages)[0];
      const [sw, sh] = await slideSize(doc, opts.size, first + 1);
      const W = 1120, H = Math.round(W * sh / sw);
      const page = await renderPage(doc, first + 1, { width: W });
      const c = newCanvas(W, H), g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, W, H);
      const b = fitBox(page.width, page.height, W, H);
      g.drawImage(page, b.x, b.y, b.w, b.h);
      page.width = page.height = 0;
      return c;
    } finally { doc.destroy(); }
  },
  async run({ files, opts, progress, signal }) {
    const reader = opts.mode==='editable' && hasModel(opts.recognize) ? scanReader(opts.recognize,progress,files[0],signal) : null;
    const file = files[0], base = baseName(file.name), textless = [], pictured = [];
    const doc = await openDoc(file);
    try {
      const idx = exportPages(opts.pages, doc.numPages);
      if (idx.length > 400) throw new UserError(uiText('한 번에 400쪽까지만 바꿀 수 있습니다. 쪽 범위를 나눠 주세요.'));
      progress(null, uiText('슬라이드 도구를 불러오는 중'));
      const PptxGenJS = await lib.pptx();
      const pptx = new PptxGenJS();
      let [sw, sh] = await slideSize(doc, opts.size, idx[0] + 1);
      pptx.title = base;
      let boxes = 0, images = 0, recognized=0, objects=0;
      for (let k = 0; k < idx.length; k++) {
        progress(k / idx.length * 0.9, uiText`${k + 1} / ${idx.length}쪽 슬라이드로 만드는 중`);
        let c = await renderPage(doc, idx[k] + 1, { dpi: opts.dpi });
        let box = fitBox(c.width, c.height, sw, sh);
        let layer = opts.mode === 'editable' && await editableLayer(doc, idx[k] + 1, c, box, opts.objects!==false).catch(() => null);
        const { pictured: known, letters, rotation } = layer || {};
        if (known) layer = null;
        const text = await pageText(doc, idx[k] + 1);
        // A scan with a line of text on it has its other letters in the picture.
        const isScan = !!text && !known && opts.mode === 'editable' && !!await scanOf(doc, idx[k] + 1).catch(() => null);
        if((!layer || isScan) && reader){
          const read = await scanTable(doc, { n: idx[k] + 1, letters, rotation }, reader, true);
          if (read.turn) {
            // The slide shows the page the way it was read.
            c.width = c.height = 0;
            c = await renderPage(doc, idx[k] + 1, { dpi: opts.dpi, rotation: read.rotation });
            if (!k) [sw, sh] = await slideSize(doc, opts.size, idx[0] + 1, read.rotation);
            box = fitBox(c.width, c.height, sw, sh);
            layer = null;
          }
          const made = scannedLayer(c, box, read, known && fillIn(known, read.items, letters));
          layer = made || layer;
          if(made)recognized+=made.text.length;
        }
        if (!k) {
          pptx.defineLayout({ name: 'PDF', width: sw, height: sh });
          pptx.layout = 'PDF';
        }
        const slide = pptx.addSlide();
        slide.background = { color: 'FFFFFF' };
        slide.addImage({ data: layer?.data || c.toDataURL('image/jpeg', 0.9), ...box });
        if (layer) {
          for(const {kind,rows,opts:style} of layer.parts||[]){
            if(kind==='table') slide.addTable(rows,style);
            else if(kind==='shape')slide.addShape('rect',style);
            else slide.addImage(style);
            objects++;
          }
          for (const [str, style] of layer.text) slide.addText(str, style);
          boxes += layer.text.length;
        } else images++;
        c.width = c.height = 0;
        if ((!text || known || isScan) && !layer?.recognized) (text ? pictured : textless).push(idx[k]);
        if (opts.notes && text) slide.addNotes(plainText(text).slice(0, 20000));
        await tick();
      }
      progress(0.95, uiText('PPT 파일로 묶는 중'));
      const blob = await pptx.write({ outputType: 'blob' });
      return { name: base + '.pptx', blob: new Blob([blob], { type: MIME.pptx }), textless, pictured, note: opts.mode === 'editable'
        ? t(`글상자 ${boxes}개 · 그림으로 유지한 쪽 ${images}개`, `${boxes} text boxes · ${images} image-only slides`) + (objects?t(` · 편집 개체 ${objects}개`,` · ${objects} editable objects`):'') + (reader?t(` · OCR ${recognized}개`,` · ${recognized} OCR boxes`):'')
        : uiText`슬라이드 ${idx.length}장` };
    } finally { await reader?.close(); doc.destroy(); }
  },
};
