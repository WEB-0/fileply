import { uiText } from '../lang.js';
import { formatPages } from '../core/pdf.js';

export const searchOption = {
  id:'searchable', type:'check', default:false,
  label:uiText('PDF에 검색·복사용 글자 넣기'),
  hint:uiText('문서의 글자를 보이지 않게 함께 넣어 낱말을 찾고 복사할 수 있습니다. 그림 속 글자는 들어가지 않습니다. 가림 처리한 문서에는 쓰지 마세요.'),
};

export function mergeSearchOption(enabled) {
  return {
    ...searchOption,
    label:uiText('한글 문서에 검색·복사용 글자 넣기'),
    showIf:(opts,files) => enabled(opts) && files.some(f => /\.hwpx?$/i.test(f.name)),
  };
}

/** What a result says about the pages that addSearch found. */
export const searchNote = (pages, all = uiText('모든 쪽에서 글자를 검색할 수 있습니다.')) =>
  pages.length ? uiText`${formatPages(pages.map(n => n - 1))}쪽은 그림 속 글자가 검색되지 않습니다.` : all;

// The pages of the PDF are pictures. The letters of the document are laid over them, unseen, each where one sees it.
// A letter that is not seen stays out: one that is under a shape or a photo, outside its cell, or as white as the paper.
const planes = { behindText: 0, inFrontOfText: 2 };
const level = [1, 0, 0, 1, 0, 0];

/** A place within another one. Both are [a, b, c, d, e, f] as for a canvas. */
const within = ([a, b, c, d, e, f], [g, h, i, j, k, l]) =>
  [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];

/** The part of the page that a rectangle takes up, which can be turned. */
function spread([a, b, c, d, e, f], { x, y, width, height }) {
  const corners = [[x, y], [x + width, y], [x, y + height], [x + width, y + height]];
  const xs = corners.map(([u, v]) => a * u + c * v + e), ys = corners.map(([u, v]) => b * u + d * v + f);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}
const touches = (one, other) => one.left < other.right && one.right > other.left && one.top < other.bottom && one.bottom > other.top;

/** Whether a point of the page is inside a rectangle, which can be turned. */
function holds({ x, y, width, height, place: [a, b, c, d, e, f] }, left, top) {
  const size = a * d - b * c, u = (d * (left - e) - c * (top - f)) / size, v = (a * (top - f) - b * (left - e)) / size;
  return u >= x && u <= x + width && v >= y && v <= y + height;
}

/** All that the engine paints on page `i`, in the order of the text. `rank` tells what lies above what. */
function paintedOn(hw, i) {
  const ops = [];
  (function walk(node, clips, layer, place) {
    layer = node.layer ?? layer;
    if (node.groupKind?.paintTransform) place = within(place, node.groupKind.paintTransform);
    if (node.clip) clips = [...clips, { ...node.clip, place }];
    for (const op of node.ops ?? []) {
      const { x, y, width, height } = op.bbox, turn = (op.transform?.rotation || 0) * Math.PI / 180;
      const [cos, sin, left, top] = [Math.cos(turn), Math.sin(turn), x + width / 2, y + height / 2];
      const area = spread(within(place, [cos, sin, -sin, cos, left - cos * left + sin * top, top - sin * left - cos * top]), op.bbox);
      ops.push({ ...op, clips, place, area, plane: planes[layer?.textWrap] ?? 1, z: layer?.zOrder ?? 0 });
    }
    for (const child of node.children ?? []) walk(child, clips, layer, place);
    if (node.child) walk(node.child, clips, layer, place);
  })(JSON.parse(hw.doc.getPageLayerTreeWithProfile(i, 'screen', true, true)).root, [], undefined, level);
  [...ops].sort((a, b) => a.plane - b.plane || (a.plane === 1 ? 0 : a.z - b.z)).forEach((op, rank) => { op.rank = rank; });
  return ops;
}

const isPicture = op => ['image', 'rawSvg', 'placeholder'].includes(op.type);

/** Whether nothing could be seen through this. */
const isSolid = op => isPicture(op) || op.type === 'formObject'
  || ['rectangle', 'ellipse', 'path'].includes(op.type) && !!(op.style?.fillColor || op.gradient || op.pattern) && (op.style?.opacity ?? 1) > .5
  || op.type === 'line' && op.style?.width > 4 && (op.x1 === op.x2 || op.y1 === op.y2);

/** Whether the picture of the page shows the letter in `box`: some of its color, and enough of another one around it. */
function isInked({ data, width, height }, box, color) {
  const far = new Uint32Array(256);
  let all = 0;
  for (let y = Math.max(0, box.top); y < Math.min(height, box.bottom); y++) for (let x = Math.max(0, box.left); x < Math.min(width, box.right); x++) {
    const i = 4 * (width * y + x);
    far[Math.max(Math.abs(data[i] - color[0]), Math.abs(data[i + 1] - color[1]), Math.abs(data[i + 2] - color[2]))]++;
    all++;
  }
  let paper = 255, ink = 0;
  for (let rest = all * .1; paper > 0 && (rest -= far[paper]) > 0;) paper--;
  for (let d = 0; d <= paper * .7; d++) ink += far[d];
  return paper >= 40 && ink >= Math.max(2, all * .002);
}

