// Synthetic, redistributable documents. No uploaded documents or fonts in fixtures.
// Reference positions below are 96 dpi page coordinates, independent of the
// candidate's layout APIs. Each entry is [text, left, baseline].
const page = (...text) => ({ text });
export const samples = [
  {
    name:'table', pages:[page(['가나',124,149],['다라',404,149],['마바',124,166],['사아',404,166])],
    build(doc) { table(doc, false, ['가나','다라','마바','사아']); }
  },
  {
    name:'merged', pages:[page(['위쪽',124,149],['아래왼쪽',124,166],['아래오른쪽',404,166])],
    build(doc) { table(doc, true, ['위쪽','아래왼쪽','아래오른쪽']); }
  },
  {
    name:'foot', pages:[page(['본문 한글',113,144],['참고 문헌',113,1007])],
    build(doc) {
      doc.insertText(0,0,0,'본문 한글');
      const {controlIdx} = JSON.parse(doc.insertFootnote(0,0,5));
      doc.insertTextInFootnote(0,0,controlIdx,0,0,'참고 문헌');
    }
  },
  {
    name:'shape', pages:[page(['도형',113,189])],
    build(doc) {
      doc.insertText(0,0,0,'도형');
      doc.createShapeControl(JSON.stringify({ sectionIdx:0, paraIdx:0, charOffset:2, width:12000,
        height:5000, horzOffset:0, vertOffset:0, treatAsChar:true, textWrap:'Square' }));
    }
  },
  {
    name:'orientation', pages:[page(['세로 문서',113,144]),{...page(['가로 문서',113,144]),landscape:true}],
    build(doc) {
      doc.insertText(0,0,0,'세로 문서');
      doc.splitSection(0,0,5);
      doc.insertText(1,0,0,'가로 문서');
      doc.setPageDef(1,JSON.stringify({landscape:true}));
    }
  },
  {
    name:'font', pages:[page(['대체 글꼴',113,144])],
    build(doc) {
      doc.insertText(0,0,0,'대체 글꼴');
      doc.applyCharFormat(0,0,0,5,JSON.stringify({fontName:'FileplyMissing'}));
    }
  },
];

/** A large picture in the line, as of a scan that someone put into a document. */
export function addPicture(doc, para, charOffset = 0) {
  const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAAAAABawyK/AAAAEklEQVR42mNwaDjwgOHBgQYHABfKBMFZQSdeAAAAAElFTkSuQmCC'), c => c.charCodeAt(0));
  const { paraIdx, controlIdx } = JSON.parse(doc.insertPictureEx(JSON.stringify({ sectionIdx:0, paraIdx:para, charOffset,
    width:42000, height:36000, naturalWidthPx:4, naturalHeightPx:2, extension:'png' }), png));
  doc.setPictureProperties(0, paraIdx, controlIdx, JSON.stringify({ treatAsChar:true }));
}
export const photo = { name:'photo', pages:[page()], build(doc) { addPicture(doc, 0); } };

/** A shape in front of the text. `x` to `height` are pixels of the page. */
export function addShape(doc, [x, y, width, height], look) {
  const unit = 75, { paraIdx, controlIdx } = JSON.parse(doc.createShapeControl(JSON.stringify({ sectionIdx:0, paraIdx:0, charOffset:0,
    width:width * unit, height:height * unit, horzOffset:x * unit, vertOffset:y * unit, treatAsChar:false, textWrap:'InFrontOfText' })));
  doc.setShapeProperties(0, paraIdx, controlIdx, JSON.stringify({ vertRelTo:'Paper', horzRelTo:'Paper', ...look }));
}

function table(doc, merged, text) {
  const {controlIdx} = JSON.parse(doc.createTable(0,0,0,2,2));
  if (merged) doc.mergeTableCells(0,0,controlIdx,0,0,0,1);
  text.forEach((s,i) => doc.insertTextInCell(0,0,controlIdx,i,0,0,s));
}

export function makeFile(HwpDocument, example, ext) {
  const doc = HwpDocument.createEmpty();
  try {
    doc.createBlankDocument();
    example.build(doc);
    return new File([ext === 'hwp' ? doc.exportHwp() : doc.exportHwpx()], example.name + '.' + ext);
  } finally { doc.free(); }
}
