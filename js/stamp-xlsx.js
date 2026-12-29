import { xml, office, drawing, relationships, officePackage } from './stamp-office.js';
import { MIME } from './core/files.js';
import { stampImage } from './stamp-image.js';

const sheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const workbook = xml + `<workbook xmlns="${sheet}" xmlns:r="${office}">
  <bookViews><workbookView activeTab="0"/></bookViews>
  <sheets><sheet name="Fileply" sheetId="1" r:id="rIdworksheet"/></sheets>
</workbook>`;

const worksheet = xml + `<worksheet xmlns="${sheet}" xmlns:r="${office}">
  <sheetViews><sheetView workbookViewId="0" tabSelected="1"/></sheetViews>
  <sheetFormatPr defaultRowHeight="15"/>
  <sheetData/>
  <drawing r:id="rIddrawing"/>
</worksheet>`;

// Excel draws pictures above the cells. A one-cell anchor starts at B2 and
// gives the picture its own print size, independent of row and column sizes.
function picture(w, h, isSeal) {
  const size = `cx="${w}" cy="${h}"`;
  const name = isSeal ? 'Stamp' : 'Signature';
  return xml + `<xdr:wsDr xmlns:xdr="${drawing}/spreadsheetDrawing" xmlns:a="${drawing}/main" xmlns:r="${office}">
    <xdr:oneCellAnchor>
      <xdr:from>
        <xdr:col>1</xdr:col><xdr:colOff>0</xdr:colOff>
        <xdr:row>1</xdr:row><xdr:rowOff>0</xdr:rowOff>
      </xdr:from>
      <xdr:ext ${size}/>
      <xdr:pic>
        <xdr:nvPicPr>
          <xdr:cNvPr id="1" name="${name}" descr="${name}"/>
          <xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr>
        </xdr:nvPicPr>
        <xdr:blipFill>
          <a:blip r:embed="rIdimage"/>
          <a:stretch><a:fillRect/></a:stretch>
        </xdr:blipFill>
        <xdr:spPr>
          <a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
          <a:noFill/><a:ln><a:noFill/></a:ln>
        </xdr:spPr>
      </xdr:pic>
      <xdr:clientData fLocksWithSheet="0" fPrintsWithSheet="1"/>
    </xdr:oneCellAnchor>
  </xdr:wsDr>`;
}

function stampWorkbook(png, w, h, isSeal) {
  return officePackage(MIME.xlsx, 'xl/workbook.xml', {
    'xl/workbook.xml': 'spreadsheetml.sheet.main',
    'xl/worksheets/sheet1.xml': 'spreadsheetml.worksheet',
    'xl/drawings/drawing1.xml': 'drawing',
  }, {
    'xl/workbook.xml': workbook,
    'xl/_rels/workbook.xml.rels': relationships({ worksheet: 'worksheets/sheet1.xml' }),
    'xl/worksheets/sheet1.xml': worksheet,
    'xl/worksheets/_rels/sheet1.xml.rels': relationships({ drawing: '../drawings/drawing1.xml' }),
    'xl/drawings/drawing1.xml': picture(w, h, isSeal),
    'xl/drawings/_rels/drawing1.xml.rels': relationships({ image: '../media/image1.png' }),
    'xl/media/image1.png': png,
  });
}

export async function stampDocument(canvas, isSeal) {
  const { png, w, h } = await stampImage(canvas, isSeal, 36000);
  return stampWorkbook(png, w, h, isSeal);
}

// Only the unedited, single-picture workbook produced above can be printed
// without interpreting Excel's drawing visibility, crop and relationship rules.
// Fileply writes a deterministic ZIP, so compare the complete package before
// displaying any pixels. Never scan arbitrary sheets for an embedded image.
export async function stampPreview(bytes, files) {
  const drawing = files?.['xl/drawings/drawing1.xml']?.content;
  const png = files?.['xl/media/image1.png']?.content;
  if (!drawing || drawing.length > 2048 || !png || png.length < 24 || png.length > 16 * 1024 ** 2) return null;
  const xml = new TextDecoder().decode(drawing);
  const size = xml.match(/<xdr:ext cx="(\d{1,6})" cy="(\d{1,6})"\/>/);
  if (!size) return null;
  const w = Number(size[1]), h = Number(size[2]), seal = xml.includes('name="Stamp"');
  if (!w || !h || Math.max(w, h) !== (seal ? 18 : 25) * 36000) return null;
  const expected = await stampWorkbook(png, w, h, seal);
  if (expected.size !== bytes.length) return null;
  const original = new Uint8Array(await expected.arrayBuffer());
  if (!original.every((byte, i) => byte === bytes[i])) return null;
  const header = new DataView(png.buffer, png.byteOffset, png.byteLength);
  if (header.getUint32(0) !== 0x89504e47 || header.getUint32(4) !== 0x0d0a1a0a ||
      header.getUint32(16) * header.getUint32(20) > 16_000_000) return null;
  const bitmap = await createImageBitmap(new Blob([png], { type: 'image/png' })).catch(() => null);
  if (!bitmap) return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    return { src: canvas.toDataURL('image/png'), width: w / 36000, height: h / 36000 };
  } finally { bitmap.close(); }
}