/**
 * The words that one sees on page `i`. → { words: [{ text, size, widths, at: [a, b, c, d, x, y] }], lost, pictured }
 * `lost` counts the letters that stay out. `pictured` is the share of the page that its pictures take up.
 */
export function pageWords(hw, i, canvas) {
  const words = [], ops = paintedOn(hw, i), solid = ops.filter(isSolid), { w: width, h: height } = hw.sizes[i];
  const scale = canvas.width / width, ctx = canvas.getContext('2d'), page = { x: 0, y: 0, width, height, place: level };
  let front, lost = 0;
  // A stamp is mostly holes. What lies in front of the text is drawn once more by itself to find them.
  function isOpen(box) {
    if (!front) {
      const layer = document.createElement('canvas');
      try {
        hw.doc.renderPageToCanvasFiltered(i, layer, scale, 'front');
        front = layer.getContext('2d').getImageData(0, 0, layer.width, layer.height);
      } catch { front = { width: 0 }; }
      layer.width = layer.height = 0;
    }
    if (!front.width) return false;
    let all = 0, hidden = 0;
    for (let y = Math.round(box.top * scale); y < box.bottom * scale; y++) for (let x = Math.round(box.left * scale); x < box.right * scale; x++) {
      all++;
      if (front.data[4 * (front.width * y + x) + 3] > 100) hidden++;
    }
    return hidden < all / 2;
  }
  for (const op of ops) {
    const text = [...op.displayText ?? op.text ?? ''], at = op.displayPositions ?? op.positions, size = op.paintStyle?.fontSize;
    if (op.type !== 'textRun' || !text.join('').trim()) continue;
    const { a, b, c, d, e, f } = op.placement?.runToPage ?? {}, color = /^#(..)(..)(..)$/.exec(op.paintStyle?.color ?? '')?.slice(1).map(hex => parseInt(hex, 16));
    if (!color || !(size > 0) || at?.length !== text.length + 1 || ![a, b, c, d, e, f, ...at].every(Number.isFinite)) { lost += text.length; continue; }
    const place = within(op.place, [a, b, c, d, e, f]);
    /** A part of the run on the page. Heights are shares of the letter size, above the line on which the letters stand. */
    const boxOf = (from, to, high, low) => spread(place, { x: from, y: -high * size, width: to - from, height: (high - low) * size });
    const whole = boxOf(at[0], at.at(-1), .9, -.2), above = solid.filter(other => other.rank > op.rank && touches(other.area, whole));
    const left = Math.floor(whole.left * scale), top = Math.floor(whole.top * scale);
    const strip = ctx.getImageData(left, top, Math.max(1, Math.ceil(whole.right * scale) - left), Math.max(1, Math.ceil(whole.bottom * scale) - top));
    function isSeen(k) {
      const from = at[k], to = at[k + 1], box = boxOf(from, to, .9, -.2), core = boxOf(from + (to - from) / 4, to - (to - from) / 4, .6, .1);
      const x = (core.left + core.right) / 2, y = (core.top + core.bottom) / 2;
      return to > from && [page, ...op.clips].every(clip => holds(clip, x, y))
        && above.every(other => !touches(other.area, core) || op.plane < 2 && other.plane === 2 && isOpen(core))
        && isInked(strip, { left: Math.floor(box.left * scale) - left, right: Math.ceil(box.right * scale) - left,
          top: Math.floor(box.top * scale) - top, bottom: Math.ceil(box.bottom * scale) - top }, color);
    }
    let word;
    text.forEach((char, k) => {
      if (/\s/.test(char)) {
        if (word) word.text += ' ';
        word = undefined;
      } else if (/[\p{L}\p{M}\p{N}\p{P}\p{S}]/u.test(char) && isSeen(k)) {
        if (!word) words.push(word = { text: '', size, widths: [], at: [...place.slice(0, 4), place[0] * at[k] + place[4], place[1] * at[k] + place[5]] });
        word.text += char;
        word.widths.push((at[k + 1] - at[k]) / size);
      } else {
        word = undefined;
        lost++;
      }
    });
  }
  const pictured = ops.filter(isPicture).reduce((sum, { area }) => sum + Math.max(0, Math.min(width, area.right) - Math.max(0, area.left))
    * Math.max(0, Math.min(height, area.bottom) - Math.max(0, area.top)), 0) / (width * height);
  return { words, lost, pictured };
}

