// Pictures of a PDF page, cut out of the drawn page. A picture taken from the file itself could
// show what was cropped or covered in the document.
import { canvasBlob, renderPage } from '../core/pdf.js';

const DPI = 200;

/** Where the page draws pictures, and whether its text is only there for searching. */
async function placesOf(page, rotation) {
  const { OPS: O, Util } = window.pdfjsLib;
  const { fnArray, argsArray } = await page.getOperatorList();
  const view = page.getViewport({ scale: 1, rotation }), stack = [], places = [];
  let matrix = view.transform, shown = 0, hidden = 0, mode = 0;
  for (const [i, op] of fnArray.entries()) {
    const args = argsArray[i];
    if (op === O.save || op === O.paintFormXObjectBegin) {
      stack.push(matrix);
      if (op === O.paintFormXObjectBegin && args[0]) matrix = Util.transform(matrix, args[0]);
    } else if (op === O.beginAnnotation) {
      stack.push(matrix);
      matrix = Util.transform(Util.transform(view.transform, args[2]), args[3]);
    } else if ([O.restore, O.paintFormXObjectEnd, O.endAnnotation].includes(op)) matrix = stack.pop() ?? matrix;
    else if (op === O.transform) matrix = Util.transform(matrix, args);
    else if (op === O.setTextRenderingMode) mode = args[0];
    else if (op === O.showText) mode === 3 ? hidden++ : shown++;
    else if ([O.paintImageXObject, O.paintInlineImageXObject, O.paintImageMaskXObject].includes(op)) {
      const corners = [[0, 0], [1, 0], [0, 1], [1, 1]].map(point => Util.applyTransform(point, matrix));
      const xs = corners.map(([x]) => x), ys = corners.map(([, y]) => y);
      places.push({ x0: Math.max(0, Math.min(...xs)), x1: Math.min(view.width, Math.max(...xs)),
        y: Math.max(0, Math.min(...ys)), bottom: Math.min(view.height, Math.max(...ys)) });
    }
  }
  return { places, searchOnly: hidden > shown, width: view.width, height: view.height };
}

/** Pictures that touch belong together, like the strips into which some programs cut one. */
function joined(places) {
  const out = [];
  for (let place of places) {
    for (let i = 0; i < out.length;) {
      const other = out[i];
      if (other.x0 > place.x1 + 1 || other.x1 < place.x0 - 1 || other.y > place.bottom + 1 || other.bottom < place.y - 1) { i++; continue; }
      place = { x0: Math.min(place.x0, other.x0), x1: Math.max(place.x1, other.x1), y: Math.min(place.y, other.y), bottom: Math.max(place.bottom, other.bottom) };
      out.splice(i, 1);
      i = 0;
    }
    out.push(place);
  }
  return out;
}

/** One colour, or a shade without a shape in it, is an ornament. So is a bar with a shadow around it. */
function isPlain(canvas, whole) {
  const inset = whole ? 0 : .15, x = Math.floor(canvas.width * inset), y = Math.floor(canvas.height * inset);
  const width = canvas.width - 2 * x, height = canvas.height - 2 * y, { data } = canvas.getContext('2d').getImageData(x, y, width, height);
  const low = [255, 255, 255], high = [0, 0, 0];
  const step = Math.max(1, Math.floor(width * height / 20000)) * 4;
  for (let i = 0; i < data.length; i += step) for (let c = 0; c < 3; c++) {
    low[c] = Math.min(low[c], data[i + c]);
    high[c] = Math.max(high[c], data[i + c]);
  }
  return high.every((value, c) => value - low[c] < 24);
}

/**
 * → [{ x0, x1, y, bottom, whole, type, data }] in points of the upright page. `whole` fills the page.
 * A scan with a layer of text for searching is that text already, so it brings no picture.
 */
export async function pagePictures(doc, n, rotation) {
  const page = await doc.getPage(n);
  const { places, searchOnly, width, height } = await placesOf(page, rotation);
  const wanted = joined(places)
    .map(place => ({ ...place, whole: (place.x1 - place.x0) * (place.bottom - place.y) > width * height * .8 }))
    .filter(place => place.x1 - place.x0 >= 12 && place.bottom - place.y >= 12 && !(place.whole && searchOnly));
  if (!wanted.length) return [];
  const drawn = await renderPage(doc, n, { dpi: DPI, rotation, omitText: true });
  const cut = document.createElement('canvas'), scale = drawn._pt.scale, out = [];
  try {
    for (const place of wanted) {
      const x = Math.floor(place.x0 * scale), y = Math.floor(place.y * scale);
      cut.width = Math.max(1, Math.min(drawn.width, Math.ceil(place.x1 * scale)) - x);
      cut.height = Math.max(1, Math.min(drawn.height, Math.ceil(place.bottom * scale)) - y);
      cut.getContext('2d').drawImage(drawn, -x, -y);
      if (isPlain(cut, place.whole)) continue;
      const [png, jpg] = await Promise.all([canvasBlob(cut, 'image/png'), canvasBlob(cut, 'image/jpeg', .9)]);
      // Drawings stay sharp as PNG. For a photo that would be several times as large.
      const isDrawing = png.size < jpg.size * 1.5;
      out.push({ ...place, type: isDrawing ? 'png' : 'jpg', data: await (isDrawing ? png : jpg).arrayBuffer() });
    }
  } finally { drawn.width = drawn.height = cut.width = cut.height = 0; }
  return out;
}