// A font of 40 empty letters, made for this, from .04 to 1.6 of the letter size wide. One of them stands for each letter that
// is searched but not seen. None is missing, whichever language it is from, and no font has to be loaded.
const blank = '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';
const shapeFor = width => Math.min(40, Math.max(1, Math.round(width / 40)));

/** The font for all letters of the document, each as wide as it is there. → { ref, codes, widths } */
function searchFont(pdf, words) {
  const { PDFString } = window.PDFLib, { context } = pdf, name = 'FileplySearch';
  const sums = new Map([[' ', [1, .3]]]);
  for (const { text, widths } of words) [...text.trimEnd()].forEach((char, k) => {
    const sum = sums.get(char) ?? [0, 0];
    sums.set(char, [sum[0] + 1, sum[1] + widths[k]]);
  });
  const chars = [...sums.keys()], widths = new Map(chars.map(char => [char, Math.max(1, Math.round(1000 * sums.get(char)[1] / sums.get(char)[0]))]));
  const hex = (n, length = 4) => n.toString(16).toUpperCase().padStart(length, '0');
  const codes = new Map(chars.map((char, k) => [char, hex(k + 1)])), pairs = [];
  for (const [char, code] of codes) pairs.push(`<${code}> <${[...Array(char.length).keys()].map(k => hex(char.charCodeAt(k))).join('')}>`);
  const blocks = [];
  while (pairs.length) { const block = pairs.splice(0, 100); blocks.push(`${block.length} beginbfchar\n${block.join('\n')}\nendbfchar`); }
  const system = { Registry: PDFString.of('Adobe'), Supplement: 0 };
  const unicode = context.register(context.flateStream(`/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<0000> <FFFF>
endcodespacerange
${blocks.join('\n')}
endcmap
CMapName currentdict /CMap defineresource pop
end
end`));
  const bytes = Uint8Array.from(atob(blank), char => char.charCodeAt(0));
  const descriptor = context.register(context.obj({ Type: 'FontDescriptor', FontName: name, Flags: 4, FontBBox: [0, -120, 1000, 880],
    ItalicAngle: 0, Ascent: 880, Descent: -120, CapHeight: 880, StemV: 80, FontFile2: context.register(context.flateStream(bytes, { Length1: bytes.length })) }));
  const letters = context.register(context.obj({ Type: 'Font', Subtype: 'CIDFontType2', BaseFont: name, FontDescriptor: descriptor,
    CIDSystemInfo: { ...system, Ordering: PDFString.of('Identity') }, DW: 1000, W: [1, chars.map(char => widths.get(char))],
    CIDToGIDMap: context.register(context.flateStream(Uint8Array.from([0, 0, ...chars.flatMap(char => [0, shapeFor(widths.get(char))])]))) }));
  return { codes, widths, ref: context.register(context.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: name, Encoding: 'Identity-H',
    DescendantFonts: [letters], ToUnicode: unicode })) };
}

function addLayer(page, words, { ref, codes, widths }) {
  const L = window.PDFLib, height = page.getHeight(), round = n => Math.round(n * 1000) / 1000;
  const lines = words.flatMap(({ text, size, widths: seen, at: [a, b, c, d, x, y] }) => {
    const chars = [...text], sum = list => list.reduce((total, n) => total + n, 0), unit = .75 * size;
    const stretch = 1000 * sum(seen) / sum(chars.slice(0, seen.length).map(char => widths.get(char)));
    return [L.setCharacterSqueeze(round(100 * stretch)),
      L.setTextMatrix(...[unit * a, -unit * b, -unit * c, unit * d, .75 * x, height - .75 * y].map(round)),
      L.showText(L.PDFHexString.of(chars.map(char => codes.get(char)).join('')))];
  });
  page.pushOperators(L.pushGraphicsState(), L.beginText(), L.setFontAndSize(page.node.newFontDictionary('FileplySearch', ref), 1),
    L.setTextRenderingMode(L.TextRenderingMode.Invisible), ...lines, L.endText(), L.popGraphicsState());
}

/**
 * Lay the letters over the pages. → the numbers of those whose letters are in a picture, which text recognition can read.
 * These can still hold a few, as a page number beside a scan. It reads pages with up to 20 letters as well.
 */
export function addSearch(pdf, layers, offset = 0) {
  const counts = layers.map(({ words }) => words.reduce((sum, { widths }) => sum + widths.length, 0));
  // Where most letters could not be confirmed, the page stays a picture as a whole.
  const kept = layers.map(({ words, lost }, i) => lost > counts[i] ? [] : words);
  const font = kept.some(words => words.length) ? searchFont(pdf, kept.flat()) : null;
  for (const [i, words] of kept.entries()) if (words.length) addLayer(pdf.getPage(offset + i), words, font);
  return layers.flatMap(({ lost, pictured }, i) => lost > counts[i] || counts[i] <= 20 && pictured > (counts[i] ? .25 : 0) ? [offset + i + 1] : []);
}
